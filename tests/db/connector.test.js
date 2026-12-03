// The connector's tools, run as the owner against a throwaway Postgres with every migration, the same
// way the Edge Function runs them (database rules on, through apply_writes). Undo is checked too.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { z } from 'zod';
import { TOOLS, undoWrites, INSTRUCTIONS } from '../../supabase/functions/_shared/form/connector.js';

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
  const [act] = (await as(OWNER, "select * from public.activity where tool = 'update_piece'")).rows;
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

test('a stranger’s connector sees and changes nothing of the owner’s', async () => {
  const theirs = storeFor(STRANGER);
  assert.match(said(await run('overview', {}, theirs)), /0 pieces/);
  assert.ok((await run('update_piece', { id: 'TR-01', changes: { colour: 'Red' } }, theirs)).isError);
  await assert.rejects(theirs.apply({ insert: { activity: [{ actor: 'connector', tool: 'x', summary: 'x', undo: {} }] }, update: [{ table: 'garments', id: 'aaaaaaaa-0000-0000-0000-000000000001', revision: 1, fields: { colour: 'Red' } }] }), /conflict/);
  await assert.rejects(store.apply({ insert: { activity: [{ actor: 'someone', tool: 'x', summary: 'x' }] } }), /check/);
});

test.after(() => db.end());
