import test from 'node:test';
import assert from 'node:assert/strict';
import { sortPieces, brandList, bulkWrites, bulkUndo } from '../../js/core/closet.js';

// Made-up pieces only.
const g = (id, cat, extra = {}) => ({ id, catalogue_id: cat, name: 'Piece', revision: 1, deleted: false, ...extra });
const list = [
  g('a', 'TE-02', { name: 'Boxy tee', brand: 'linea', price_cents: 3000, created_at: '2026-01-02' }),
  g('b', 'TE-01', { name: 'Anorak', brand: 'Field & Co.', created_at: '2026-03-01' }),
  g('c', 'TE-10', { name: 'Cardigan', brand: 'Linea', price_cents: 9000, created_at: '2026-02-01' }),
];
const ids = l => l.map(x => x.catalogue_id);

test('the closet sorts several ways, with blanks last and catalogue order for ties', () => {
  assert.deepEqual(ids(sortPieces(list, 'id')), ['TE-01', 'TE-02', 'TE-10']);
  assert.deepEqual(ids(sortPieces(list, 'newest')), ['TE-01', 'TE-10', 'TE-02']);
  assert.deepEqual(ids(sortPieces(list, 'price')), ['TE-10', 'TE-02', 'TE-01'], 'no price goes last');
  assert.deepEqual(ids(sortPieces(list, 'name')), ['TE-01', 'TE-02', 'TE-10']);
  const worn = new Map([['c', { count: 5 }], ['a', { count: 1 }]]);
  assert.deepEqual(ids(sortPieces(list, 'worn', worn)), ['TE-10', 'TE-02', 'TE-01']);
  assert.deepEqual(ids(sortPieces(list, 'least', worn)), ['TE-01', 'TE-02', 'TE-10']);
  assert.deepEqual(ids(sortPieces(list, 'brand')), ['TE-01', 'TE-02', 'TE-10']);
});

test('brands are counted together whatever their capitals, shown the most common way', () => {
  assert.deepEqual(brandList([...list, g('d', 'TE-11', { brand: 'Linea' })]), [
    { key: 'field & co.', label: 'Field & Co.', count: 1 },
    { key: 'linea', label: 'Linea', count: 3 },
  ]);
});

test('several pieces change at once, and only the ones that need it', () => {
  const l = [g('a', 'TE-01', { status: 'arriving', tags: ['quiet'] }), g('b', 'TE-02', { status: 'owned', tags: [] }), g('x', 'TE-03', { deleted: true })];
  const r = bulkWrites(l, ['a', 'b', 'x'], { status: 'owned', addTag: ' Quiet ' });
  assert.equal(r.changed, 2);
  assert.deepEqual(r.writes.update.find(u => u.id === 'a').fields, { status: 'owned' }, 'already tagged: only the status changes');
  assert.deepEqual(r.writes.update.find(u => u.id === 'b').fields, { tags: ['quiet'] });
  assert.deepEqual(bulkWrites(l, ['a'], { removeTag: 'quiet', season: '26FW' }).writes.update[0].fields, { tags: [], season: '26FW' });
  assert.equal(bulkWrites(l, ['b'], { status: 'owned' }).changed, 0, 'nothing to change, nothing sent');
  const back = bulkUndo(r.undo, l.map(x => ({ ...x, revision: 2 })));
  assert.deepEqual(back.update.map(u => [u.id, u.revision, u.fields]), [['a', 2, { status: 'arriving' }], ['b', 2, { tags: [] }]]);
});

test('marking several pieces as having a photo of me to add, and taking it off', () => {
  const l = [g('a', 'TE-01', { photo_to_add: true }), g('b', 'TE-02', {}), g('c', 'TE-03', { photo_to_add: false })];
  const on = bulkWrites(l, ['a', 'b', 'c'], { photoToAdd: 'yes' });
  assert.deepEqual(on.writes.update.map(u => [u.id, u.fields]), [['b', { photo_to_add: true }], ['c', { photo_to_add: true }]], 'already marked: left alone');
  assert.deepEqual(bulkUndo(on.undo, l).update.map(u => u.fields), [{ photo_to_add: false }, { photo_to_add: false }], 'undo puts the mark back off');
  assert.deepEqual(bulkWrites(l, ['a', 'b'], { photoToAdd: 'no' }).writes.update.map(u => [u.id, u.fields]), [['a', { photo_to_add: false }]]);
  assert.equal(bulkWrites(l, ['a'], { photoToAdd: '' }).changed, 0, 'left as it is');
});
