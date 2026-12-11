import test from 'node:test'; import assert from 'node:assert/strict';
import { referencesFor, againstReferences, referenceWrites } from '../../js/core/fit-reference.js';

const g = (id, cat, extra = {}) => ({ id, catalogue_id: cat, revision: 1, ...extra });
const m = (garment_id, dimension, value_mm, method, evidence = 'physical') => ({ garment_id, dimension, value_mm, method, evidence, measured_on: '2026-01-01' });
const data = {
  garments: [g('r', 'TR-02', { fit_reference: ['inseam', 'waist'] }), g('n', 'CG-09'), g('t', 'TE-01', { fit_reference: ['length'] })],
  measurements: [m('r', 'inseam', 770, 'crotch_seam'), m('r', 'waist', 390, 'flat'), m('n', 'inseam', 790, 'crotch_seam', 'listed'), m('n', 'waist', 800, 'around', 'listed')],
};

test('references are per kind of piece: trousers against trousers, tops against tops', () => {
  assert.deepEqual(Object.keys(referencesFor(data, 'bottoms')).sort(), ['inseam', 'waist']);
  assert.deepEqual(Object.keys(referencesFor(data, 'tops')), ['length']);
});

test('a new piece is shown against your references, only when measured the same way', () => {
  const rows = againstReferences(data, data.garments[1]);
  const inseam = rows.find(r => r.dim === 'inseam'), waist = rows.find(r => r.dim === 'waist');
  assert.equal(inseam.delta, 20, '2 cm longer than the reference');
  assert.equal(inseam.ref.catalogue_id, 'TR-02');
  assert.equal(waist.comparable, false); assert.equal(waist.why, 'Measured differently');
  assert.deepEqual(againstReferences(data, data.garments[0]), [], 'a reference isn’t compared with itself');
});

test('choosing a new reference moves that measurement from the old one, and says so', () => {
  const w = referenceWrites(data, data.garments[1], ['inseam']);
  assert.deepEqual(w.moved.map(x => [x.from.catalogue_id, x.dims]), [['TR-02', ['inseam']]]);
  assert.deepEqual(w.update.find(u => u.id === 'r').fields.fit_reference, ['waist']);
  assert.deepEqual(w.update.find(u => u.id === 'n').fields.fit_reference, ['inseam']);
  assert.equal(referenceWrites(data, data.garments[0], ['inseam', 'waist']).update.length, 0, 'nothing to save when unchanged');
});
