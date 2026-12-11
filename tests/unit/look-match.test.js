import test from 'node:test';
import assert from 'node:assert/strict';
import { isExtra, coreOf, matchLooks, looksWith, lookPhotos, tagsOn, tagPoint, swapCandidates, swapPlan } from '../../js/core/look-match.js';

const g = (id, category, extra = {}) => ({ id, catalogue_id: `${category}-0${id.slice(-1)}`, category, status: 'owned', deleted: false, ...extra });
const garments = [g('t1', 'TE'), g('t2', 'TE'), g('p1', 'TR'), g('p2', 'TR'), g('s1', 'FW'), g('s2', 'FW'), g('r1', 'JW'), g('h1', 'HW'), g('b1', 'BG'), g('w1', 'BT'), g('k1', 'KN')];
const look = (id, look_id, ids, extra = {}) => ({ outfit: { id, look_id, name: look_id, status: 'real', deleted: false, ...extra }, items: ids.map((gid, i) => ({ id: `${id}-${i}`, outfit_id: id, garment_id: gid, role: 'base', layer_order: i, deleted: false })) });
const looks = [
  look('o1', 'LOOK-001', ['t1', 'p1', 's1', 'r1']),
  look('o2', 'LOOK-002', ['t1', 'p1', 's2']),
  look('o3', 'LOOK-003', ['t2', 'p2', 's2', 'w1']),
  look('o4', 'LOOK-004', ['t1', 'p1', 's1'], { handoff_id: 'h', status: 'concept' }),
  look('o5', 'LOOK-005', ['t1', 'p1', 's1'], { deleted: true }),
];
const data = { garments, outfits: looks.map(l => l.outfit), outfit_items: looks.flatMap(l => l.items), assets: [], wear_events: [], asset_links: [], study_variants: [], garment_assets: [] };

test('jewellery, hats, bags and belts are extras; clothes and shoes make the look', () => {
  assert.deepEqual(garments.filter(isExtra).map(x => x.id), ['r1', 'h1', 'b1', 'w1']);
  assert.deepEqual(coreOf(['s1', 'r1', 't1', 'p1', 'h1', 't1'], data), ['p1', 's1', 't1']);
});

test('the same clothes and shoes are the same look, whatever the extras', () => {
  const m = matchLooks(data, ['t1', 'p1', 's1', 'h1', 'b1']);
  assert.deepEqual(m.same.map(o => o.look_id), ['LOOK-001'], 'a study idea or a deleted look never matches');
  assert.deepEqual(m.close.map(c => [c.o.look_id, c.added, c.removed]), [['LOOK-002', ['s1'], ['s2']]], 'different shoes: a variation of LOOK-002');
  assert.deepEqual(matchLooks(data, ['t1', 'p1', 's1'], { exclude: 'o1' }).same, [], 'the look being edited is left out');
});

test('one piece added or left out is close; two different is a different look', () => {
  assert.deepEqual(matchLooks(data, ['t1', 'p1', 's1', 'k1']).close.map(c => [c.o.look_id, c.added, c.removed]), [['LOOK-001', ['k1'], []]], 'one piece added');
  assert.deepEqual(matchLooks(data, ['t2', 'p1', 's1']).same, []);
  assert.ok(!matchLooks(data, ['t2', 'p2', 's1', 'k1']).close.some(c => c.o.look_id === 'LOOK-001'), 'three pieces different is not close');
  assert.deepEqual(matchLooks(data, ['r1', 'h1']), { same: [], close: [] }, 'extras alone match nothing');
});

test('looks with all of these pieces, extras included', () => {
  assert.deepEqual([...looksWith(data, ['t1', 'p1'])].sort(), ['o1', 'o2', 'o4']);
  assert.deepEqual([...looksWith(data, ['w1'])], ['o3']);
  assert.equal(looksWith(data, []), null, 'no pieces chosen: no filter');
});

test('a look’s photos: cover first, then days worn newest first, then its own photos and renders', () => {
  const a = (id, type = 'outfit') => ({ id, type, ingestion_state: 'ready', deleted: false });
  const d = { ...data,
    outfits: [{ ...data.outfits[0], cover_asset_id: 'a3' }],
    assets: [a('a1'), a('a2'), a('a3'), a('a4', 'render'), a('a5'), { ...a('a6'), deleted: true }],
    wear_events: [{ id: 'e1', outfit_id: 'o1', asset_id: 'a1', worn_on: '2026-11-01', deleted: false }, { id: 'e2', outfit_id: 'o1', asset_id: 'a2', worn_on: '2026-12-01', deleted: false }, { id: 'e3', outfit_id: 'o1', asset_id: 'a3', worn_on: '2026-10-01', deleted: false }],
    asset_links: [{ id: 'l1', asset_id: 'a4', outfit_id: 'o1', deleted: false }, { id: 'l2', asset_id: 'a5', outfit_id: 'o1', deleted: false }, { id: 'l3', asset_id: 'a6', outfit_id: 'o1', deleted: false }],
  };
  assert.deepEqual(lookPhotos(d.outfits[0], d).map(p => [p.a.id, p.kind, p.worn_on || '']), [['a3', 'cover', '2026-10-01'], ['a2', 'worn', '2026-12-01'], ['a1', 'worn', '2026-11-01'], ['a5', 'look', ''], ['a4', 'render', '']]);
});

test('tags: where pieces sit on a photo, kept inside it', () => {
  const d = { garment_assets: [{ id: 'l1', asset_id: 'a1', garment_id: 't1', tag_x: 500, tag_y: 300, deleted: false }, { id: 'l2', asset_id: 'a1', garment_id: 'p1', deleted: false }, { id: 'l3', asset_id: 'a1', garment_id: 's1', tag_x: 1, tag_y: 2, deleted: true }] };
  assert.deepEqual(tagsOn('a1', d).map(t => [t.garment_id, t.x, t.y]), [['t1', 500, 300]], 'untagged and removed links have no dot');
  assert.deepEqual(tagPoint(0.5, 1.2), [500, 1000]);
  assert.deepEqual(tagPoint(-0.1, 0.3333), [0, 333]);
});

test('swapping offers the same kind first, then the rest of its group, never what is already in the look', () => {
  const more = { ...data, garments: [...garments, g('j1', 'DN'), g('p3', 'TR', { status: 'wishlist' }), g('p4', 'TR', { status: 'sold' })], wear_event_garments: [{ garment_id: 'j1', deleted: false }] };
  const p1 = garments.find(x => x.id === 'p1');
  assert.deepEqual(swapCandidates(more, p1, { inLook: ['t1', 'p1', 's1'] }).map(x => x.id), ['p2', 'j1'], 'other trousers first, then jeans; sold and wishlist left out');
  assert.deepEqual(swapCandidates(more, p1, { inLook: ['t1', 'p1', 's1'], wishlist: true }).map(x => x.id), ['p2', 'p3', 'j1'], 'wishlist only when asked, after owned');
  assert.ok(!swapCandidates(more, p1, { inLook: ['p2'] }).some(x => x.id === 'p2'), 'a piece already in the look is not offered');
});

test('a swap changes only the unlocked pieces and keeps the rest exactly, styling included', () => {
  const pieces = [
    { item: { id: 'i1', role: 'base', styling: 'tucked' }, g: garments.find(x => x.id === 't1') },
    { item: { id: 'i2', role: 'bottom', styling: 'cuffed' }, g: garments.find(x => x.id === 'p1') },
    { item: { id: 'i3', role: 'shoes', aspirational: 'NEW: loafers' }, g: null },
  ];
  const plan = swapPlan(pieces, { i2: 'p2' }, data);
  assert.deepEqual(plan.pieces.map(p => p.garment?.id || p.aspirational), ['t1', 'p2', 'NEW: loafers']);
  assert.equal(plan.pieces[0].styling, 'tucked', 'a kept piece keeps its styling');
  assert.equal(plan.pieces[1].styling, '', 'a swapped piece starts plain');
  assert.deepEqual(plan.changes.map(c => [c.from.id, c.to.id]), [['p1', 'p2']]);
  assert.deepEqual(swapPlan(pieces, {}, data).changes, [], 'nothing swapped, nothing changes');
});

test('a look’s photos follow your order when you have arranged them', () => {
  const assets = ['p1', 'p2', 'p3'].map(id => ({ id, ingestion_state: 'ready', type: 'outfit' }));
  const o = { id: 'o', cover_asset_id: 'p1', photo_order: ['p3', 'p1'] };
  const d2 = { assets, asset_links: assets.map(a => ({ asset_id: a.id, outfit_id: 'o' })), wear_events: [], study_variants: [] };
  assert.deepEqual(lookPhotos(o, d2).map(x => x.a.id), ['p3', 'p1', 'p2']);
  assert.deepEqual(lookPhotos({ ...o, photo_order: [] }, d2).map(x => x.a.id), ['p1', 'p2', 'p3'], 'cover first otherwise');
});
