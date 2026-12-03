import test from 'node:test';
import assert from 'node:assert/strict';
import { fitWords, fitReferences, idsIn, boughtFields } from '../../js/core/wishlist.js';
import { lookPieces, lookReadiness } from '../../js/core/looks.js';
import { referenceConfidence } from '../../js/core/focused.js';

// Made-up pieces only.
const g = (id, cat, status = 'owned') => ({ id, catalogue_id: cat, category: cat.slice(0, 2), name: 'Piece', status, deleted: false });
const m = (gid, dimension, value_mm, method = 'flat', evidence = 'physical') => ({ id: `${gid}-${dimension}`, garment_id: gid, dimension, value_mm, method, evidence, deleted: false });

test('differences read as plain words', () => {
  assert.equal(fitWords('length', 20, 'cm'), '2 cm longer');
  assert.equal(fitWords('chest_flat', -25.4, 'in'), '1″ narrower');
  assert.equal(fitWords('waist', 3, 'cm'), 'about the same');
  assert.equal(fitWords('inseam', -30, 'cm'), '3 cm shorter');
});

test('a wished-for piece is compared with owned pieces of its kind, most comparable first', () => {
  const data = {
    garments: [g('w', 'TR-09', 'wishlist'), g('a', 'TR-01'), g('b', 'CG-01'), g('c', 'TR-02', 'sold'), g('d', 'TE-01')],
    measurements: [m('w', 'waist', 400, 'flat', 'listed'), m('w', 'inseam', 760, 'crotch_seam', 'listed'),
      m('a', 'waist', 390), m('b', 'waist', 395), m('b', 'inseam', 740, 'crotch_seam'), m('c', 'waist', 400), m('d', 'chest_flat', 500)],
  };
  const refs = fitReferences(data.garments[0], data);
  assert.deepEqual(refs.map(r => [r.g.catalogue_id, r.common]), [['TR-01', 1], ['CG-01', 2]], 'same category first; sold and other kinds left out');
  assert.equal(refs[1].rows.find(r => r.dim === 'inseam').delta, 20);
});

test('why I want it: IDs found; bought it: on its way or here, with price', () => {
  assert.deepEqual(idsIn('Replaces tr-04 and goes with CT-01'), ['TR-04', 'CT-01']);
  assert.deepEqual(boughtFields({ year: null }, { price_cents: 24000, bought_from: ' Made-up Shop ', year: 2026 }).fields, { status: 'arriving', price_cents: 24000, bought_from: 'Made-up Shop', year: 2026 });
  assert.deepEqual(boughtFields({ year: 2025 }, { here: true, year: 2026 }).fields, { status: 'owned' }, 'a year already set stays');
});

test('a wishlist piece in a look is labelled as such, and a study of it is a try-out', () => {
  const data = { garments: [g('w', 'TR-09', 'wishlist'), g('a', 'TE-01')], outfit_items: [{ id: 'i1', outfit_id: 'o', garment_id: 'w', role: 'trousers', layer_order: 0 }, { id: 'i2', outfit_id: 'o', garment_id: 'a', role: 'base', layer_order: 0 }] };
  const p = lookPieces({ id: 'o' }, data);
  assert.deepEqual(p.map(x => x.state), ['owned', 'wishlist']);
  assert.deepEqual(lookReadiness(p).blockers, ['1 on your wishlist']);
  assert.equal(referenceConfidence([{ g: data.garments[0], refs: [], measured: true }], []), 'exploratory');
});
