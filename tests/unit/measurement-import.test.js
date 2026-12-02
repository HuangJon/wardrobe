import test from 'node:test';
import assert from 'node:assert/strict';
import { planMeasurementImport, dimensionFrom, methodFrom } from '../../js/core/measurement-import.js';

const data = () => ({
  garments: [{ id: 'g1', catalogue_id: 'TE-01' }, { id: 'g2', catalogue_id: 'TR-01' }],
  measurements: [{ id: 'm1', garment_id: 'g1', dimension: 'chest_flat', value_mm: 520, method: 'flat', evidence: 'listed' }],
});
const CSV = `ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note
TE-01,Pit to pit,52,cm,Laid flat,Listed,Size chart,,
TE-01,Length,27.5,in,HPS,Mine,,2026-12-01,
TR-01,Hem,32,cm,flat,listed,Shop chart,,
TR-01,Rise,31,cm,,listed,,,
ZZ-01,Waist,80,cm,flat,listed,,,
TR-01,Inseam,76,feet,crotch seam,listed,,,
TR-01,Waist,84,cm,Around,listed,,,
TR-01,Waist,84,cm,Around,listed,,,`;

test('everyday words for measurements and methods', () => {
  assert.equal(dimensionFrom('Pit to pit'), 'chest_flat');
  assert.equal(dimensionFrom('hem'), 'leg_opening');
  assert.equal(dimensionFrom('leg_opening'), 'leg_opening');
  assert.equal(methodFrom('HPS'), 'high_point_shoulder');
  assert.equal(methodFrom('center back'), 'centre_back');
  assert.equal(methodFrom('sideways'), null);
});

test('dry run: adds new readings, skips what is already there, explains every skip', () => {
  const p = planMeasurementImport(CSV, data());
  assert.deepEqual(p.missing, []);
  assert.deepEqual(p.counts, { new: 3, changed: 0, same: 2, skipped: 3 });
  const added = p.writes.insert.measurements;
  assert.deepEqual(added.map(m => [m.dimension, m.value_mm, m.method, m.evidence]), [
    ['length', 699, 'high_point_shoulder', 'physical'], ['leg_opening', 320, 'flat', 'listed'], ['waist', 840, 'around', 'listed']]);
  assert.equal(added[0].original_value, 27.5);
  assert.equal(added[0].original_unit, 'in');
  assert.equal(added[0].measured_on, '2026-12-01');
  const why = p.items.filter(i => i.kind === 'skipped').map(i => i.problems.join(' '));
  assert.ok(why.some(w => /Say how it was measured/.test(w)));
  assert.ok(why.some(w => /ZZ-01/.test(w)));
  assert.ok(why.some(w => /Unit “feet”/.test(w)));
});

test('a file without the needed columns imports nothing', () => {
  const p = planMeasurementImport('ID,Value\nTE-01,50', data());
  assert.deepEqual(p.missing, ['dimension', 'unit', 'evidence']);
  assert.equal(p.writes.insert.measurements.length, 0);
});
