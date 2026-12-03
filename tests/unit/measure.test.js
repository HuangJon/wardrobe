import test from 'node:test';
import assert from 'node:assert/strict';

test('a reading taken another way (cinched, planned) never stands in for the main one', async () => {
  const { readings, otherReadings, compare } = await import('../../js/core/measure.js');
  const ms = [
    { id: '1', garment_id: 'a', dimension: 'waist', value_mm: 420, method: 'flat', evidence: 'physical', measured_on: '2026-11-01' },
    { id: '2', garment_id: 'a', dimension: 'waist', value_mm: 380, method: 'flat', evidence: 'physical', measured_on: '2026-12-01', config: 'cinched' },
    { id: '3', garment_id: 'a', dimension: 'inseam', value_mm: 700, method: 'crotch_seam', evidence: 'physical', config: 'planned' },
    { id: '4', garment_id: 'b', dimension: 'waist', value_mm: 400, method: 'flat', evidence: 'physical' },
  ];
  assert.equal(readings(ms, 'a').waist.physical.value_mm, 420, 'the newer cinched reading does not replace it');
  assert.equal(readings(ms, 'a').inseam, undefined, 'a planned length is not a real inseam');
  assert.deepEqual(Object.fromEntries(Object.entries(otherReadings(ms, 'a')).map(([k, v]) => [k, v.map(m => m.config)])), { waist: ['cinched'], inseam: ['planned'] });
  assert.equal(compare(ms, 'a', 'b').find(r => r.dim === 'waist').delta, 20, 'comparisons use the main readings only');
});
