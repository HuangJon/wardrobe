// The database's own rules, tested as three people: the owner, a stranger with their own account,
// and a signed-out visitor. Runs against a throwaway Postgres (DATABASE_URL, or a local one started
// by tools/local-postgres.sh). Supabase's auth schema is stood in for by tests/db/auth-stub.sql.
// Every new table, field or action gets an allowed and a refused test here.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';

const base = process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:54329/postgres';
const DB = 'form_rules_test';
const admin = new pg.Client({ connectionString: base });
await admin.connect();
await admin.query(`drop database if exists ${DB}`);
await admin.query(`create database ${DB}`);
await admin.end();

const url = new URL(base); url.pathname = `/${DB}`;
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
await db.query(readFileSync('tests/db/auth-stub.sql', 'utf8'));
for (const f of readdirSync('supabase/migrations').sort()) await db.query(readFileSync(`supabase/migrations/${f}`, 'utf8'));

const OWNER = '11111111-1111-1111-1111-111111111111', STRANGER = '22222222-2222-2222-2222-222222222222';
await db.query('insert into auth.users (id) values ($1), ($2)', [OWNER, STRANGER]);

/** Runs fn as someone (a user id, or null for signed out), inside a transaction rolled back after. */
async function as(who, fn) {
  await db.query('begin');
  try {
    await db.query(`set local role ${who ? 'authenticated' : 'anon'}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who || '']);
    return await fn();
  } finally { await db.query('rollback'); }
}
/** Same, but kept. */
async function asKept(who, fn) {
  await db.query('begin');
  try {
    await db.query(`set local role ${who ? 'authenticated' : 'anon'}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who || '']);
    const out = await fn();
    await db.query('commit');
    return out;
  } catch (e) { await db.query('rollback'); throw e; }
}
const apply = writes => db.query('select public.apply_writes($1::jsonb)', [JSON.stringify(writes)]);
const rows = async table => (await db.query(`select * from public.${table}`)).rows;
const refused = async (p, re) => { await assert.rejects(p, re); };

const G1 = 'aaaaaaaa-0000-0000-0000-000000000001', P1 = 'aaaaaaaa-0000-0000-0000-0000000000a1';
await asKept(OWNER, () => apply({
  insert: {
    garments: [{ id: G1, catalogue_id: 'TE-01', category: 'TE', name: 'Test tee', status: 'owned', qty: 1 }],
    measurements: [{ id: 'aaaaaaaa-0000-0000-0000-0000000000b1', garment_id: G1, dimension: 'length', value_mm: 610, method: 'high_point_shoulder', evidence: 'physical' }],
    assets: [{ id: P1, ref_id: 'REF-0001', type: 'fit', ingestion_state: 'placeholder' }],
    garment_assets: [{ id: 'aaaaaaaa-0000-0000-0000-0000000000c1', garment_id: G1, asset_id: P1, view: 'front' }],
  },
}));

test('the owner sees their own rows, stamped by the database', async () => {
  await as(OWNER, async () => {
    const [g] = await rows('garments');
    assert.equal(g.catalogue_id, 'TE-01');
    assert.equal(g.owner_id, OWNER);
    assert.equal(g.revision, 1);
    assert.equal(g.deleted, false);
    assert.equal((await rows('measurements')).length, 1);
    assert.equal((await rows('garment_assets')).length, 1);
  });
});

test('a stranger sees nothing of the owner’s', async () => {
  await as(STRANGER, async () => {
    for (const t of ['garments', 'measurements', 'alterations', 'assets', 'garment_assets']) assert.equal((await rows(t)).length, 0, t);
  });
});

test('a signed-out visitor can read nothing and write nothing', async () => {
  await as(null, async () => { await refused(rows('garments'), /permission denied/); });
  await as(null, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TE-02', category: 'TE', name: 'x' }] } }), /permission denied|not signed in/); });
});

test('a stranger can’t change the owner’s rows, even knowing the id', async () => {
  await as(STRANGER, async () => { await refused(apply({ update: [{ table: 'garments', id: G1, revision: 1, fields: { name: 'Mine now' } }] }), /conflict/); });
  await as(STRANGER, async () => { await db.query('update public.garments set name = $1 where id = $2', ['Mine now', G1]); });
  await as(OWNER, async () => assert.equal((await rows('garments'))[0].name, 'Test tee'));
});

test('a stranger can’t attach their rows to the owner’s garment or photo', async () => {
  await as(STRANGER, async () => { await refused(apply({ insert: { measurements: [{ garment_id: G1, dimension: 'length', value_mm: 500, method: 'flat', evidence: 'physical' }] } }), /foreign key/); });
  await as(STRANGER, async () => {
    await apply({ insert: { garments: [{ id: 'bbbbbbbb-0000-0000-0000-000000000001', catalogue_id: 'TE-01', category: 'TE', name: 'Their own TE-01' }] } });
    await refused(apply({ insert: { garment_assets: [{ garment_id: 'bbbbbbbb-0000-0000-0000-000000000001', asset_id: P1 }] } }), /foreign key/);
  });
});

test('nobody can claim a row for someone else', async () => {
  await as(STRANGER, async () => {
    await db.query("insert into public.garments (catalogue_id, category, name, owner_id) values ('KN-01', 'KN', 'Sneaky', $1)", [OWNER]);
    const [g] = (await rows('garments')).filter(x => x.catalogue_id === 'KN-01');
    assert.equal(g.owner_id, STRANGER, 'the database sets the owner to whoever is signed in');
  });
});

test('nobody can delete rows; they are marked deleted instead', async () => {
  await as(OWNER, async () => { await refused(db.query('delete from public.garments'), /permission denied/); });
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'garments', id: G1, revision: 1, fields: { deleted: true } }] });
    const [g] = await rows('garments');
    assert.equal(g.deleted, true);
    assert.equal(g.revision, 2);
  });
});

test('a stale revision refuses the whole change set', async () => {
  await as(OWNER, async () => {
    await refused(apply({
      insert: { garments: [{ catalogue_id: 'TE-05', category: 'TE', name: 'Should not appear' }] },
      update: [{ table: 'garments', id: G1, revision: 7, fields: { name: 'Stale' } }],
    }), /conflict/);
  });
  await as(OWNER, async () => {
    const all = await rows('garments');
    assert.equal(all.length, 1, 'the insert in the same set was rolled back');
    assert.equal(all[0].name, 'Test tee');
  });
});

test('catalogue IDs, owners and links never change on update', async () => {
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'garments', id: G1, revision: 1, fields: { catalogue_id: 'TE-99', category: 'TR', name: 'Renamed' } }] });
    await db.query("update public.garments set catalogue_id = 'TE-98', owner_id = $1 where id = $2", [STRANGER, G1]);
    const [g] = await rows('garments');
    assert.equal(g.catalogue_id, 'TE-01');
    assert.equal(g.owner_id, OWNER);
    assert.equal(g.name, 'Renamed');
    assert.equal(g.revision, 3, 'two updates, two revisions');
  });
});

test('one owner can’t reuse an ID; two owners can each have their own TE-01', async () => {
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TE-01', category: 'TE', name: 'Again' }] } }), /duplicate key/); });
  await as(STRANGER, async () => { await apply({ insert: { garments: [{ catalogue_id: 'TE-01', category: 'TE', name: 'Their TE-01' }] } }); });
});

test('the finer measurements and the side-seam method are accepted, every name the app knows is', async () => {
  const { DIMENSIONS, METHODS } = await import('../../js/core/measure.js');
  await as(OWNER, async () => {
    await apply({ insert: { measurements: Object.keys(DIMENSIONS).map((d, i) => ({ garment_id: G1, dimension: d, value_mm: 100 + i, method: Object.keys(METHODS)[i % Object.keys(METHODS).length], evidence: 'physical' })) } });
    await apply({ insert: { alterations: [{ garment_id: G1, description: 'Take in the seat', dimension: 'seat', method: 'flat', target_mm: 300 }, { garment_id: G1, description: 'Shorten', dimension: 'outseam', method: 'side_seam', target_mm: 1000 }] } });
  });
});

test('the database refuses bad values the app should never send', async () => {
  await as(OWNER, async () => { await refused(apply({ insert: { measurements: [{ garment_id: G1, dimension: 'length', value_mm: 610, method: 'sideways', evidence: 'physical' }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'ZZ-01', category: 'ZZ', name: 'Bad prefix' }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TE-03', category: 'TR', name: 'Wrong category' }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { alterations: [{ garment_id: G1, description: 'Hem', target_mm: 600 }] } }), /check constraint/, 'a target needs its measurement and method'); });
  await as(OWNER, async () => { await refused(apply({ insert: { secrets: [{}] } }), /unknown table/); });
});

test('a single-field update works', async () => {
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'measurements', id: 'aaaaaaaa-0000-0000-0000-0000000000b1', revision: 1, fields: { method: 'back_collar' } }] });
    assert.equal((await rows('measurements'))[0].method, 'back_collar');
  });
});

test('a whole catalogue import and the made-up example data go through as one change set', async () => {
  const { planCatalogueImport } = await import('../../js/core/catalogue-import.js');
  const { exampleData } = await import('../../js/data/example.js');
  const csv = 'ID,Name,Status,Quantity,Price paid,Alteration target\nTR-01,Test trousers,Arriving,1,$260,\nSH-02,Test shirt,,2,,Roll sleeves';
  await as(OWNER, async () => {
    const plan = planCatalogueImport(csv, { garments: [], alterations: [], assets: [], garment_assets: [] });
    await apply(plan.writes);
    const gs = await rows('garments');
    assert.deepEqual(gs.map(g => g.catalogue_id).sort(), ['SH-02', 'TE-01', 'TR-01']);
    assert.equal(gs.find(g => g.catalogue_id === 'TR-01').price_cents, 26000);
    assert.equal((await rows('alterations'))[0].status, 'proposed');
  });
  await as(STRANGER, async () => {
    // The example data uses readable ids; give it real ones, as the app's own writes have.
    const ex = exampleData(); const ids = new Map();
    const fix = v => (typeof v === 'string' && /^ex-/.test(v) ? (ids.get(v) || ids.set(v, crypto.randomUUID()).get(v)) : v);
    for (const t of Object.keys(ex.insert)) ex.insert[t] = ex.insert[t].map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fix(v)])));
    await apply(ex);
    assert.equal((await rows('garments')).length, ex.insert.garments.length);
    assert.equal((await rows('measurements')).length, ex.insert.measurements.length);
  });
});

/* ---------- Photos ---------- */
const putFile = name => db.query("insert into storage.objects (bucket_id, name) values ('photos', $1)", [name]);
const files = async () => (await db.query('select name from storage.objects')).rows.map(r => r.name);

test('the photo bucket is private and takes only JPEGs', async () => {
  const [b] = (await db.query("select * from storage.buckets where id = 'photos'")).rows;
  assert.equal(b.public, false);
  assert.deepEqual(b.allowed_mime_types, ['image/jpeg']);
});

test('the owner adds and reads photos in their own folder only', async () => {
  await as(OWNER, async () => {
    await putFile(`${OWNER}/aaaaaaaa-0000-0000-0000-0000000000a1.jpg`);
    assert.deepEqual(await files(), [`${OWNER}/aaaaaaaa-0000-0000-0000-0000000000a1.jpg`]);
  });
  await as(OWNER, async () => { await refused(putFile(`${STRANGER}/x.jpg`), /row-level security/); });
  await as(OWNER, async () => { await refused(putFile('loose.jpg'), /row-level security/); });
});

test('a stranger and a signed-out visitor can’t see or add the owner’s photos', async () => {
  await asKept(OWNER, () => putFile(`${OWNER}/kept.jpg`));
  await as(STRANGER, async () => assert.deepEqual(await files(), []));
  await as(STRANGER, async () => { await refused(putFile(`${OWNER}/planted.jpg`), /row-level security/); });
  await as(null, async () => assert.deepEqual(await files(), []));
  await as(null, async () => { await refused(putFile(`${OWNER}/planted.jpg`), /row-level security/); });
});

test('nobody replaces or deletes a stored photo from the app', async () => {
  await as(OWNER, async () => {
    await db.query("delete from storage.objects where name = $1", [`${OWNER}/kept.jpg`]);
    await db.query("update storage.objects set name = 'moved.jpg' where name = $1", [`${OWNER}/kept.jpg`]);
    assert.deepEqual(await files(), [`${OWNER}/kept.jpg`], 'no delete or update rule, so nothing changed');
  });
});

test('a photo record’s file paths must be in its owner’s folder, under its own id', async () => {
  const id = 'aaaaaaaa-0000-0000-0000-0000000000a9';
  await as(OWNER, async () => {
    await apply({ insert: { assets: [{ id, ref_id: 'REF-0009', type: 'fit', ingestion_state: 'uploading', object_key: `${OWNER}/${id}.jpg`, thumb_key: `${OWNER}/${id}-thumb.jpg`, original_sha256: 'a'.repeat(64), viewing_bytes: 200000, thumb_bytes: 30000, width: 1200, height: 1600, mime: 'image/jpeg' }] } });
    await apply({ update: [{ table: 'assets', id, revision: 1, fields: { ingestion_state: 'ready' } }] });
    const [a] = (await rows('assets')).filter(x => x.id === id);
    assert.equal(a.ingestion_state, 'ready');
    assert.equal(a.backup_status, 'not_backed_up');
  });
  await as(OWNER, async () => { await refused(apply({ insert: { assets: [{ id, type: 'fit', object_key: `${STRANGER}/${id}.jpg` }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { assets: [{ type: 'fit', ingestion_state: 'ready' }] } }), /check constraint/, 'ready needs its files'); });
});

/* ---------- Outfits, wear log, studies and handoffs ---------- */
const O1 = 'aaaaaaaa-0000-0000-0000-0000000000d1', W1 = 'aaaaaaaa-0000-0000-0000-0000000000e1', S1 = 'aaaaaaaa-0000-0000-0000-0000000000f1';
const H1 = 'aaaaaaaa-0000-0000-0000-0000000000f2', V1 = 'aaaaaaaa-0000-0000-0000-0000000000f3';
// Seeded inside a test: tests run one after another, so this can't overlap with the ones above.
test('set up made-up outfits, wear log and a study for the owner', () => asKept(OWNER, () => apply({
  insert: {
    outfits: [{ id: O1, look_id: 'LOOK-001', name: 'Test look' }],
    outfit_items: [{ outfit_id: O1, garment_id: G1, role: 'base', layer_order: 1 }, { outfit_id: O1, aspirational: 'NEW: black loafer', role: 'footwear' }],
    wear_events: [{ id: W1, worn_on: '2026-12-01', tag_state: 'tagged' }],
    wear_event_garments: [{ wear_event_id: W1, garment_id: G1 }],
    studies: [{ id: S1, study_code: 'ST-20261202-01', type: 'B', mode: 'overview', snapshot: { pieces: ['TE-01'] }, brief: 'Made-up brief' }],
    handoffs: [{ id: H1, handoff_code: 'HO-20261202-01', study_id: S1, author: 'chatgpt', schema_version: 1, raw: { ok: true }, content_sha256: 'b'.repeat(64) }],
    study_variants: [{ id: V1, study_id: S1, client_id: 'variant-a', label: 'A', outfit_id: O1 }],
    observations: [{ handoff_id: H1, study_id: S1, author: 'chatgpt', attributed_to: 'user', text: 'Prefers the compact top', evidence_type: 'user_confirmed', garment_refs: ['TE-01'] }],
    suggestions: [{ handoff_id: H1, study_id: S1, target: 'TE-01', operation: 'set_alteration_target', value: { length_mm: 610 }, idempotency_key: 'ST-20261202-01-TE01' }],
    evaluations: [{ variant_id: V1, aesthetic: 8 }],
    asset_links: [{ asset_id: P1, wear_event_id: W1, role: 'outfit photo' }],
  },
})));
const NEW_TABLES = ['outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'studies', 'handoffs', 'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links'];

test('the owner sees every new kind of record; a stranger and a visitor see none', async () => {
  await as(OWNER, async () => { for (const t of NEW_TABLES) assert.ok((await rows(t)).length >= 1, t); });
  await as(STRANGER, async () => { for (const t of NEW_TABLES) assert.equal((await rows(t)).length, 0, t); });
  for (const t of NEW_TABLES) await as(null, async () => { await refused(rows(t), /permission denied/); });
});

test('imported claims start unreviewed, and scores left blank stay blank', async () => {
  await as(OWNER, async () => {
    assert.equal((await rows('observations'))[0].review_state, 'unreviewed', 'even a claim of user confirmation');
    const [e] = await rows('evaluations');
    assert.equal(e.aesthetic, 8);
    assert.equal(e.render_fidelity, null);
    assert.equal(e.physical_fit, null);
  });
});

test('a stranger can’t put the owner’s pieces in their outfits, wear log or studies', async () => {
  const mine = 'bbbbbbbb-0000-0000-0000-0000000000d1';
  await as(STRANGER, async () => {
    await apply({ insert: { outfits: [{ id: mine, look_id: 'LOOK-001', name: 'Theirs' }] } });
    await refused(apply({ insert: { outfit_items: [{ outfit_id: mine, garment_id: G1, role: 'base' }] } }), /foreign key/);
  });
  await as(STRANGER, async () => { await refused(apply({ insert: { wear_event_garments: [{ wear_event_id: W1, garment_id: G1 }] } }), /foreign key/); });
  await as(STRANGER, async () => { await refused(apply({ insert: { handoffs: [{ handoff_code: 'HO-20261202-02', study_id: S1, author: 'chatgpt', schema_version: 1, raw: {}, content_sha256: 'c'.repeat(64) }] } }), /foreign key/); });
});

test('an outfit piece is either a real piece or a labelled one you don’t own, never both or neither', async () => {
  await as(OWNER, async () => { await refused(apply({ insert: { outfit_items: [{ outfit_id: O1, role: 'base' }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { outfit_items: [{ outfit_id: O1, garment_id: G1, aspirational: 'NEW: x', role: 'base' }] } }), /check constraint/); });
});

test('a photo link points at exactly one thing; scores belong to exactly one outfit or variant', async () => {
  await as(OWNER, async () => { await refused(apply({ insert: { asset_links: [{ asset_id: P1 }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { asset_links: [{ asset_id: P1, outfit_id: O1, study_id: S1 }] } }), /check constraint/); });
  await as(OWNER, async () => { await refused(apply({ insert: { evaluations: [{ outfit_id: O1, variant_id: V1, aesthetic: 5 }] } }), /check constraint/); });
});

test('what a study sent, and what a handoff said, never change afterwards', async () => {
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'studies', id: S1, revision: 1, fields: { brief: 'Rewritten', snapshot: { pieces: [] }, study_code: 'ST-20990101-01', conclusion: 'Compact wins' } }] });
    const [s] = await rows('studies');
    assert.equal(s.brief, 'Made-up brief');
    assert.deepEqual(s.snapshot, { pieces: ['TE-01'] });
    assert.equal(s.study_code, 'ST-20261202-01');
    assert.equal(s.conclusion, 'Compact wins', 'the conclusion can be written later');
    await apply({ update: [{ table: 'handoffs', id: H1, revision: 1, fields: { raw: { forged: true } } }] });
    assert.deepEqual((await rows('handoffs'))[0].raw, { ok: true });
  });
});

test('the same handoff or suggestion can’t be imported twice', async () => {
  await as(OWNER, async () => { await refused(apply({ insert: { handoffs: [{ handoff_code: 'HO-20261202-03', author: 'chatgpt', schema_version: 1, raw: {}, content_sha256: 'b'.repeat(64) }] } }), /duplicate key/); });
  await as(OWNER, async () => { await refused(apply({ insert: { suggestions: [{ handoff_id: H1, target: 'TE-01', operation: 'x', idempotency_key: 'ST-20261202-01-TE01' }] } }), /duplicate key/); });
});

test.after(async () => { await db.end(); });

test('who wrote a reply is chatgpt, claude or me; nothing else', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { handoffs: [{ handoff_code: 'HO-20261202-09', author: 'me', schema_version: 1, raw: {}, content_sha256: 'e'.repeat(64) }] } });
  });
  await as(OWNER, async () => {
    await refused(apply({ insert: { handoffs: [{ handoff_code: 'HO-20261202-08', author: 'someone', schema_version: 1, raw: {}, content_sha256: 'f'.repeat(64) }] } }), /author_check/);
  });
});

test('shipping, duties and other costs: amounts kept, negative refused', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TR-75', category: 'TR', name: 'Imported pants', price_cents: 32500, shipping_cents: 2356, duties_cents: 4919, other_costs_cents: 521 }] } });
    assert.deepEqual((await db.query("select shipping_cents, duties_cents, other_costs_cents from public.garments where catalogue_id = 'TR-75'")).rows[0], { shipping_cents: 2356, duties_cents: 4919, other_costs_cents: 521 });
  });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TR-74', category: 'TR', name: 'Bad', duties_cents: -1 }] } }), /duties_cents/); });
});

test('photo to add: the owner marks and clears it; a stranger can’t, and it must be yes or no', async () => {
  const id = await asKept(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TR-73', category: 'TR', name: 'Marked pants', photo_to_add: true }, { catalogue_id: 'TR-72', category: 'TR', name: 'Unmarked pants' }] } });
    const r = (await db.query("select catalogue_id, id, photo_to_add from public.garments where catalogue_id in ('TR-72', 'TR-73') order by catalogue_id")).rows;
    assert.deepEqual(r.map(x => x.photo_to_add), [false, true], 'off unless marked');
    return r[1].id;
  });
  const rev = async () => (await db.query('select revision from public.garments where id = $1', [id])).rows[0].revision;
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'garments', id, revision: await rev(), fields: { photo_to_add: false } }] });
    assert.equal((await db.query('select photo_to_add from public.garments where id = $1', [id])).rows[0].photo_to_add, false);
  });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'garments', id, revision: await rev(), fields: { photo_to_add: 'maybe' } }] })); });
  await as(STRANGER, async () => { await refused(apply({ update: [{ table: 'garments', id, revision: 1, fields: { photo_to_add: false } }] })); });
  await as(OWNER, async () => { assert.equal((await db.query('select photo_to_add from public.garments where id = $1', [id])).rows[0].photo_to_add, true, 'the stranger changed nothing'); });
});

test('a look’s cover and variation, and tags on a photo: kept when right, refused when wrong', async () => {
  const [a, o1, o2, g, ga, sa] = ['0b0b0b0b-0000-0000-0000-000000000001', '0b0b0b0b-0000-0000-0000-000000000002', '0b0b0b0b-0000-0000-0000-000000000003', '0b0b0b0b-0000-0000-0000-000000000004', '0b0b0b0b-0000-0000-0000-000000000005', '0b0b0b0b-0000-0000-0000-000000000006'];
  await asKept(STRANGER, async () => {
    await apply({ insert: { assets: [{ id: sa, ref_id: 'REF-0801', type: 'outfit', ingestion_state: 'placeholder' }] } });
  });
  await asKept(OWNER, async () => {
    await apply({ insert: {
      assets: [{ id: a, ref_id: 'REF-0800', type: 'outfit', ingestion_state: 'placeholder' }],
      garments: [{ id: g, catalogue_id: 'TE-90', category: 'TE', name: 'Tagged tee' }],
      outfits: [{ id: o1, look_id: 'LOOK-090', name: 'First' }, { id: o2, look_id: 'LOOK-091', name: 'Second', variant_of: o1, cover_asset_id: a }],
      garment_assets: [{ id: ga, garment_id: g, asset_id: a, tag_x: 420, tag_y: 610 }],
    } });
  });
  await as(OWNER, async () => {
    assert.deepEqual((await db.query('select variant_of, cover_asset_id from public.outfits where id = $1', [o2])).rows[0], { variant_of: o1, cover_asset_id: a });
    assert.deepEqual((await db.query('select tag_x, tag_y from public.garment_assets where id = $1', [ga])).rows[0], { tag_x: 420, tag_y: 610 });
  });
  const rev = async (t, id) => (await db.query(`select revision from public.${t} where id = $1`, [id])).rows[0].revision;
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'outfits', id: o1, revision: await rev('outfits', o1), fields: { variant_of: o1 } }] }), /not_own_variant/); });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'outfits', id: o1, revision: await rev('outfits', o1), fields: { cover_asset_id: sa } }] }), /outfits_cover_fk|foreign key/, 'not someone else’s photo'); });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'garment_assets', id: ga, revision: await rev('garment_assets', ga), fields: { tag_x: 1001 } }] }), /tag_x/); });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'garment_assets', id: ga, revision: await rev('garment_assets', ga), fields: { tag_y: null } }] }), /tag_both/); });
  await as(STRANGER, async () => { await refused(apply({ update: [{ table: 'garment_assets', id: ga, revision: 1, fields: { tag_x: 1, tag_y: 1 } }] })); });
  // Photo order: a position on a piece's photo and an order for a look's photos.
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'garment_assets', id: ga, revision: await rev('garment_assets', ga), fields: { position: 0 } }, { table: 'outfits', id: o2, revision: await rev('outfits', o2), fields: { photo_order: [a] } }] });
    assert.equal((await db.query('select position from public.garment_assets where id = $1', [ga])).rows[0].position, 0);
    assert.deepEqual((await db.query('select photo_order from public.outfits where id = $1', [o2])).rows[0].photo_order, [a]);
  });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'garment_assets', id: ga, revision: await rev('garment_assets', ga), fields: { position: 1000 } }] }), /position/); });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'outfits', id: o2, revision: await rev('outfits', o2), fields: { photo_order: Array.from({ length: 201 }, () => a) } }] }), /photo_order/); });
  await as(STRANGER, async () => { await refused(apply({ update: [{ table: 'garment_assets', id: ga, revision: 1, fields: { position: 1 } }] })); });
});

test('fit references: measurement names kept, anything else refused', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TR-77', category: 'TR', name: 'Reference trousers', fit_reference: ['inseam', 'waist'] }] } });
    assert.deepEqual((await db.query("select fit_reference from public.garments where catalogue_id = 'TR-77'")).rows[0].fit_reference, ['inseam', 'waist']);
  });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TR-76', category: 'TR', name: 'Bad reference', fit_reference: ['vibes'] }] } }), /fit_reference/); });
});

test('approved references are locked until unapproved; attempt codes must look right', async () => {
  const a = '0c0c0c0c-0000-0000-0000-000000000001';
  await asKept(OWNER, async () => {
    await apply({ insert: { assets: [{ id: a, ref_id: 'REF-0900', type: 'render', ingestion_state: 'placeholder', handoff_code: 'HO-20261209-01', approved_label: 'TR-02 front V2', approved_role: 'primary' }] } });
  });
  const rev = async () => (await db.query('select revision from public.assets where id = $1', [a])).rows[0]?.revision;
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'assets', id: a, revision: await rev(), fields: { deleted: true } }] }), /approved_locked/); });
  await as(OWNER, async () => { await refused(apply({ update: [{ table: 'assets', id: a, revision: await rev(), fields: { type: 'product' } }] }), /approved_locked/); });
  await as(OWNER, async () => {
    await apply({ update: [{ table: 'assets', id: a, revision: await rev(), fields: { approved_label: null, approved_role: null } }] });
    await apply({ update: [{ table: 'assets', id: a, revision: await rev(), fields: { deleted: true } }] });
  });
  await as(OWNER, async () => { await refused(apply({ insert: { assets: [{ ref_id: 'REF-0901', type: 'render', ingestion_state: 'placeholder', handoff_code: 'not a code' }] } }), /handoff_code/); });
  await as(OWNER, async () => { await refused(apply({ insert: { assets: [{ ref_id: 'REF-0902', type: 'render', ingestion_state: 'placeholder', approved_role: 'primary' }] } }), /role_needs_label/); });
});

test('wear notes: tied to a photo, about one of the listed things', async () => {
  const a = '0d0d0d0d-0000-0000-0000-000000000001';
  await asKept(OWNER, async () => { await apply({ insert: { assets: [{ id: a, ref_id: 'REF-0950', type: 'outfit', ingestion_state: 'placeholder' }] } }); });
  await as(OWNER, async () => {
    await apply({ insert: { observations: [{ asset_id: a, about: 'waist', text: 'Sat at my hips', garment_refs: ['TR-01'], author: 'me', attributed_to: 'user', evidence_type: 'physical_fitting', review_state: 'endorsed' }] } });
  });
  await as(OWNER, async () => { await refused(apply({ insert: { observations: [{ asset_id: a, about: 'vibes', text: 'x', author: 'me', attributed_to: 'user', evidence_type: 'physical_fitting' }] } }), /about/); });
  await as(STRANGER, async () => { await refused(apply({ insert: { observations: [{ asset_id: a, about: 'waist', text: 'x', author: 'me', attributed_to: 'user', evidence_type: 'physical_fitting' }] } })); });
});

test('official product name: kept up to 300 characters, longer refused', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TR-78', category: 'TR', name: 'Zigzag pants', product_name: 'MADE-UP LINEN/COTTON ZIGZAG PANTS' }] } });
    assert.equal((await db.query("select product_name from public.garments where catalogue_id = 'TR-78'")).rows[0].product_name, 'MADE-UP LINEN/COTTON ZIGZAG PANTS');
  });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TR-79', category: 'TR', name: 'Long', product_name: 'x'.repeat(301) }] } }), /product_name/); });
});

test('worn how on a measurement, and jobs that don’t apply to a piece: known values kept, others refused', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TR-77', category: 'TR', name: 'Cinch trousers', not_needed: ['photo'] }] } });
    const { rows } = await db.query("select id, revision, not_needed from public.garments where catalogue_id = 'TR-77'");
    assert.deepEqual(rows[0].not_needed, ['photo']);
    await apply({ insert: { measurements: [{ garment_id: rows[0].id, dimension: 'waist', value_mm: 380, method: 'flat', evidence: 'physical', config: 'cinched' }] } });
    const m = await db.query("select config from public.measurements where garment_id = $1", [rows[0].id]);
    assert.equal(m.rows[0].config, 'cinched');
  });
  const piece = async () => { await apply({ insert: { garments: [{ catalogue_id: 'TR-77', category: 'TR', name: 'Cinch trousers' }] } }); return (await db.query("select id, revision from public.garments where catalogue_id = 'TR-77'")).rows[0]; };
  await as(OWNER, async () => { const p = await piece(); await refused(apply({ insert: { measurements: [{ garment_id: p.id, dimension: 'waist', value_mm: 380, method: 'flat', evidence: 'physical', config: 'squished' }] } }), /config/); });
  await as(OWNER, async () => { const p = await piece(); await refused(apply({ update: [{ table: 'garments', id: p.id, revision: p.revision, fields: { not_needed: ['photo', 'everything'] } }] }), /not_needed/); });
});

test('vibes, shop and product code: tidy tags are kept, messy ones refused', async () => {
  await as(OWNER, async () => {
    await apply({ insert: { garments: [{ catalogue_id: 'TE-77', category: 'TE', name: 'Tagged tee', tags: ['rockstar', 'boxy'], bought_from: 'Made-up Shop', product_code: 'AB-1' }] } });
    const { rows } = await db.query("select tags, bought_from, product_code, revision, id from public.garments where catalogue_id = 'TE-77'");
    assert.deepEqual(rows[0].tags, ['rockstar', 'boxy']);
    assert.equal(rows[0].product_code, 'AB-1');
    await apply({ update: [{ table: 'garments', id: rows[0].id, revision: rows[0].revision, fields: { tags: ['quiet'] } }] });
    const after = await db.query("select tags from public.garments where catalogue_id = 'TE-77'");
    assert.deepEqual(after.rows[0].tags, ['quiet']);
  });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TE-78', category: 'TE', name: 'x', tags: ['Shouty'] }] } }), /tags_ok/); });
  await as(OWNER, async () => { await refused(apply({ insert: { garments: [{ catalogue_id: 'TE-79', category: 'TE', name: 'x', tags: ['x'.repeat(31)] }] } }), /tags_ok/); });
  await as(OWNER, async () => { await refused(apply({ insert: { outfits: [{ look_id: 'LOOK-077', name: 'x', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }] } }), /tags_ok/); });
});
