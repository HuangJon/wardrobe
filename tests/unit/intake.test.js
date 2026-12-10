import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingFor, queueFor, groupCounts, measureRows, newSession, advance, progress, resumeSession, measurementsFrom, HOW } from '../../js/core/intake.js';
import { DIMENSIONS } from '../../js/core/measure.js';
import { toMm } from '../../js/core/units.js';

const g = (id, catalogue_id, extra = {}) => ({ id, catalogue_id, name: `Made-up ${catalogue_id}`, status: 'owned', deleted: false, ...extra });
function data() {
  return {
    garments: [
      g('a', 'TR-02'), g('b', 'TR-01', { brand: 'Linea', size_label: '2', colour: 'Grey', materials: '100% Wool', product_code: 'X1', bought_from: 'Made-up Shop', product_name: 'MADE-UP WIDE TROUSERS' }),
      g('c', 'TE-01'), g('d', 'FW-01'), g('e', 'TR-03', { status: 'wishlist' }), g('f', 'TR-04', { deleted: true }),
    ],
    measurements: [{ id: 'm1', garment_id: 'b', dimension: 'waist', value_mm: 420, method: 'flat', evidence: 'physical', deleted: false }],
    garment_assets: [{ id: 'l1', garment_id: 'c', asset_id: 'p1', deleted: false }],
    assets: [{ id: 'p1', type: 'fit', ingestion_state: 'ready', deleted: false }],
  };
}

test('each job knows what a piece is missing', () => {
  const d = data();
  assert.deepEqual(missingFor('measure', d.garments[1], d), ['rise', 'thigh', 'leg_opening', 'inseam'], 'the waist is already there');
  assert.deepEqual(missingFor('measure', d.garments[3], d), [], 'shoes have no required measurements');
  assert.deepEqual(missingFor('photo', d.garments[2], d), [], 'the tee has a photo on me');
  assert.deepEqual(missingFor('photo', d.garments[0], d), ['fit']);
  assert.deepEqual(missingFor('facts', d.garments[1], d), [], 'a product code is enough without a link');
  assert.deepEqual(missingFor('facts', d.garments[0], d), ['brand', 'size_label', 'colour', 'materials', 'bought_from', 'product_code']);
});

test('the list holds only pieces you own that still need the job, in ID order, by group', () => {
  const d = data();
  assert.deepEqual(queueFor(d, 'measure').map(x => x.g.catalogue_id), ['TE-01', 'TR-01', 'TR-02'], 'no wishlist, deleted or shoes');
  assert.deepEqual(queueFor(d, 'measure', 'bottoms').map(x => x.g.catalogue_id), ['TR-01', 'TR-02']);
  assert.deepEqual(groupCounts(d, 'measure'), [{ key: 'tops', label: 'Tops', count: 1 }, { key: 'bottoms', label: 'Bottoms', count: 2 }]);
});

test('needed measurements come first, each with where to measure', () => {
  const rows = measureRows(g('x', 'TR-09'));
  assert.deepEqual(rows.map(r => [r.dim, r.key]).slice(0, 6), [['waist', true], ['rise', true], ['thigh', true], ['leg_opening', true], ['inseam', true], ['knee', false]]);
  for (const dim of Object.keys(DIMENSIONS)) assert.ok(HOW[dim], `${dim} has a where-to-measure line`);
});

test('a run moves past saved and skipped pieces, and carries on after a reload', () => {
  let s = newSession('measure', 'bottoms', ['a', 'b', 'c'], '2026-12-03T00:00:00Z');
  assert.deepEqual(progress(s), { at: 1, total: 3, saved: 0, skipped: 0, left: 3, finished: false });
  s = advance(s, { status: 'saved', n: 2 });
  s = advance(s, { status: 'skipped', reason: 'later' });
  assert.deepEqual(progress(s), { at: 3, total: 3, saved: 1, skipped: 1, left: 1, finished: false });
  const d = data();
  const back = resumeSession(JSON.parse(JSON.stringify(s)), d);
  assert.equal(back.ids[back.i], 'c', 'resumes at the first piece not yet dealt with');
  d.garments.find(x => x.id === 'c').deleted = true;
  const gone = resumeSession(s, d);
  assert.ok(progress(gone).finished, 'a piece deleted since is dropped');
  assert.equal(resumeSession({ task: 'nope', ids: ['a'] }, d), null);
  s = advance(s, { status: 'saved' });
  assert.ok(progress(s).finished);
});

test('typed measurements become rows with method and unit; problems read plainly', () => {
  const methodOk = (dim, m) => m === 'flat' || m === 'crotch_seam';
  const { rows, problems } = measurementsFrom({
    waist: { value: '16.5', method: 'flat' }, rise: { value: '', method: 'crotch_seam' }, thigh: { value: 'abc', method: 'flat' }, inseam: { value: '30', method: '' },
  }, { unit: 'in', evidence: 'physical', measured_on: '2026-12-03', toMm, methodOk });
  assert.deepEqual(rows, [{ dimension: 'waist', value_mm: 419, original_value: 16.5, original_unit: 'in', method: 'flat', evidence: 'physical', source: null, measured_on: '2026-12-03', note: null }]);
  assert.deepEqual(problems, ['Thigh: enter a length.', 'Inseam: say how it was measured.']);
});

test('a job switched off for a piece stops it coming back, and stops counting as a gap', async () => {
  const { gapsFor } = await import('../../js/core/completeness.js');
  const d = data();
  const piece = d.garments[0];
  assert.ok(queueFor(d, 'measure').some(x => x.g === piece));
  piece.not_needed = ['measure'];
  assert.ok(!queueFor(d, 'measure').some(x => x.g === piece), 'left out of the measure list');
  assert.ok(queueFor(d, 'photo').some(x => x.g === piece), 'still in other lists');
  assert.ok(!gapsFor(piece, { measurements: d.measurements, links: d.garment_assets, assets: d.assets }).includes('measurements'));
});

test('the ChatGPT brief lists each piece and what it lacks, and the reply is split into the right imports', async () => {
  const { researchBrief, researchBlocks, RESEARCH_HEADERS } = await import('../../js/core/intake.js');
  const d = data();
  const brief = researchBrief([d.garments[0], d.garments[1]], d, { firstRef: 'REF-0015' });
  assert.match(brief, /one Markdown file named form-research\.md/, 'the answer comes back as a file to download');
  assert.match(brief, /- TR-02 · Made-up TR-02\n  Missing: brand, size on label, colour, made of, product code or link; listed waist, front rise/);
  assert.match(brief, /TR-01 · Made-up TR-01 · Brand: Linea · Size on label: 2/);
  assert.match(brief, /from REF-0015 upwards/);
  for (const h of Object.values(RESEARCH_HEADERS)) assert.ok(brief.includes(h));
  const reply = `Here you go.\n\n\`\`\`csv\n${RESEARCH_HEADERS.catalogue}\nTR-02,Made-up Co,46,Navy,,,\n\`\`\`\n\n\`\`\`csv\n${RESEARCH_HEADERS.measurements}\nTR-02,Waist,39,cm,laid flat,Listed,Size chart,,\nTR-02,Inseam,75,cm,crotch seam,Listed,Size chart,,\n\`\`\`\n\`\`\`\n${RESEARCH_HEADERS.references}\n\`\`\`\nSources: made-up page`;
  assert.deepEqual(researchBlocks(reply).map(b => [b.kind, b.rows]), [['catalogue', 1], ['measurements', 2]], 'an empty block is left out');
});

test('a branded piece without its official name is asked for it; an unbranded one is not', () => {
  const d = data();
  assert.ok(missingFor('facts', g('x', 'TE-09', { brand: 'Made-up Co', size_label: 'M', colour: 'Black', materials: 'Cotton', product_code: 'A1', bought_from: 'Shop' }), d).includes('product_name'));
  assert.ok(!missingFor('facts', g('y', 'TE-10', { size_label: 'M' }), d).includes('product_name'));
});

test('finer measurements are offered last, and knits can record front and back lengths separately', () => {
  const rows = measureRows(g('x', 'KN-09'));
  const dims = rows.map(r => r.dim);
  assert.ok(dims.includes('front_length') && dims.includes('length'));
  assert.ok(dims.indexOf('hem_width') < dims.indexOf('front_length'));
  const pants = measureRows(g('x', 'TR-09')).map(r => r.dim);
  for (const d of ['high_hip', 'seat', 'back_rise', 'outseam']) assert.ok(pants.includes(d), d);
});
