import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTags, allTags, sameTags } from '../../js/core/tags.js';
import { matchesQuery } from '../../js/core/search.js';

test('tags are tidied: lower case, trimmed, no repeats, from commas or semicolons', () => {
  assert.deepEqual(cleanTags(' Rockstar, quiet  Tailoring;rockstar,, #Boxy '), ['rockstar', 'quiet tailoring', 'boxy']);
  assert.deepEqual(cleanTags(['A', 'a', '']), ['a']);
  assert.equal(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 20);
  assert.equal(cleanTags('x'.repeat(40))[0].length, 30);
});

test('tags in use, most used first; search finds tags, codes and shops', () => {
  const data = { garments: [{ tags: ['rockstar', 'boxy'] }, { tags: ['rockstar'] }, { tags: ['gone'], deleted: true }], outfits: [{ tags: ['boxy'] }] };
  assert.deepEqual(allTags(data), [{ tag: 'boxy', count: 2 }, { tag: 'rockstar', count: 2 }]);
  assert.ok(sameTags(['a'], ['a']) && !sameTags(['a'], ['b']));
  const g = { catalogue_id: 'TE-01', category: 'TE', name: 'Tee', tags: ['rockstar'], product_code: 'AB-123', bought_from: 'Made-up Shop' };
  for (const q of ['rockstar', 'ab-123', 'made-up shop']) assert.ok(matchesQuery(g, q), q);
});
