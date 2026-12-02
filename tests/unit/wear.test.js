import test from 'node:test';
import assert from 'node:assert/strict';
import { wearStats, coverage, toTag, recentSets, tagSuggestions, wearWrites, retagWrites } from '../../js/core/wear.js';

let n = 0;
const uid = () => `u${++n}`;
const garments = [
  { id: 'g1', catalogue_id: 'TE-01', status: 'owned' }, { id: 'g2', catalogue_id: 'TR-01', status: 'owned' },
  { id: 'g3', catalogue_id: 'FW-01', status: 'owned' }, { id: 'g4', catalogue_id: 'KN-01', status: 'sold' },
];
const data = {
  garments,
  wear_events: [
    { id: 'e1', worn_on: '2026-11-20', tag_state: 'tagged' },
    { id: 'e2', worn_on: '2026-11-28', tag_state: 'tagged' },
    { id: 'e3', worn_on: '2026-11-28', tag_state: 'tagged' }, // a second outfit the same day
    { id: 'e4', worn_on: '2026-12-01', tag_state: 'to_tag', asset_id: 'a1' },
    { id: 'e5', worn_on: '2026-11-29', tag_state: 'tagged', deleted: true },
  ],
  wear_event_garments: [
    { id: 'l1', wear_event_id: 'e1', garment_id: 'g1' }, { id: 'l2', wear_event_id: 'e1', garment_id: 'g2' },
    { id: 'l3', wear_event_id: 'e2', garment_id: 'g1' }, { id: 'l4', wear_event_id: 'e2', garment_id: 'g2' },
    { id: 'l5', wear_event_id: 'e3', garment_id: 'g1' }, { id: 'l6', wear_event_id: 'e3', garment_id: 'g3', deleted: true },
    { id: 'l7', wear_event_id: 'e5', garment_id: 'g3' },
  ],
};

test('wears count days, not outfits; deleted events and links count for nothing', () => {
  const s = wearStats(data);
  assert.deepEqual(s.get('g1'), { count: 2, last: '2026-11-28' });
  assert.deepEqual(s.get('g2'), { count: 2, last: '2026-11-28' });
  assert.equal(s.get('g3'), undefined);
});

test('coverage counts logged days in the window', () => {
  assert.deepEqual(coverage(data, '2026-12-02', 30), { logged: 3, days: 30 });
  assert.deepEqual(coverage(data, '2026-12-02', 7), { logged: 2, days: 7 });
});

test('photos to tag, newest first', () => {
  assert.deepEqual(toTag(data).map(e => e.id), ['e4']);
});

test('same-as offers one entry per distinct set, newest first', () => {
  const r = recentSets(data);
  assert.deepEqual(r.map(x => x.garmentIds), [['g1', 'g2'], ['g1']].map(x => x).sort((a, b) => b.length - a.length));
  assert.equal(r[0].event.id, 'e2');
});

test('suggestions are recently worn owned pieces, most worn first', () => {
  assert.deepEqual(tagSuggestions(data, '2026-12-02').map(g => g.catalogue_id), ['TE-01', 'TR-01']);
});

test('a day needs a photo or a piece, and can’t be in the future', () => {
  assert.match(wearWrites({ id: 'x', worn_on: '2026-12-02', uid }).error, /at least one piece/);
  assert.match(wearWrites({ id: 'x', worn_on: '2026-12-03', garmentIds: ['g1'], uid, today: '2026-12-02' }).error, /hasn’t happened/);
  const photoOnly = wearWrites({ id: 'x', worn_on: '2026-12-02', asset_id: 'a9', uid });
  assert.equal(photoOnly.insert.wear_events[0].tag_state, 'to_tag');
  const tagged = wearWrites({ id: 'y', worn_on: '2026-12-02', garmentIds: ['g1', 'g1', 'g2'], note: '  wedding  ', uid });
  assert.equal(tagged.insert.wear_events[0].tag_state, 'tagged');
  assert.equal(tagged.insert.wear_events[0].note, 'wedding');
  assert.equal(tagged.insert.wear_event_garments.length, 2);
});

test('retagging adds, removes and brings back links, and updates the state', () => {
  const e = { id: 'e3', revision: 1, tag_state: 'tagged' };
  const w = retagWrites(data, e, ['g3', 'g2'], uid);
  assert.deepEqual(w.insert.wear_event_garments.map(l => l.garment_id), ['g2']);
  assert.deepEqual(w.update.map(u => [u.id, u.fields]), [['l6', { deleted: false }], ['l5', { deleted: true }]]);
  const cleared = retagWrites(data, e, [], uid);
  assert.ok(cleared.update.some(u => u.table === 'wear_events' && u.fields.tag_state === 'to_tag'));
});
