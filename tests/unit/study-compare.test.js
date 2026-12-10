import test from 'node:test'; import assert from 'node:assert/strict';
import { compareOrder } from '../../js/core/study-compare.js';

const v = (label, user_rank = null, shortlisted = false, extra = {}) => ({ id: label, label, user_rank, shortlisted, ...extra });

test('shortlisted variants come first, then by rank; ties and no rank are fine', () => {
  const list = [v('A', 2), v('B', 1), v('C', 2, true), v('D'), v('E', 1, true), v('F', 3, false, { deleted: true })];
  assert.deepEqual(compareOrder(list).map(x => [x.v.label, x.place]), [['E', 'Tied 1st'], ['C', 'Tied 2nd'], ['B', 'Tied 1st'], ['A', 'Tied 2nd'], ['D', 'No rank']]);
  assert.deepEqual(compareOrder(list, { shortlistOnly: true }).map(x => x.v.label), ['E', 'C']);
  assert.equal(compareOrder([v('A', 11), v('B', 3)]).map(x => x.place).join(), '3rd,11th');
});
