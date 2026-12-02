import test from 'node:test';
import assert from 'node:assert/strict';
import { planFocusedFiles, focusedBrief, referenceConfidence, fileSpecs, QUESTIONS } from '../../js/core/focused.js';

const asset = (n, type = 'product') => ({ id: `a${n}`, ref_id: `REF-${String(n).padStart(4, '0')}`, type });
const refs = n => Array.from({ length: n }, (_, i) => ({ asset: asset(i + 1, i === 0 ? 'fit' : 'product'), garmentIds: [`TE-0${(i % 3) + 1}`], view: i === 0 ? 'fit' : 'front' }));
const body = [asset(90, 'body'), asset(91, 'body')];

test('up to 10 go one by one, body photos first, every file numbered', () => {
  const p = planFocusedFiles(refs(3), body);
  assert.equal(p.mode, 'individual');
  assert.deepEqual(p.files.map(f => f.n), [1, 2, 3, 4, 5]);
  assert.ok(p.files[0].body && p.files[1].body);
  assert.match(p.files[0].name, /^01_BODY_REF-0090/);
  assert.match(p.files[2].name, /^03_REF-0001_TE-01_fit/);
});

test('over 10 switches to sheets of up to 6; body photos can share one sheet', () => {
  const p = planFocusedFiles(refs(11), body, { bodyOnSheet: true });
  assert.equal(p.mode, 'sheets');
  const sheets = p.files.filter(f => !f.body);
  assert.deepEqual(sheets.map(f => f.refs.length), [6, 5]);
  assert.equal(p.files[0].body, true);
  assert.equal(p.count, 3);
  assert.equal(planFocusedFiles(refs(4), [], { sendAs: 'both' }).count, 5);
});

test('the brief says what each numbered image is for', () => {
  const data = { garments: [{ id: 'g1', catalogue_id: 'TE-01', name: 'Made-up tee', status: 'owned' }, { id: 'g2', catalogue_id: 'TR-01', name: 'Made-up trousers', status: 'arriving' }], measurements: [], alterations: [] };
  const r = [{ asset: asset(1, 'fit'), garmentIds: ['TE-01'], view: 'fit' }];
  const plan = planFocusedFiles(r, [asset(90, 'body')]);
  const pieces = [{ g: data.garments[0], refs: r, item: { role: 'base', styling: 'tucked' } }, { g: data.garments[1], refs: [], item: null }];
  const args = { code: 'ST-20261202-01', date: 'Dec 2, 2026', version: 'v', type: 'B', question: QUESTIONS.ways.text, variable: '', pieces, aspirational: [], plan, confidence: 'low', data, want: QUESTIONS.ways.want };
  const b = focusedBrief(args);
  assert.match(b, /Image 1 \(01_BODY_REF-0090\.jpg\): this is me/);
  assert.match(b, /Image 2 \(02_REF-0001_TE-01_fit\.jpg\): REF-0001, TE-01 Made-up tee, On me\. Use it for how it really sits on me\./);
  assert.match(b, /No photo for TR-01/);
  assert.match(b, /2 or 3 variants\. Full length/);
  assert.match(b, /In this outfit: base, tucked/);
  assert.match(b, /arriving/);
  const c = focusedBrief({ ...args, audience: 'claude' });
  assert.match(c, /Don't make images/);
  assert.doesNotMatch(c, /Rules for renders/);
  assert.match(c, /"author": "claude"/);
  assert.doesNotMatch(c, /pending_assets/);
  const none = focusedBrief({ ...args, plan: planFocusedFiles([], []), pieces: [{ g: data.garments[0], refs: [], item: null }] });
  assert.match(none, /None attached/);
  assert.match(none, /no body photo of me/);
});

test('confidence and saved file specs', () => {
  assert.equal(referenceConfidence([], ['NEW: x']), 'exploratory');
  assert.equal(referenceConfidence([{ refs: [{ asset: asset(1, 'fit') }], measured: true }], []), 'high');
  assert.equal(referenceConfidence([{ refs: [{ asset: asset(1) }], measured: true }], []), 'moderate');
  assert.equal(referenceConfidence([{ refs: [], measured: false }], []), 'low');
  const specs = fileSpecs(planFocusedFiles(refs(11), body));
  assert.equal(specs[0].kind, 'photo');
  assert.ok(specs.some(s => s.kind === 'sheet' && s.cells.length === 6));
});
