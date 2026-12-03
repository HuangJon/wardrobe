import test from 'node:test';
import assert from 'node:assert/strict';
import { undoWrites } from '../../js/core/activity.js';

test('undoing an add keeps anything changed since, and says which', () => {
  const record = { id: 'a1', revision: 1, undo: { delete: [{ table: 'garments', id: 'g1' }, { table: 'garments', id: 'g2' }] } };
  const data = { garments: [{ id: 'g1', catalogue_id: 'TE-01', revision: 3, deleted: false }, { id: 'g2', catalogue_id: 'TE-02', revision: 1, deleted: false }] };
  const w = undoWrites(record, data);
  assert.deepEqual(w.kept, ['TE-01'], 'TE-01 was edited or re-imported since: kept');
  assert.deepEqual(w.update.filter(u => u.table === 'garments').map(u => u.id), ['g2']);
});
