import test from 'node:test'; import assert from 'node:assert/strict';
import { parseId, normalizeId, nextId, compareIds, groupOfId } from '../../js/core/ids.js';
import { toMm, fmtLength, fmtDelta, parseMoney, fmtMoney } from '../../js/core/units.js';
import { measurementProblems, readings, compare, methodsFor } from '../../js/core/measure.js';
import { gapsFor, summary } from '../../js/core/completeness.js';
import { parseCsv } from '../../js/core/csv.js';

test('catalogue IDs: parse, tidy, sort and group', () => {
  assert.deepEqual(parseId('TE-04'), { prefix: 'TE', number: 4 });
  assert.equal(parseId('ZZ-01'), null, 'unknown prefix');
  assert.equal(parseId('TE4'), null);
  assert.equal(normalizeId(' te-4 '), 'TE-04');
  assert.equal(normalizeId('TR 112'), 'TR-112');
  assert.equal(normalizeId('XX-1'), null);
  assert.deepEqual(['TE-10', 'CT-01', 'TE-02'].sort(compareIds), ['CT-01', 'TE-02', 'TE-10']);
  assert.equal(groupOfId('CG-03'), 'bottoms');
  assert.equal(groupOfId('TL-01'), 'outer');
});

test('next ID counts every ID ever used, so none is reused', () => {
  assert.equal(nextId('TE', []), 'TE-01');
  assert.equal(nextId('TE', ['TE-01', 'TE-07', 'KN-09']), 'TE-08');
  assert.equal(nextId('KN', ['TE-01', 'KN-09']), 'KN-10');
});

test('lengths are whole millimetres and keep the number as entered', () => {
  assert.equal(toMm('23.5', 'in'), 597);
  assert.equal(toMm('44,5', 'cm'), 445);
  assert.equal(toMm('0', 'cm'), null);
  assert.equal(toMm('abc', 'in'), null);
  assert.equal(toMm('10', 'ft'), null);
  assert.equal(fmtLength(597, 'in'), '23.5″');
  assert.equal(fmtLength(597, 'cm'), '59.7 cm');
  assert.equal(fmtLength(610, 'in', { value: 24, unit: 'in' }), '24″');
  assert.equal(fmtLength(null, 'in'), '–');
  assert.equal(fmtDelta(20, 'cm'), '+2 cm');
  assert.equal(fmtDelta(-20, 'in'), '−0.8″');
  assert.equal(fmtDelta(1, 'in'), 'same');
});

test('money is whole cents', () => {
  assert.equal(parseMoney('$1,234.50'), 123450);
  assert.equal(parseMoney('260'), 26000);
  assert.equal(parseMoney('12.5'), 1250);
  assert.equal(parseMoney('about 40'), null);
  assert.equal(parseMoney(''), null);
  assert.equal(fmtMoney(123450), '$1,234.50');
  assert.equal(fmtMoney(26000), '$260');
});

test('a measurement needs a method unless it is a draft', () => {
  const m = { dimension: 'length', value_mm: 610, method: null, evidence: 'physical' };
  assert.deepEqual(measurementProblems(m), ['Say how it was measured.']);
  assert.deepEqual(measurementProblems(m, { draft: true }), []);
  assert.ok(measurementProblems({ ...m, method: 'flat', value_mm: 0 }).includes('Enter a length.'));
  assert.ok(measurementProblems({ ...m, method: 'sideways' }).length);
  assert.deepEqual(methodsFor('length'), ['high_point_shoulder', 'back_collar', 'other']);
  assert.ok(methodsFor('thigh').includes('flat'));
});

const M = (garment_id, dimension, value_mm, method, evidence = 'physical', measured_on = '2026-01-01') => ({ id: `${garment_id}-${dimension}-${evidence}-${measured_on}`, garment_id, dimension, value_mm, method, evidence, measured_on });

test('readings keep listed and measured side by side, latest of each', () => {
  const ms = [M('a', 'length', 700, 'high_point_shoulder', 'listed'), M('a', 'length', 690, 'high_point_shoulder', 'physical', '2026-01-01'), M('a', 'length', 610, 'high_point_shoulder', 'physical', '2026-03-01'), { ...M('a', 'sleeve', 600, 'centre_back'), deleted: true }];
  const r = readings(ms, 'a');
  assert.equal(r.length.listed.value_mm, 700);
  assert.equal(r.length.physical.value_mm, 610);
  assert.equal(r.sleeve, undefined, 'deleted readings are ignored');
});

test('comparison only uses readings taken the same way', () => {
  const ms = [M('a', 'length', 610, 'high_point_shoulder'), M('b', 'length', 600, 'high_point_shoulder'), M('a', 'sleeve', 640, 'centre_back'), M('b', 'sleeve', 600, 'shoulder_seam'), M('a', 'chest_flat', 560, 'flat')];
  const rows = Object.fromEntries(compare(ms, 'a', 'b').map(r => [r.dim, r]));
  assert.equal(rows.length.delta, 10);
  assert.equal(rows.sleeve.comparable, false);
  assert.equal(rows.sleeve.why, 'Measured differently');
  assert.equal(rows.chest_flat.why, 'Not measured on the other piece');
});

test('completeness: what each piece still needs', () => {
  const tee = { id: 'g1', catalogue_id: 'TE-01', status: 'owned', verification: 'Confirmed' };
  const data = { measurements: [], links: [], assets: [] };
  assert.deepEqual(gapsFor(tee, data), ['photo', 'measurements']);
  data.assets.push({ id: 'p1', ingestion_state: 'placeholder' });
  data.links.push({ garment_id: 'g1', asset_id: 'p1' });
  assert.ok(gapsFor(tee, data).includes('photo'), 'a reference with no file yet is not a photo');
  data.assets[0].ingestion_state = 'ready';
  data.measurements.push(M('g1', 'chest_flat', 560, 'flat'), M('g1', 'length', 610, null));
  assert.deepEqual(gapsFor(tee, data), ['method']);
  assert.deepEqual(gapsFor({ ...tee, verification: 'Unconfirmed: which one?' }, data), ['method', 'confirm']);
  assert.deepEqual(gapsFor({ ...tee, status: 'wishlist' }, data), [], 'wishlist pieces are never gaps');
  assert.deepEqual(gapsFor({ id: 'g2', catalogue_id: 'BG-01', status: 'owned' }, { ...data, links: [{ garment_id: 'g2', asset_id: 'p1' }] }), [], 'bags need no measurements');
  assert.deepEqual(gapsFor(tee, { measurements: [], requirePhoto: false }), ['measurements'], 'before photo upload exists, a missing photo is not a gap');
  const s = summary([tee, { id: 'g2', catalogue_id: 'BG-01', status: 'owned' }, { id: 'g3', catalogue_id: 'TE-02', status: 'sold' }], data);
  assert.equal(s.total, 2);
  assert.equal(s.method, 1);
  assert.equal(s.photo, 1);
});

test('CSV: quotes, commas, new lines inside quotes, Windows line ends', () => {
  const rows = parseCsv('﻿ID,Name,Notes\r\nTE-01,"Boxy tee, black","Says ""hem""\nlater"\r\n\r\n');
  assert.deepEqual(rows, [['ID', 'Name', 'Notes'], ['TE-01', 'Boxy tee, black', 'Says "hem"\nlater']]);
});
