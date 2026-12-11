import test from 'node:test'; import assert from 'node:assert/strict';
import { attemptsOf, approvedRefs, lockedWhy } from '../../js/core/attempts.js';

const data = {
  handoffs: [
    { id: 'h2', study_id: 's', handoff_code: 'HO-20261209-01', author: 'claude', created_at: '2026-12-09T10:00:00Z', canvas_ref: 'REF-0002' },
    { id: 'h1', study_id: 's', handoff_code: 'HO-20261208-01', author: 'chatgpt', created_at: '2026-12-08T10:00:00Z', canvas_ref: 'REF-0001' },
    { id: 'hx', study_id: 'other', handoff_code: 'HO-20261208-02', author: 'chatgpt', created_at: '2026-12-08T11:00:00Z' },
  ],
  study_variants: [{ id: 'va', study_id: 's', label: 'A' }],
  assets: [
    { id: 'b1', ref_id: 'REF-0001', type: 'body', approved_label: 'BODY-01 V3', approved_role: 'primary' },
    { id: 'r1', ref_id: 'REF-0010', type: 'render', handoff_code: 'HO-20261208-01' },
    { id: 'r2', ref_id: 'REF-0011', type: 'render', handoff_code: 'HO-20261209-01' },
    { id: 'r3', ref_id: 'REF-0012', type: 'render', handoff_code: 'HO-20261209-01', approved_label: 'TR-02 front V4', approved_role: 'fallback' },
    { id: 'r4', ref_id: 'REF-0013', type: 'render', handoff_code: 'HO-20261209-01', approved_label: 'TR-02 front V2', approved_role: 'primary' },
  ],
  asset_links: [{ asset_id: 'r1', variant_id: 'va', role: 'rejected' }, { asset_id: 'r2', variant_id: 'va' }, { asset_id: 'r3', study_id: 's' }],
};

test('attempts are the study’s replies, oldest first, with the body photo used and every render kept', () => {
  const at = attemptsOf('s', data);
  assert.deepEqual(at.map(x => [x.n, x.author, x.canvas.ref_id]), [[1, 'chatgpt', 'REF-0001'], [2, 'claude', 'REF-0002']]);
  assert.equal(at[1].canvas.missing, true, 'a body photo no longer here is still named');
  assert.equal(at[0].renders[0].rejected, true, 'a rejected render is kept, marked');
  assert.equal(at[1].renders.length, 3);
  assert.equal(at[1].renders[0].variant.label, 'A');
});

test('approved references list primary before fallback, and approved photos are locked', () => {
  assert.deepEqual(approvedRefs(data).map(a => a.approved_label), ['BODY-01 V3', 'TR-02 front V2', 'TR-02 front V4']);
  assert.match(lockedWhy(data.assets[0]), /BODY-01 V3 is an approved reference/);
  assert.equal(lockedWhy(data.assets[1]), '');
});
