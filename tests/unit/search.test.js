import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesQuery } from '../../js/core/search.js';

const trousers = { catalogue_id: 'TR-01', category: 'TR', name: 'Wide pleated trousers', colour: 'Black' };
const jeans = { catalogue_id: 'DN-01', category: 'DN', name: 'Straight selvedge', colour: 'Indigo' };
const beanie = { catalogue_id: 'HW-01', category: 'HW', name: 'Ribbed beanie', colour: 'Black' };
const coat = { catalogue_id: 'CT-01', category: 'CT', name: 'Long wool coat', brand: 'Made-up Label' };
const tee = { catalogue_id: 'TE-03', category: 'TE', name: 'Faded tee', size_label: 'M' };

test('everyday words find the right kind of piece', () => {
  for (const q of ['pants', 'bottoms', 'trousers', 'pant']) assert.ok(matchesQuery(trousers, q), q);
  assert.ok(matchesQuery(jeans, 'pants'));
  assert.ok(matchesQuery(jeans, 'jeans'));
  for (const q of ['hat', 'hats', 'accessories', 'headwear']) assert.ok(matchesQuery(beanie, q), q);
  for (const q of ['jacket', 'outerwear', 'coats']) assert.ok(matchesQuery(coat, q), q);
  for (const q of ['tops', 'shirt', 't-shirt']) assert.ok(matchesQuery(tee, q), q);
  assert.ok(!matchesQuery(tee, 'pants'));
  assert.ok(!matchesQuery(trousers, 'hat'));
});

test('every word must match; IDs, brands and colours still work', () => {
  assert.ok(matchesQuery(trousers, 'black pants'));
  assert.ok(!matchesQuery(jeans, 'black pants'));
  assert.ok(matchesQuery(coat, 'made-up'));
  assert.ok(matchesQuery(tee, 'te-03'));
  assert.ok(matchesQuery(tee, ''));
});
