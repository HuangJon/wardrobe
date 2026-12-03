import test from 'node:test';
import assert from 'node:assert/strict';
import { planMerge, undoMerge, describeMerge, mergedInto, sameReason, possibleDuplicates, pairKey } from '../../js/core/merge.js';

// Made-up pieces only.
const g = (id, cat, extra = {}) => ({ id, catalogue_id: cat, category: cat.slice(0, 2), name: 'Wide trousers', status: 'owned', revision: 1, deleted: false, ...extra });
const world = () => ({
  garments: [
    g('a', 'TR-03', { brand: 'Field & Co.', size_label: 'M', notes: 'Might be the same pair as TR-04.' }),
    g('b', 'TR-04', { brand: 'Field & Co.', colour: 'Black', product_code: 'X-1', tags: ['quiet'], notes: 'Bought second hand.' }),
  ],
  measurements: [
    { id: 'm1', garment_id: 'b', dimension: 'waist', value_mm: 800, evidence: 'listed', revision: 1, deleted: false },
    { id: 'm2', garment_id: 'b', dimension: 'inseam', value_mm: 760, evidence: 'physical', revision: 2, deleted: false },
    { id: 'm3', garment_id: 'a', dimension: 'waist', value_mm: 800, evidence: 'listed', revision: 1, deleted: false },
  ],
  alterations: [{ id: 'al1', garment_id: 'b', description: 'Hem 2 cm', revision: 1, deleted: false }],
  garment_assets: [
    { id: 'l1', garment_id: 'b', asset_id: 'p1', revision: 1, deleted: false },
    { id: 'l2', garment_id: 'b', asset_id: 'p2', revision: 1, deleted: false },
    { id: 'l3', garment_id: 'a', asset_id: 'p2', revision: 1, deleted: false },
  ],
  outfit_items: [{ id: 'o1', outfit_id: 'look', garment_id: 'b', role: 'trousers', revision: 1, deleted: false }],
  wear_event_garments: [{ id: 'w1', wear_event_id: 'day', garment_id: 'b', revision: 1, deleted: false }],
});

test('merging moves everything onto the kept piece, without doubling what it already has', () => {
  const d = world();
  const p = planMerge('b', 'a', d);
  assert.equal(p.writes.insert.measurements.length, 1, 'the same waist reading is not copied twice');
  assert.equal(p.writes.insert.measurements[0].dimension, 'inseam');
  assert.ok(p.writes.insert.measurements.every(m => m.garment_id === 'a' && m.id !== 'm2' && !('revision' in m)));
  assert.equal(p.writes.insert.garment_assets.length, 1, 'a photo already on the kept piece is not linked twice');
  assert.equal(p.writes.insert.outfit_items[0].garment_id, 'a');
  assert.equal(p.writes.insert.wear_event_garments[0].garment_id, 'a');
  assert.equal(describeMerge(p.summary), '1 measurement, 1 planned change, 1 photo, 1 look, 1 day worn');
  const retired = p.writes.update.find(u => u.id === 'b');
  assert.equal(retired.fields.deleted, true);
  assert.match(retired.fields.notes, /^Merged into TR-03\. Bought second hand\./);
  const kept = p.writes.update.find(u => u.id === 'a');
  assert.equal(kept.fields.colour, 'Black', 'a missing fact is filled in');
  assert.equal(kept.fields.product_code, 'X-1');
  assert.equal(kept.fields.size_label, undefined, 'a fact the kept piece has is left alone');
  assert.deepEqual(kept.fields.tags, ['quiet']);
  assert.match(kept.fields.notes, /From TR-04: Bought second hand\./);
  for (const id of ['m1', 'm2', 'al1', 'l1', 'l2', 'o1', 'w1']) assert.ok(p.writes.update.some(u => u.id === id && u.fields.deleted), `${id} retired from the merged piece`);
});

test('a merge can be undone, using the revisions rows have by then', () => {
  const d = world();
  const p = planMerge('b', 'a', d);
  // Apply it by hand, the way the repository would.
  for (const [t, rows] of Object.entries(p.writes.insert)) for (const r of rows) d[t].push({ ...r, revision: 1, deleted: false });
  for (const u of p.writes.update) Object.assign(d[u.table].find(r => r.id === u.id), u.fields, { revision: d[u.table].find(r => r.id === u.id).revision + 1 });
  assert.equal(mergedInto(d.garments.find(x => x.id === 'b')), 'TR-03');
  const back = undoMerge(p.undo, d);
  const b = back.update.find(u => u.id === 'b');
  assert.deepEqual(b.fields, { deleted: false, notes: 'Bought second hand.' });
  assert.equal(b.revision, 2);
  assert.equal(back.update.find(u => u.id === 'm2').fields.deleted, false, 'the original reading comes back');
  assert.equal(back.update.find(u => u.id === 'a').fields.colour, null, 'filled-in facts are cleared again');
  assert.equal(back.update.filter(u => u.fields.deleted === true).length, 5, 'the copies are taken away');
});

test('merging needs two different pieces still in the closet', () => {
  const d = world();
  assert.throws(() => planMerge('a', 'a', d));
  d.garments[1].deleted = true;
  assert.throws(() => planMerge('b', 'a', d));
  assert.equal(mergedInto({ deleted: false, notes: 'Merged into TR-03.' }), null, 'only a retired piece redirects');
});

test('pieces that might be the same are suggested, with why', () => {
  const [a, b] = world().garments;
  assert.equal(sameReason(a, b), 'A note says they may be the same');
  assert.equal(sameReason(g('x', 'TE-01', { product_code: 'K9' }), g('y', 'TE-02', { product_code: 'k9' })), 'Same product code');
  assert.equal(sameReason(g('x', 'TE-01', { product_url: 'https://shop.example/p/1?variant=2' }), g('y', 'TE-02', { product_url: 'https://shop.example/p/1' })), 'Same product link');
  assert.equal(sameReason(g('x', 'TE-01', { brand: 'Linea', name: 'Boxy cotton tee' }), g('y', 'TE-02', { brand: 'linea', name: 'Cotton boxy tee' })), 'Same brand and a very similar name');
  assert.equal(sameReason(g('x', 'TE-01', { brand: 'Linea', name: 'Boxy cotton tee', size_label: 'S' }), g('y', 'TE-02', { brand: 'Linea', name: 'Boxy cotton tee', size_label: 'L' })), null, 'two sizes are two pieces');
  assert.equal(sameReason(g('x', 'TE-01', { brand: 'Linea', name: 'Boxy tee', colour: 'White' }), g('y', 'TE-02', { brand: 'Linea', name: 'Boxy tee', colour: 'Black' })), null, 'two colours are two pieces');
  assert.equal(sameReason(g('x', 'TE-01', { product_code: 'K9' }), g('y', 'SH-01', { product_code: 'K9' })), null, 'different kinds are never compared');
  assert.equal(sameReason(g('x', 'TE-01', { size_label: 'S', notes: 'Same as TE-02?' }), g('y', 'TE-02', { size_label: 'L' })), 'A note says they may be the same', 'your note wins over a size difference');
  const list = world().garments;
  assert.equal(possibleDuplicates(list).length, 1);
  assert.equal(possibleDuplicates(list, [pairKey(list[1], list[0])]).length, 0, '"Not the same" hides the pair');
});
