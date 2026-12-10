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

test('a “Worn how” column keeps cinched or planned readings apart from the main one', async () => {
  const { configFrom } = await import('../../js/core/measurement-import.js');
  assert.equal(configFrom(''), '');
  assert.equal(configFrom('As it is now'), '');
  assert.equal(configFrom('Cinched'), 'cinched');
  assert.equal(configFrom('before alteration'), 'before_alteration');
  assert.equal(configFrom('Simulated'), 'planned');
  assert.equal(configFrom('squashed'), null);
  const existing = { garments: [{ id: 'g1', catalogue_id: 'TR-01' }], measurements: [{ id: 'm', garment_id: 'g1', dimension: 'waist', method: 'flat', evidence: 'physical', value_mm: 420 }] };
  const plan = planMeasurementImport('ID,Measurement,Value,Unit,Method,Listed or mine,Worn how\nTR-01,Waist,38,cm,Laid flat,Mine,Cinched\nTR-01,Waist,42,cm,Laid flat,Mine,\nTR-01,Inseam,70,cm,Crotch seam,Mine,squashed\n', existing);
  assert.deepEqual(plan.writes.insert.measurements.map(m => [m.value_mm, m.config]), [[380, 'cinched']]);
  assert.equal(plan.items[0].warnings.length, 0, 'a cinched waist does not replace the main one');
  assert.equal(plan.counts.same, 1);
  assert.match(plan.items[2].problems[0], /Worn how “squashed”/);
});

test('finer measurement names from size charts are understood', () => {
  assert.equal(dimensionFrom('Front length'), 'front_length');
  assert.equal(dimensionFrom('Back length'), 'length');
  assert.equal(dimensionFrom('Bicep'), 'upper_arm');
  assert.equal(dimensionFrom('Hip'), 'seat');
  assert.equal(dimensionFrom('Back rise'), 'back_rise');
  assert.equal(dimensionFrom('Outseam'), 'outseam');
  assert.equal(methodFrom('side seam'), 'side_seam');
});
