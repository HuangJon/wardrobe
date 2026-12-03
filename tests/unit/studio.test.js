import test from 'node:test'; import assert from 'node:assert/strict';
import { overviewPieces, planOverviewSheets, attachments, overviewBrief, describeReading } from '../../js/core/overview.js';
import { extractJson, canonical, planHandoff, nextStudyCode, nextHandoffCode, nextLookId, replyFormat } from '../../js/core/handoff.js';
import { exampleData } from '../../js/data/example.js';

// The made-up example wardrobe, shaped like the app's data.
function data() {
  const ex = exampleData().insert;
  const empty = ['outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'studies', 'study_references', 'handoffs', 'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links'];
  const d = { ...Object.fromEntries(empty.map(t => [t, []])), ...ex };
  d.assets = d.assets.map(a => ({ ...a }));
  d.assets[0].ingestion_state = 'ready'; // REF-0001 shows CG-01 and SH-01
  return d;
}

test('the overview takes owned pieces by default; arriving and wishlist only when asked', () => {
  const d = data();
  const owned = overviewPieces(d);
  assert.ok(owned.every(p => ['owned', 'to_sell'].includes(p.g.status)));
  assert.equal(overviewPieces(d, { arriving: true }).length, owned.length + 3);
  assert.equal(overviewPieces(d, { wishlist: true }).length, owned.length + 1);
  assert.deepEqual(overviewPieces(d, { groups: ['bottoms'] }).map(p => p.g.catalogue_id), ['TR-01', 'TR-02', 'CG-01']);
  assert.equal(owned.find(p => p.g.catalogue_id === 'CG-01').photo.ref_id, 'REF-0001');
});

test('overview sheets group by kind, hold up to 20 photos, and leave out pieces without photos', () => {
  const pieces = Array.from({ length: 45 }, (_, i) => ({ g: { catalogue_id: `TE-${String(i + 1).padStart(2, '0')}` }, group: 'tops', photo: i < 43 ? { id: i } : null }))
    .concat([{ g: { catalogue_id: 'TR-01' }, group: 'bottoms', photo: { id: 'x' } }]);
  const sheets = planOverviewSheets(pieces);
  assert.deepEqual(sheets.map(s => [s.name, s.title, s.pieces.length]), [['SHEET-1', 'Tops (1 of 3)', 20], ['SHEET-2', 'Tops (2 of 3)', 20], ['SHEET-3', 'Tops (3 of 3)', 3], ['SHEET-4', 'Bottoms', 1]]);
  assert.equal(attachments(sheets, 3, false), 7);
  assert.equal(attachments(sheets, 3, true), 5);
  assert.equal(attachments(sheets, 0, true), 4);
});

test('115 pieces fit in about 6 sheets, within the 10-attachment limit with body photos', () => {
  const groups = [['tops', 44], ['outer', 20], ['bottoms', 19], ['shoes', 11], ['bags', 7], ['acc', 14]];
  const pieces = groups.flatMap(([group, n]) => Array.from({ length: n }, (_, i) => ({ g: { catalogue_id: `X-${group}-${i}` }, group, photo: { id: 1 } })));
  assert.equal(pieces.length, 115);
  const sheets = planOverviewSheets(pieces);
  assert.ok(sheets.length <= 7, `${sheets.length} sheets`);
  assert.ok(attachments(sheets, 3, false) <= 10);
});

test('the brief lists every piece with measurements in both units and how they were taken', () => {
  const d = data();
  const pieces = overviewPieces(d, { arriving: true });
  const sheets = planOverviewSheets(pieces);
  const text = overviewBrief({ code: 'ST-20261202-01', date: '2 Dec 2026', version: 'form-v1', question: 'Find combinations.', pieces, sheets, body: [], bodyOnSheet: false, scope: 'owned and arriving', data: d });
  for (const p of pieces) assert.ok(text.includes(`- ${p.g.catalogue_id} · `), p.g.catalogue_id);
  assert.match(text, /TR-01 .*\n  Waist 39\.5 cm \/ 15\.6″ \(measured by me, laid flat, one side\)/);
  assert.match(text, /CT-01[\s\S]*method not recorded/, 'a reading with no method says so');
  assert.match(text, /SHEET-1 Tops: SH-01\n- SHEET-2 Bottoms: CG-01/);
  assert.match(text, /No photo yet: .*TR-01/);
  assert.match(text, /Hem to 23\.5″ .*\(proposed; target 59\.7 cm \/ 23\.5″; not done yet/);
  assert.match(text, /"study_id": "ST-20261202-01"/);
  assert.ok(!/BG-02/.test(text), 'wishlist left out unless asked');
  assert.equal(describeReading('length', { value_mm: 610, evidence: 'listed', method: 'back_collar' }), 'Body length 61 cm / 24″ (listed, from the back collar)');
});

test('codes continue for the day', () => {
  assert.equal(nextStudyCode([{ study_code: 'ST-20261202-01' }, { study_code: 'ST-20261201-05' }], '2026-12-02'), 'ST-20261202-02');
  assert.equal(nextHandoffCode([], '2026-12-02'), 'HO-20261202-01');
  assert.equal(nextLookId([{ look_id: 'LOOK-009' }]), 'LOOK-010');
});

test('a pasted reply: JSON found inside words and fences; broken JSON explained', () => {
  assert.deepEqual(extractJson('Here you go:\n```json\n{"a": 1}\n```\nThanks').value, { a: 1 });
  assert.deepEqual(extractJson('{"a": {"b": 2}}').value, { a: { b: 2 } });
  assert.match(extractJson('no json here').error, /no JSON/);
  assert.match(extractJson('{"a": ').error, /typo/);
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
});

const reply = (extra = {}) => ({
  schema_version: 1, handoff_id: 'HO-20261202-01', author: 'chatgpt', study_id: 'ST-20261202-01',
  observations: [{ text: 'The black wide trousers anchor most looks.', evidence_type: 'hypothesis', garment_ids: ['TR-01', 'ZZ-99'] }, { text: 'Measured the hem myself.', evidence_type: 'physical_measurement' }],
  outfit_drafts: [{ client_id: 'draft-1', name: 'Quiet tonal', why: 'One dark anchor', items: [{ id: 'TE-01', role: 'base' }, { id: 'TR-01' }, { new: 'black leather loafer', role: 'footwear' }, { id: 'KN-77' }] }],
  limitations: ['Small photos'],
  ...extra,
});

test('a handoff imports as claims to review and concept looks; nothing about garments changes', () => {
  const d = data();
  d.studies.push({ id: 's1', study_code: 'ST-20261202-01' });
  const plan = planHandoff(reply(), d, { sha: 'a'.repeat(64), today: '2026-12-02' });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([plan.summary.observations, plan.summary.outfits, plan.summary.suggestions], [2, 1, 0]);
  const [o1, o2] = plan.writes.insert.observations;
  assert.deepEqual(o1.garment_refs, ['TR-01'], 'unknown IDs are dropped from links…');
  assert.ok(plan.warnings.some(w => /ZZ-99/.test(w)), '…and flagged');
  assert.equal(o2.evidence_type, 'assistant_unverified', 'an assistant can’t claim physical evidence');
  assert.ok(plan.writes.insert.observations.every(o => o.review_state === 'unreviewed'));
  const look = plan.writes.insert.outfits[0];
  assert.equal(look.look_id, 'LOOK-001'); assert.equal(look.status, 'concept');
  const items = plan.writes.insert.outfit_items;
  assert.equal(items[1].role, 'trousers', 'a missing role comes from the kind of piece');
  assert.equal(items[2].aspirational, 'NEW: black leather loafer');
  assert.equal(items[3].aspirational, 'CHECK: KN-77', 'an unknown ID is kept as a note, never a new garment');
  assert.ok(!('garments' in plan.writes.insert));
  assert.equal(plan.writes.insert.handoffs[0].study_id, 's1');
});

test('the same handoff never imports twice, by ID or by content', () => {
  const d = data();
  d.handoffs.push({ handoff_code: 'HO-20261202-01', content_sha256: 'x'.repeat(64) });
  assert.equal(planHandoff(reply(), d, { sha: 'a'.repeat(64), today: '2026-12-02' }).already, 'HO-20261202-01');
  assert.equal(planHandoff(reply({ handoff_id: 'HO-20261202-07' }), d, { sha: 'x'.repeat(64), today: '2026-12-02' }).already, 'HO-20261202-01');
});

test('wrong version or an empty handoff is refused with a reason; suggestions need a known piece', () => {
  const d = data();
  assert.match(planHandoff({ ...reply(), schema_version: 2 }, d, { sha: 'a'.repeat(64), today: '2026-12-02' }).errors[0], /version 2/);
  assert.match(planHandoff({ schema_version: 1 }, d, { sha: 'a'.repeat(64), today: '2026-12-02' }).errors[0], /nothing/);
  const p = planHandoff(reply({ handoff_id: undefined, proposals: [{ target: 'TE-01', operation: 'set_alteration_target', value: { length_mm: 610 } }, { target: 'XX-01', operation: 'x' }] }), d, { sha: 'a'.repeat(64), today: '2026-12-02' });
  assert.equal(p.summary.code, 'HO-20261202-01', 'an ID is given when missing');
  assert.equal(p.writes.insert.suggestions.length, 1);
  assert.equal(p.writes.insert.suggestions[0].state, 'open');
  assert.equal(p.writes.insert.suggestions[0].idempotency_key, 'HO-20261202-01-1');
});

test('the reply format names the study and lists the allowed values', () => {
  const t = replyFormat('ST-20261202-03', { focused: true });
  assert.match(t, /"study_id": "ST-20261202-03"/);
  assert.match(t, /high_point_shoulder/);
  assert.match(t, /proposals are suggestions only/);
});

test('an idea with exactly the studied look’s pieces stays with that look; a different one becomes a study idea', () => {
  const d = data();
  const [te, tr] = ['TE-01', 'TR-01'].map(id => d.garments.find(g => g.catalogue_id === id));
  d.outfits.push({ id: 'o1', look_id: 'LOOK-001', name: 'Mine', status: 'to_try' });
  d.outfit_items.push({ id: 'i1', outfit_id: 'o1', garment_id: te.id, role: 'base' }, { id: 'i2', outfit_id: 'o1', garment_id: tr.id, role: 'trousers' });
  d.studies.push({ id: 's1', study_code: 'ST-20261202-01', snapshot: { outfit_id: 'o1' } });
  const h = { schema_version: 1, handoff_id: 'HO-20261202-01', author: 'chatgpt', study_id: 'ST-20261202-01',
    outfit_drafts: [{ client_id: 'v-a', name: 'Same, tucked', items: [{ id: 'TR-01' }, { id: 'TE-01' }] }, { client_id: 'v-b', name: 'Swap the tee', items: [{ id: 'TR-01' }, { id: 'TE-02' }] }],
    variants: [{ client_id: 'v-a', label: 'A' }, { client_id: 'v-b', label: 'B' }] };
  const plan = planHandoff(h, d, { sha: 'b'.repeat(64), today: '2026-12-02' });
  assert.deepEqual(plan.writes.insert.outfits.map(o => o.name), ['Swap the tee'], 'only the different idea becomes a new look');
  assert.match(plan.summary.kept[0], /Same, tucked uses the same pieces as LOOK-001/);
  const [a, b] = plan.writes.insert.study_variants;
  assert.equal(a.outfit_id, 'o1', 'variant A points at the look that was studied');
  assert.equal(b.outfit_id, plan.writes.insert.outfits[0].id);
});
