import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceFor, ROLE_OF } from '../../js/core/evidence.js';

test('counts each kind of evidence and says what is missing', () => {
  const g = { id: 'g1' };
  const asset = (id, type, state = 'ready', extra = {}) => ({ id, type, ingestion_state: state, ...extra });
  const data = {
    assets: [asset('a1', 'fit'), asset('a2', 'product'), asset('a3', 'retailer'), asset('a4', 'model', 'placeholder', { source_url: 'https://x' }), asset('a5', 'render')],
    garment_assets: ['a1', 'a2', 'a3', 'a4', 'a5'].map((a, i) => ({ id: `l${i}`, garment_id: 'g1', asset_id: a })),
    measurements: [{ garment_id: 'g1', dimension: 'waist', evidence: 'listed', value_mm: 780 }],
  };
  const e = evidenceFor(g, data);
  assert.deepEqual([e.fit, e.product, e.model, e.total, e.links_waiting], [1, 2, 0, 4, 1]);
  assert.deepEqual(e.gaps, ['No photo of the exact item on a model']);
  assert.equal(e.ready, true);
  assert.equal(ROLE_OF('render'), null, 'a render is never evidence');
  assert.deepEqual(evidenceFor({ id: 'nope' }, data).gaps, ['No photo of it on you', 'Product photos: 0 of 2–3', 'No photo of the exact item on a model', 'No measurements']);
});
