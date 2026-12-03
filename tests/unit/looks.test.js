import test from 'node:test';
import assert from 'node:assert/strict';
import { lookPieces, lookReadiness, howWorn, newLookWrites, roleFor } from '../../js/core/looks.js';

let n = 0;
const uid = () => `u${++n}`;
const data = {
  garments: [
    { id: 'g1', catalogue_id: 'TE-01', status: 'owned' }, { id: 'g2', catalogue_id: 'TR-01', status: 'arriving' },
    { id: 'g3', catalogue_id: 'CT-01', status: 'sold' }, { id: 'g4', catalogue_id: 'FW-01', status: 'owned' },
  ],
  outfit_items: [
    { id: 'i1', outfit_id: 'o1', garment_id: 'g4', role: 'footwear', layer_order: 0 },
    { id: 'i2', outfit_id: 'o1', garment_id: 'g1', role: 'base', layer_order: 0, styling: 'tucked', simulated_length_mm: 610, simulated_method: 'high_point_shoulder' },
    { id: 'i3', outfit_id: 'o1', aspirational: 'NEW: black loafer', role: 'footwear', layer_order: 1 },
    { id: 'i4', outfit_id: 'o1', garment_id: 'g2', role: 'trousers', layer_order: 0 },
    { id: 'i5', outfit_id: 'o1', garment_id: 'g3', role: 'outer', layer_order: 0 },
    { id: 'i6', outfit_id: 'o1', garment_id: 'g1', role: 'mid', layer_order: 0, deleted: true },
  ],
};

test('pieces come in wearing order with where each stands', () => {
  const p = lookPieces({ id: 'o1' }, data);
  assert.deepEqual(p.map(x => x.item.id), ['i2', 'i5', 'i4', 'i1', 'i3']);
  assert.deepEqual(p.map(x => x.state), ['owned', 'gone', 'arriving', 'owned', 'new']);
  const r = lookReadiness(p);
  assert.equal(r.wearable, false);
  assert.deepEqual(r.blockers, ['1 arriving', '1 not owned', '1 no longer here']);
  assert.equal(lookReadiness(p.filter(x => x.state === 'owned')).wearable, true);
});

test('how a piece is worn, with simulated lengths labelled', () => {
  assert.equal(howWorn(data.outfit_items[1], mm => `${mm / 10} cm`), 'tucked · length 61 cm, from the high point of the shoulder (planned, not real yet)');
  assert.equal(howWorn({}, String), '');
});

test('a new look gets roles from the kind of piece and labels pieces not owned', () => {
  assert.equal(roleFor('CT-01'), 'outer');
  assert.match(newLookWrites({ id: 'o', look_id: 'LOOK-001', name: ' ', pieces: [], uid }).error, /name/);
  assert.match(newLookWrites({ id: 'o', look_id: 'LOOK-001', name: 'A', pieces: [], uid }).error, /at least one/);
  const w = newLookWrites({ id: 'o', look_id: 'LOOK-001', name: '  Office  ', pieces: [{ garment: data.garments[0] }, { garment: { id: 'x', catalogue_id: 'TE-02' } }, { aspirational: 'grey scarf' }], uid });
  assert.equal(w.insert.outfits[0].name, 'Office');
  assert.deepEqual(w.insert.outfit_items.map(i => [i.role, i.layer_order, i.garment_id || i.aspirational]), [['base', 0, 'g1'], ['base', 1, 'x'], ['accessory', 0, 'NEW: grey scarf']]);
});
