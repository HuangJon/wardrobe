import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRows, auditCsv, auditBrief, auditPieces, findingsFrom, AUDIT_HEADERS } from '../../js/core/audit.js';
import { researchBlocks } from '../../js/core/intake.js';
import { parseCsv } from '../../js/core/csv.js';

// Made-up pieces only.
const data = {
  garments: [
    { id: 'g2', catalogue_id: 'TR-02', category: 'TR', name: 'Wide trousers, "stripe"', status: 'owned', brand: 'Field & Co.', size_label: '46', price_cents: 27300, duties_cents: 1500, notes: 'Slightly long,\nwaist loose', deleted: false },
    { id: 'g1', catalogue_id: 'TE-01', category: 'TE', name: 'Boxy tee', status: 'wishlist', deleted: false },
    { id: 'g3', catalogue_id: 'TE-02', category: 'TE', name: 'Old tee', status: 'sold', deleted: false },
  ],
  measurements: [
    { id: 'm1', garment_id: 'g2', dimension: 'waist', value_mm: 780, method: 'around', evidence: 'listed', source: 'Shop chart', deleted: false },
    { id: 'm2', garment_id: 'g2', dimension: 'waist', value_mm: 700, method: 'around', evidence: 'physical', config: 'cinched', deleted: false },
  ],
  assets: [
    { id: 'a1', ref_id: 'REF-0003', type: 'model', ingestion_state: 'ready', model_height_mm: 1740, size_shown: '46', source_url: 'https://www.shop.example/p.jpg', deleted: false },
    { id: 'a2', ref_id: 'REF-0004', type: 'product', ingestion_state: 'placeholder', source_url: 'https://shop.example/q.jpg', deleted: false },
  ],
  garment_assets: [{ id: 'l1', garment_id: 'g2', asset_id: 'a1', view: 'front', deleted: false }, { id: 'l2', garment_id: 'g2', asset_id: 'a2', view: 'back', deleted: false }],
};

test('the audit table has every current piece and wishlist, with measurements, photos and gaps', () => {
  const rows = auditRows(data);
  assert.deepEqual(rows.map(r => r[0]), ['TE-01', 'TR-02'], 'sold pieces are left out; ID order');
  const tr = Object.fromEntries(AUDIT_HEADERS.map((h, i) => [h, rows[1][i]]));
  assert.equal(tr.Price, '273.00');
  assert.equal(tr['Shipping, duties, other'], 'Duties 15.00');
  assert.equal(tr['Total cost'], '288.00');
  assert.equal(tr.Measurements, 'Waist 78 cm (listed, all the way around, from Shop chart); Waist 70 cm (cinched)');
  assert.equal(tr['Photos stored'], 'REF-0003: On a model, front, model 174 cm size 46, shop.example');
  assert.equal(tr['Photo links waiting'], 'REF-0004: Shop product photo, back, shop.example <https://shop.example/q.jpg>');
  assert.match(tr.Missing, /No photo of it on you/);
  const back = parseCsv(auditCsv(data));
  assert.equal(back[2][1], 'Wide trousers, "stripe"', 'commas and quotes survive');
  assert.equal(back[2][AUDIT_HEADERS.indexOf('Notes')], 'Slightly long, waist loose');
});

test('the message asks for findings, fixes and better photos, and carries the table', () => {
  const b = auditBrief(data, { firstRef: 'REF-0005', today: '2026-12-03' });
  assert.match(b, /2 in all/);
  assert.match(b, /ID,Problem,Suggested fix,How sure/);
  assert.match(b, /from REF-0005 upwards/);
  assert.match(b, /Suggest better ones/);
  assert.match(b, /Name it by its REF ID/);
  assert.match(b, /one Markdown file named form-audit-2026-12-03\.md/, 'the answer comes back as a file to download');
  assert.ok(b.trim().endsWith('```'), 'the table is the last thing');
});

test('a reply’s findings are read, and kept apart from what can be imported', () => {
  const reply = 'Here:\n```csv\nID,Problem,Suggested fix,How sure\nTR-02,Waist looks like a flat measurement,"Check the chart, then fix",medium\n```\n```csv\nID,Brand,Product name,Size,Colour,Materials,Product code,Product link\nTE-01,,BOXY TEE,,,,,\n```';
  const blocks = researchBlocks(reply);
  assert.deepEqual(blocks.map(b => b.kind), ['findings', 'catalogue']);
  assert.deepEqual(findingsFrom(blocks[0].text, parseCsv), [{ id: 'TR-02', problem: 'Waist looks like a flat measurement', fix: 'Check the chart, then fix', sure: 'medium' }]);
});

test('an audit can cover one kind, one brand, or only pieces still missing something', () => {
  const ids = f => auditPieces(data, f).map(g => g.catalogue_id);
  assert.deepEqual(ids({ group: 'bottoms' }), ['TR-02']);
  assert.deepEqual(ids({ brand: 'FIELD & CO.' }), ['TR-02'], 'any capitals');
  assert.deepEqual(ids({ group: 'tops', brand: 'field & co.' }), []);
  assert.deepEqual(ids({ gapsOnly: true }), ['TE-01', 'TR-02']);
  const b = auditBrief(data, { firstRef: 'REF-0005', today: '2026-12-03', filter: { group: 'bottoms' }, scope: 'just my bottoms' });
  assert.match(b, /1 in all, just my bottoms\./);
  assert.match(b, /only part of my wardrobe/);
  assert.ok(!/\nTE-01,/.test(b), 'other kinds left out of the table');
});
