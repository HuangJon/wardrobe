import test from 'node:test';
import assert from 'node:assert/strict';
import { makeZip } from '../../js/core/zip.js';
import { readZip, crcOk, planRestore } from '../../js/core/restore.js';

const keysFor = id => ({ object_key: `me/${id}.jpg`, thumb_key: `me/${id}-thumb.jpg` });
const G = (id, cid, extra = {}) => ({ id, catalogue_id: cid, category: 'TE', name: 'Made-up tee', status: 'owned', revision: 3, created_at: 'x', owner_id: 'old', ...extra });
const backup = () => ({
  manifest: { app: 'FORM', kind: 'full-backup', exported_at: '2026-11-01T10:00:00Z', photos: [{ id: 'a1', ref_id: 'REF-0001', path: 'photos/REF-0001.jpg' }, { id: 'a2', ref_id: 'REF-0002', path: 'photos/REF-0002.jpg' }] },
  records: { tables: {
    garments: [G('g1', 'TE-01'), G('g2', 'TE-02'), G('g3', 'TE-03')],
    measurements: [{ id: 'm1', garment_id: 'g1', dimension: 'chest', value_mm: 500, method: 'flat_pit_to_pit' }, { id: 'm9', garment_id: 'gone', dimension: 'chest', value_mm: 1, method: 'x' }],
    assets: [
      { id: 'a1', ref_id: 'REF-0001', type: 'fit', ingestion_state: 'ready', object_key: 'old/a1.jpg', thumb_key: 'old/a1-thumb.jpg' },
      { id: 'a2', ref_id: 'REF-0002', type: 'fit', ingestion_state: 'ready', object_key: 'old/a2.jpg', thumb_key: 'old/a2-thumb.jpg' },
      { id: 'a3', ref_id: 'REF-0003', type: 'fit', ingestion_state: 'ready', object_key: 'old/a3.jpg', thumb_key: 'old/a3-thumb.jpg' },
    ],
    garment_assets: [{ id: 'l1', garment_id: 'g1', asset_id: 'a1' }, { id: 'l2', garment_id: 'g3', asset_id: 'a3' }],
  } },
});
const photos = new Map([['photos/REF-0001.jpg', { ok: true }], ['photos/REF-0002.jpg', { ok: false }]]);

test('reads back a zip the app made, with checksums', () => {
  const z = makeZip([{ name: 'manifest.json', data: '{"a":1}' }, { name: 'photos/REF-0001.jpg', data: new Uint8Array([1, 2, 3, 250]) }]);
  const e = readZip(z);
  assert.deepEqual(e.map(x => x.name), ['manifest.json', 'photos/REF-0001.jpg']);
  assert.ok(e.every(crcOk));
  const broken = z.slice(); broken[broken.indexOf(250)] = 7;
  assert.equal(crcOk(readZip(broken)[1]), false);
  assert.throws(() => readZip(new Uint8Array(40)), e2 => /isn’t a .zip/.test(e2.reason));
});

test('into an empty account: everything comes back, photos moved to this account’s folder', () => {
  const p = planRestore(backup(), photos, {}, keysFor);
  assert.deepEqual(p.errors, []);
  assert.equal(p.insert.garments.length, 3);
  assert.equal(p.insert.garments[0].revision, undefined, 'only writable fields');
  assert.deepEqual(p.insert.measurements.map(m => m.id), ['m1']);
  assert.ok(p.skipped.some(s => s.id === 'm9'));
  const [a1, a2, a3] = p.insert.assets;
  assert.deepEqual([a1.object_key, a1.ingestion_state], ['me/a1.jpg', 'uploading']);
  assert.deepEqual([a2.object_key, a2.ingestion_state], [null, 'placeholder'], 'failed checksum → add the file');
  assert.equal(a3.ingestion_state, 'placeholder', 'missing from the zip');
  assert.deepEqual(p.uploads.map(u => u.id), ['a1']);
  assert.equal(p.insert.garment_assets.length, 2);
});

test('running it twice adds nothing; a changed entry here is kept as it is', () => {
  const b = backup();
  const first = planRestore(b, photos, {}, keysFor);
  const now = { ...first.insert, assets: first.insert.assets.map(a => ({ ...a, ingestion_state: a.id === 'a1' ? 'ready' : a.ingestion_state })) };
  now.garments = now.garments.map(g => (g.id === 'g2' ? { ...g, name: 'Renamed here' } : g));
  const again = planRestore(b, photos, now, keysFor);
  assert.deepEqual(Object.values(again.insert).flat(), []);
  const s = Object.fromEntries(again.summary.map(x => [x.table, x]));
  assert.equal(s.garments.already, 2);
  assert.equal(s.garments.differs, 1);
});

test('an upload that didn’t finish is retried', () => {
  const b = backup();
  const p = planRestore(b, photos, { assets: [{ ...b.records.tables.assets[0], ingestion_state: 'uploading' }] }, keysFor);
  assert.deepEqual(p.retries.map(r => r.asset.id), ['a1']);
});

test('a different entry using the same ID is a clash, and what hangs off it is skipped', () => {
  const p = planRestore(backup(), photos, { garments: [G('other', 'TE-01')] }, keysFor);
  assert.ok(p.skipped.some(s => s.id === 'g1' && /TE-01 is already used/.test(s.why)));
  assert.ok(p.skipped.some(s => s.id === 'm1'));
  assert.ok(p.skipped.some(s => s.id === 'l1'));
});

test('refuses anything that isn’t a FORM backup, or from a newer version', () => {
  assert.match(planRestore({ manifest: { app: 'X' }, records: {} }, photos, {}, keysFor).errors[0], /isn’t a FORM full backup/);
  const b = backup(); b.records.tables.mystery = [];
  assert.match(planRestore(b, photos, {}, keysFor).errors[0], /Update the app/);
});

test('a restore covers every table the app keeps, including Changes from Claude', async () => {
  const { RESTORE_ORDER } = await import('../../js/core/restore.js');
  const { TABLE_NAMES } = await import('../../js/data/tables.js');
  assert.deepEqual([...RESTORE_ORDER].sort(), [...TABLE_NAMES].sort());
});

test('a backup from a newer version of the app is refused, not half-restored', () => {
  const b = backup();
  b.manifest = { ...b.manifest, schema_version: 99 };
  assert.match(planRestore(b, photos, {}, keysFor).errors[0], /newer version/);
});

test('a variation comes back after the look it varies, and a link to something not restored is let go, not the look', () => {
  const b = backup();
  b.records.tables.outfits = [
    { id: 'o2', look_id: 'LOOK-002', name: 'Made-up variation', status: 'concept', variant_of: 'o1', cover_asset_id: 'a1' },
    { id: 'o1', look_id: 'LOOK-001', name: 'Made-up look', status: 'real' },
    { id: 'o3', look_id: 'LOOK-003', name: 'Orphan variation', status: 'concept', variant_of: 'not-here', cover_asset_id: 'not-here' },
  ];
  const p = planRestore(b, photos, {}, keysFor);
  assert.deepEqual(p.insert.outfits.map(o => o.id), ['o1', 'o3', 'o2'], 'bases first');
  assert.equal(p.insert.outfits.find(o => o.id === 'o2').variant_of, 'o1');
  assert.equal(p.insert.outfits.find(o => o.id === 'o2').cover_asset_id, 'a1');
  const orphan = p.insert.outfits.find(o => o.id === 'o3');
  assert.deepEqual([orphan.variant_of, orphan.cover_asset_id], [null, null]);
  assert.ok(p.skipped.some(s => s.id === 'o3' && /no longer linked/.test(s.why)));
});
