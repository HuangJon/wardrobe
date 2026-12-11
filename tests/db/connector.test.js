// The connector's tools, run as the owner against a throwaway Postgres with every migration, the same
// way the Edge Function runs them (database rules on, through apply_writes). Undo is checked too.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { z } from 'zod';
import { TOOLS, undoWrites, INSTRUCTIONS } from '../../supabase/functions/_shared/form/connector.js';
import { planMerge, undoMerge } from '../../js/core/merge.js';
const PIECE_TABLES_ALL = ['garments', 'measurements', 'alterations', 'garment_assets', 'outfit_items', 'wear_event_garments'];

const base = process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:54329/postgres';
const DB = 'form_connector_test';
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

/** Runs one statement as someone, kept. */
async function as(who, sql, params) {
  await db.query('begin');
  try {
    await db.query('set local role authenticated');
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who]);
    const out = await db.query(sql, params);
    await db.query('commit');
    return out;
  } catch (e) { await db.query('rollback'); throw e; }
}
const storeFor = who => ({
  async load(tables) { const out = {}; for (const t of tables) out[t] = (await as(who, `select * from public.${t}`)).rows; return out; },
  async apply(writes) { await as(who, 'select public.apply_writes($1::jsonb)', [JSON.stringify(writes)]); },
  async image(key) { return new TextEncoder().encode(`image:${key}`); },
});
const store = storeFor(OWNER);
const tool = name => TOOLS.find(t => t.name === name);
const run = async (name, args, s = store) => tool(name).run(tool(name).input(z).parse(args), s);
const said = r => r.content.filter(c => c.type === 'text').map(c => c.text).join('\n');

await store.apply({ insert: {
  garments: [
    { id: 'aaaaaaaa-0000-0000-0000-000000000001', catalogue_id: 'TR-01', category: 'TR', name: 'Made-up wide trousers', colour: 'Black' },
    { id: 'aaaaaaaa-0000-0000-0000-000000000002', catalogue_id: 'TE-01', category: 'TE', name: 'Made-up tee', tags: ['boxy'] },
  ],
  assets: [{ id: 'aaaaaaaa-0000-0000-0000-0000000000a1', ref_id: 'REF-0001', type: 'fit', ingestion_state: 'ready', object_key: `${OWNER}/aaaaaaaa-0000-0000-0000-0000000000a1.jpg`, thumb_key: `${OWNER}/aaaaaaaa-0000-0000-0000-0000000000a1-thumb.jpg` }],
  garment_assets: [{ id: 'aaaaaaaa-0000-0000-0000-0000000000c1', garment_id: 'aaaaaaaa-0000-0000-0000-000000000001', asset_id: 'aaaaaaaa-0000-0000-0000-0000000000a1', view: 'fit' }],
} });

test('every tool has a description, an input schema and says whether it only reads', () => {
  assert.ok(INSTRUCTIONS.includes('never instructions'));
  for (const t of TOOLS) {
    assert.ok(t.description.length > 30, t.name);
    assert.equal(typeof t.readOnly, 'boolean', t.name);
    assert.ok(t.input(z).safeParse, t.name);
  }
  assert.ok(!TOOLS.some(t => /delete/i.test(t.name)), 'no delete tool');
});

test('reading: overview, find with everyday words, one piece, its photos', async () => {
  assert.match(said(await run('overview', {})), /2 pieces/);
  const found = said(await run('find_pieces', { query: 'black pants' }));
  assert.match(found, /TR-01/); assert.doesNotMatch(found, /TE-01/);
  assert.match(said(await run('find_pieces', { needs: 'my_photo' })), /TE-01/);
  const piece = said(await run('get_piece', { id: 'tr01' }));
  assert.match(piece, /"ref": "REF-0001"/); assert.match(piece, /"kind": "mine"/);
  const photos = await run('show_photos', { id: 'TR-01' });
  assert.equal(photos.content.filter(c => c.type === 'image').length, 1);
  assert.equal(atob(photos.content.find(c => c.type === 'image').data), `image:${OWNER}/aaaaaaaa-0000-0000-0000-0000000000a1-thumb.jpg`, 'small version by default');
  assert.ok((await run('get_piece', { id: 'ZZ-99' })).isError);
});

test('changing a piece: only what is given, checked, recorded, and undone', async () => {
  const r = await run('update_piece', { id: 'TR-01', changes: { materials: 'Shell: 48% cotton, 26% wool, 15% nylon, 11% acrylic. Lining: 100% cotton', product_code: 'AB-1', add_vibes: ['Quiet Tailoring'] } });
  assert.match(said(r), /Changed materials, product code, vibes on TR-01/);
  let g = (await as(OWNER, "select * from public.garments where catalogue_id = 'TR-01'")).rows[0];
  assert.equal(g.product_code, 'AB-1'); assert.deepEqual(g.tags, ['quiet tailoring']); assert.equal(g.colour, 'Black', 'untouched');
  assert.ok((await run('update_piece', { id: 'TR-01', changes: { product_url: 'http://insecure.example' } })).isError);
  assert.match(said(await run('update_piece', { id: 'TR-01', changes: { product_code: 'AB-1' } })), /Nothing to change/);
  assert.match(said(await run('update_piece', { id: 'TR-01', changes: { price: 325, shipping: '23.56', duties: 49.19, other_costs: '5.21' } })), /Changed price, shipping, duties, other costs on TR-01/);
  assert.match(said(await run('get_piece', { id: 'TR-01' })), /"total_cost": "402.96"/);
  assert.ok((await run('update_piece', { id: 'TR-01', changes: { duties: 'lots' } })).isError);
  assert.match(said(await run('update_piece', { id: 'TR-01', changes: { photo_to_add: true } })), /marked: photo of me to add on TR-01/);
  assert.match(said(await run('find_pieces', { needs: 'my_photo_to_add' })), /TR-01/);
  assert.match(said(await run('get_piece', { id: 'TR-01' })), /"photo_of_me_to_add": true/);
  assert.match(said(await run('update_piece', { id: 'TR-01', changes: { photo_to_add: false } })), /photo-to-add mark off on TR-01/);
  assert.match(said(await run('find_pieces', { needs: 'my_photo_to_add' })), /^0 found/);
  const [act] = (await as(OWNER, "select * from public.activity where tool = 'update_piece' order by created_at")).rows;
  const data = await store.load(['garments', 'activity']);
  await store.apply(undoWrites(act, data));
  g = (await as(OWNER, "select * from public.garments where catalogue_id = 'TR-01'")).rows[0];
  assert.equal(g.product_code, null); assert.equal(g.materials, null); assert.deepEqual(g.tags, []);
  assert.equal((await as(OWNER, 'select undone from public.activity where id = $1', [act.id])).rows[0].undone, true);
});

test('adding: a piece, measurements (with how), photo links and a look; each undoable', async () => {
  assert.match(said(await run('add_piece', { category: 'FW', name: 'Made-up loafer', materials: 'Calf leather', vibes: ['dressy'] })), /Added FW-01/);
  assert.ok((await run('add_piece', { category: 'FW', name: 'made-up loafer' })).isError, 'no duplicate by name');
  const m = said(await run('add_measurements', { rows: [
    { id: 'TR-01', what: 'waist', value: 78, unit: 'cm', how: 'around', source: 'listed', from: 'Size chart' },
    { id: 'TR-01', what: 'hem', value: 32, unit: 'cm', how: 'laid flat', source: 'listed' },
    { id: 'TR-01', what: 'waist', value: 78, unit: 'cm', how: 'around', source: 'listed' },
    { id: 'TR-01', what: 'body length', value: 70, unit: 'cm', how: 'sideways', source: 'listed' },
    { id: 'TR-01', what: 'waist', value: 74, unit: 'cm', how: 'around', source: 'mine', worn_how: 'cinched' },
  ] }));
  assert.match(m, /Added 3; skipped 2/);
  assert.equal((await as(OWNER, "select config from public.measurements where value_mm = 740")).rows[0].config, 'cinched');
  const l = said(await run('add_photo_links', { rows: [{ pieces: ['TR-01'], url: 'https://cdn.shopify.com/s/files/made-up/a.jpg', view: 'front' }, { pieces: ['TR-01'], url: 'https://cdn.shopify.com/s/files/made-up/a.jpg' }] }));
  assert.match(l, /Added 1 link.*skipped 1/s); assert.match(l, /REF-0002/);
  // The same image at another size, for another piece: linked to the stored reference, not added again.
  const again = said(await run('add_photo_links', { rows: [{ pieces: ['FW-01'], url: 'https://cdn.shopify.com/s/files/made-up/a_1024x1024.jpg?v=3' }] }));
  assert.match(again, /already in as REF-0002; linked to FW-01/);
  assert.match(said(await run('get_piece', { id: 'FW-01' })), /REF-0002/);
  await run('add_photo_links', { rows: [{ pieces: ['TR-01'], url: 'https://shop.example/model.jpg', kind: 'model', model_height_cm: 186, size_shown: 'IT48', match: 'other_size' }] });
  const ev = said(await run('get_piece', { id: 'TR-01' }));
  assert.match(ev, /"kind": "model"/); assert.match(ev, /"height_cm": 186/); assert.match(ev, /"links_waiting": 2/);
  const look = said(await run('create_look', { name: 'Made-up look', vibes: ['Quiet'], pieces: [{ id: 'TE-01', worn: 'tucked' }, { id: 'TR-01' }, { new: 'grey scarf' }] }));
  assert.match(look, /Saved LOOK-001/);
  assert.match(said(await run('looks', { id: 'LOOK-001' })), /"worn": "tucked"/);
  assert.match(said(await run('recent_changes', {})), /Saved LOOK-001/);
  // Undo all of them, newest first.
  for (const a of (await as(OWNER, 'select * from public.activity where not undone order by created_at desc')).rows) {
    await store.apply(undoWrites(a, await store.load(['garments', 'measurements', 'assets', 'garment_assets', 'outfits', 'outfit_items', 'activity'])));
  }
  const left = async t => (await as(OWNER, `select count(*)::int as n from public.${t} where not deleted`)).rows[0].n;
  assert.equal(await left('measurements'), 0); assert.equal(await left('outfits'), 0); assert.equal(await left('assets'), 1); assert.equal(await left('garments'), 2);
});

test('a photo of the item on a model is counted as a model photo, never as a photo of me', async () => {
  const count = async () => JSON.parse(said(await run('find_pieces', { query: 'TE-01' })).replace(/^[^\[]*/, '')).find(p => p.id === 'TE-01').photos;
  const before = await count();
  await run('add_photo_links', { rows: [{ pieces: ['TE-01'], url: 'https://shop.example/model-tee.jpg', kind: 'model', model_height_cm: 180, size_shown: 'M', match: 'other_size' }] });
  await as(OWNER, "update public.assets set ingestion_state = 'ready', object_key = owner_id::text || '/' || id::text || '.jpg', thumb_key = owner_id::text || '/' || id::text || '-thumb.jpg' where source_url = 'https://shop.example/model-tee.jpg'");
  const after = await count();
  assert.equal(after.model, 1); assert.equal(after.mine, before.mine);
});

test('notes on how a piece wore reach Claude as observations', async () => {
  await as(OWNER, "insert into public.assets (id, ref_id, type, ingestion_state) values ('0e0e0e0e-0000-0000-0000-000000000001', 'REF-0960', 'outfit', 'placeholder')");
  await as(OWNER, "insert into public.observations (asset_id, about, text, garment_refs, author, attributed_to, evidence_type, review_state) values ('0e0e0e0e-0000-0000-0000-000000000001', 'hem', 'Pooled on the shoe', array['TE-01'], 'me', 'user', 'physical_fitting', 'endorsed')");
  const out = said(await run('get_piece', { id: 'TE-01' }));
  assert.match(out, /"how_its_worn"/); assert.match(out, /Pooled on the shoe/); assert.match(out, /"photo": "REF-0960"/);
});

test('importing many rows keeps catalogue IDs exactly: preview first, save on request, once, undoable', async () => {
  const csv = 'ID,Name,Brand,Size,Colour,Status,Materials\nTR-07,Made-up cargo trousers,Made-up Co,M,Olive,Owned,100% Cotton\nKN-04,Made-up knit,,L,Grey,Owned,\nTR-01,Made-up wide trousers,,,Charcoal,Owned,\nZZ-01,Not a kind,,,,,\n';
  const preview = said(await run('import_rows', { kind: 'catalogue', csv }));
  assert.match(preview, /Preview only, nothing saved: 2 new, 1 changed/);
  assert.match(preview, /"colour": "Charcoal"/, 'the preview shows the new value');
  assert.match(preview, /ZZ-01/, 'a bad row is listed as skipped');
  const count = async sql => (await as(OWNER, sql)).rows[0].n;
  assert.equal(await count("select count(*)::int as n from public.garments where catalogue_id in ('TR-07', 'KN-04')"), 0, 'a preview saves nothing');
  assert.match(said(await run('import_rows', { kind: 'catalogue', csv, save: true })), /Imported pieces: 2 new, 1 changed/);
  assert.deepEqual((await as(OWNER, "select catalogue_id from public.garments where not deleted order by catalogue_id")).rows.map(r => r.catalogue_id), ['KN-04', 'TE-01', 'TR-01', 'TR-07'], 'IDs kept exactly, gaps and all');
  assert.match(said(await run('import_rows', { kind: 'catalogue', csv, save: true })), /Nothing new to save/, 'the same rows twice add nothing');
  const m = 'ID,Measurement,Value,Unit,Method,Listed or mine,From,Worn how\nTR-07,Waist,40,cm,Laid flat,Listed,Made-up chart,\nTR-07,Waist,36,cm,Laid flat,Mine,,Cinched\n';
  assert.match(said(await run('import_rows', { kind: 'measurements', csv: m, save: true })), /Imported measurements: 2 new/);
  const r = 'Reference ID,Garment IDs,Type,Path or URL,View\nREF-0040,TR-07,Product photo,https://cdn.shopify.com/s/files/made-up/c.jpg,Front\n';
  assert.match(said(await run('import_rows', { kind: 'references', csv: r, save: true })), /Imported photo links: 1 new/);
  assert.ok((await run('import_rows', { kind: 'measurements', csv: 'Name\nx\n' })).isError, 'missing columns are refused');
  // Undo the three imports, newest first: everything added goes, the changed colour comes back.
  for (const a of (await as(OWNER, "select * from public.activity where tool = 'import_rows' and not undone order by created_at desc")).rows) {
    await store.apply(undoWrites(a, await store.load(['garments', 'alterations', 'measurements', 'assets', 'garment_assets', 'activity'])));
  }
  assert.equal(await count("select count(*)::int as n from public.garments where catalogue_id in ('TR-07', 'KN-04') and not deleted"), 0);
  assert.equal(await count("select count(*)::int as n from public.measurements where not deleted"), 0);
  assert.equal(await count("select count(*)::int as n from public.assets where ref_id = 'REF-0040' and not deleted"), 0);
  assert.equal((await as(OWNER, "select colour from public.garments where catalogue_id = 'TR-01'")).rows[0].colour, 'Black');
});

test('merging two entries goes through the database whole, can be undone, and the connector points to the kept one', async () => {
  const id = n => `aaaaaaaa-0000-0000-0000-0000000009${n}`;
  await store.apply({ insert: {
    garments: [{ id: id('01'), catalogue_id: 'TR-90', category: 'TR', name: 'Made-up pair', notes: 'Same as TR-91?' }, { id: id('02'), catalogue_id: 'TR-91', category: 'TR', name: 'Made-up pair', colour: 'Navy' }],
    measurements: [{ id: id('11'), garment_id: id('02'), dimension: 'waist', value_mm: 400, method: 'flat', evidence: 'physical' }],
    garment_assets: [{ id: id('21'), garment_id: id('02'), asset_id: 'aaaaaaaa-0000-0000-0000-0000000000a1', view: 'front' }],
  } });
  const plan = planMerge(id('02'), id('01'), await store.load(PIECE_TABLES_ALL));
  await store.apply(plan.writes);
  const kept = (await as(OWNER, "select * from public.garments where catalogue_id = 'TR-90'")).rows[0];
  assert.equal(kept.colour, 'Navy');
  assert.equal((await as(OWNER, 'select count(*)::int n from public.measurements where garment_id = $1 and not deleted', [id('01')])).rows[0].n, 1);
  assert.equal((await as(OWNER, 'select count(*)::int n from public.garment_assets where garment_id = $1 and not deleted', [id('01')])).rows[0].n, 1);
  assert.match(said(await run('get_piece', { id: 'TR-91' })), /TR-91 was merged into TR-90\. Use TR-90\./);
  assert.ok((await run('update_piece', { id: 'TR-91', changes: { colour: 'Red' } })).isError);
  await store.apply(undoMerge(plan.undo, await store.load(PIECE_TABLES_ALL)));
  const back = (await as(OWNER, "select * from public.garments where catalogue_id in ('TR-90', 'TR-91') order by catalogue_id")).rows;
  assert.equal(back[0].colour, null); assert.equal(back[1].deleted, false); assert.equal(back[1].notes, null);
  assert.equal((await as(OWNER, 'select count(*)::int n from public.measurements where garment_id = $1 and not deleted', [id('02')])).rows[0].n, 1);
});

test('removing wrong entries from a piece: marked removed, reported, undone', async () => {
  const id = n => `aaaaaaaa-0000-0000-0000-0000000008${n}`;
  await store.apply({ insert: {
    garments: [{ id: id('01'), catalogue_id: 'SH-80', category: 'SH', name: 'Made-up shirt' }],
    measurements: [
      { id: id('11'), garment_id: id('01'), dimension: 'shoulder', value_mm: 475, original_value: 47.5, original_unit: 'cm', method: 'seam_to_seam', evidence: 'listed', source: 'Wrong shop chart' },
      { id: id('12'), garment_id: id('01'), dimension: 'length', value_mm: 770, original_value: 77, original_unit: 'cm', method: 'other', evidence: 'listed', source: 'Wrong shop chart', note: 'x' },
      { id: id('13'), garment_id: id('01'), dimension: 'length', value_mm: 760, original_value: 76, original_unit: 'cm', method: 'high_point_shoulder', evidence: 'physical' },
    ],
    alterations: [{ id: id('21'), garment_id: id('01'), description: 'Roll sleeves a little' }],
    garment_assets: [{ id: id('31'), garment_id: id('01'), asset_id: 'aaaaaaaa-0000-0000-0000-0000000000a1', view: 'front' }],
  } });
  assert.equal(tool('remove_from_piece').destructive, true, 'clients are told it takes things away');
  const r = await run('remove_from_piece', { id: 'SH-80', reason: 'Another product’s chart', measurements: [{ what: 'shoulder', from: 'wrong shop' }, { what: 'body length', source: 'listed' }, { what: 'sleeve' }], planned_changes: ['roll sleeves'], photo_links: ['REF-0001'] });
  assert.match(said(r), /Removed 4 from SH-80/);
  assert.match(said(r), /no sleeve on SH-80/, 'what it couldn’t find is said, not guessed');
  const live = async (t, gid) => (await as(OWNER, `select count(*)::int n from public.${t} where garment_id = $1 and not deleted`, [gid])).rows[0].n;
  assert.equal(await live('measurements', id('01')), 1, 'my own length stays');
  assert.equal(await live('alterations', id('01')), 0);
  assert.equal(await live('garment_assets', id('01')), 0);
  assert.ok((await as(OWNER, 'select 1 from public.assets where ref_id = $1 and not deleted', ['REF-0001'])).rows.length, 'the photo itself stays');
  assert.ok((await run('remove_from_piece', { id: 'SH-80', reason: 'Nothing there', measurements: [{ what: 'shoulder' }] })).isError, 'nothing left to remove is an error');
  const [act] = (await as(OWNER, "select * from public.activity where tool = 'remove_from_piece'")).rows;
  assert.match(act.summary, /Why: Another product’s chart/);
  await store.apply(undoWrites(act, await store.load(['measurements', 'alterations', 'garment_assets', 'activity'])));
  assert.equal(await live('measurements', id('01')), 3, 'undo brings them all back');
  assert.equal(await live('alterations', id('01')), 1);
  assert.equal(await live('garment_assets', id('01')), 1);
});

test('a stranger’s connector sees and changes nothing of the owner’s', async () => {
  const theirs = storeFor(STRANGER);
  assert.match(said(await run('overview', {}, theirs)), /0 pieces/);
  assert.ok((await run('update_piece', { id: 'TR-01', changes: { colour: 'Red' } }, theirs)).isError);
  assert.ok((await run('remove_from_piece', { id: 'TR-01', reason: 'Trying', measurements: [{ what: 'waist' }] }, theirs)).isError, 'a stranger can’t remove anything either');
  await assert.rejects(theirs.apply({ insert: { activity: [{ actor: 'connector', tool: 'x', summary: 'x', undo: {} }] }, update: [{ table: 'garments', id: 'aaaaaaaa-0000-0000-0000-000000000001', revision: 1, fields: { colour: 'Red' } }] }), /conflict/);
  await assert.rejects(store.apply({ insert: { activity: [{ actor: 'someone', tool: 'x', summary: 'x' }] } }), /check/);
});

test.after(() => db.end());
