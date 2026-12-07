/**
 * Importing the catalogue or reference index from CSV: pick the file, read the dry run, then
 * agree. Nothing is saved before that, and running the same file again adds nothing twice.
 */
import { A, actions, changes } from './state.js';
import { esc, openSheet, openChild, sheetHead, finishSheet, registerSheet, toast, send, downloadFile, today } from './dom.js';
import { planCatalogueImport, planReferenceImport } from '../core/catalogue-import.js';
import { EXAMPLE_CSV } from '../data/example.js';
import { planMeasurementImport, MEASUREMENT_TEMPLATE } from '../core/measurement-import.js';

const KINDS = {
  catalogue: { title: 'Import catalogue', what: 'your wardrobe catalogue', plan: (text, data, f) => planCatalogueImport(text, data, { fillOnly: Boolean(f.fillOnly) }) },
  references: { title: 'Import photo links', what: 'your photo links (your reference index: Reference ID, Garment IDs, Type, Path or URL, View)', plan: (text, data) => planReferenceImport(text, data) },
  measurements: { title: 'Import measurements', what: 'your measurements, one reading per row (ID, Measurement, Value, Unit, Method, Listed or mine, plus optional From, Date, Note, Worn how)', plan: (text, data) => planMeasurementImport(text, data) },
};
const FIELD_LABEL = { catalogue_id: 'ID', name: 'Name', brand: 'Brand', size_label: 'Size', colour: 'Colour', status: 'Status', qty: 'Quantity', price: 'Price', year: 'Year', raw_measurements_text: 'Measurement notes', alteration_target: 'Alteration target', alteration_status: 'Alteration status', product_url: 'Product link', notes: 'Notes', season: 'Season', measurement_source: 'Measurement source', verification: 'Verification', category: 'Category (the ID decides)', dimension: 'Measurement', value: 'Value', unit: 'Unit', method: 'Method', evidence: 'Listed or mine', measured_on: 'Date', note: 'Note', ref_id: 'Reference ID', garment_ids: 'Garment IDs', type: 'Type', source_url: 'Path or link', view: 'View', source: 'Source', captured_on: 'Date', materials: 'Made of', product_code: 'Product code', bought_from: 'Bought from', tags: 'Vibes', config: 'Worn how' };

/** With text (a pasted reply), the file step is skipped; fillOnly fills empty facts and never adds or overwrites. */
export function openImport(kind, { text = null, from = null, fillOnly = false, afterApply = null } = {}) {
  openChild({ kind: 'import' }, draw, { kind, file: from, text, plan: null, from, fillOnly, afterApply });
  if (text != null) { planNow(); draw(); }
}

function planNow() {
  const f = A.form;
  if (f.text == null) return;
  f.plan = KINDS[f.kind].plan(f.text, A.repo.data, f);
}

const list = (items, render) => `<ul class="plain">${items.map(render).join('')}</ul>`;
function results(plan) {
  if (plan.missing.length) return `<div class="notice">This file has no ${plan.missing.map(m => `“${FIELD_LABEL[m]}”`).join(' or ')} column, so nothing can be imported. Its columns are: ${esc(plan.headers.join(', '))}.</div>`;
  const by = k => plan.items.filter(i => i.kind === k);
  const warned = plan.items.filter(i => i.warnings?.length);
  const section = (k, title, open, body) => (by(k).length ? `<details ${open ? 'open' : ''}><summary><b>${by(k).length}</b> ${title}</summary>${body}</details>` : '');
  return `<div class="counts" data-testid="dry-run">
      <div><b>${plan.counts.new}</b><span>new</span></div><div><b>${plan.counts.changed}</b><span>changed</span></div>
      <div><b>${plan.counts.same}</b><span>already here</span></div><div class="${plan.counts.skipped ? 'warn' : ''}"><b>${plan.counts.skipped}</b><span>skipped</span></div>
    </div>
    ${section('skipped', 'skipped, with the reason', true, list(by('skipped'), i => `<li><b>${esc(i.id)}</b> ${esc(i.problems.join('; '))}</li>`))}
    ${warned.length ? `<details open><summary><b>${warned.length}</b> to check before importing</summary>${list(warned, i => `<li><b>${esc(i.id)}</b> ${esc(i.warnings.join('; '))}</li>`)}</details>` : ''}
    ${section('new', 'new', false, list(by('new'), i => `<li><b>${esc(i.id)}</b> ${esc(i.name || '')}</li>`))}
    ${section('changed', 'changed', true, list(by('changed'), i => `<li><b>${esc(i.id)}</b> ${i.values ? Object.entries(i.values).map(([c, v]) => `${esc(FIELD_LABEL[c] || c.replace(/_/g, ' '))}: <b>${esc([].concat(v ?? '(empty)').join(', '))}</b>`).join(' · ') : esc((i.changes || []).map(c => FIELD_LABEL[c] || c.replace(/_/g, ' ')).join(', '))}</li>`))}
    <details><summary>How the columns were read</summary>${list(Object.entries(plan.mapped), ([f, h]) => `<li>${esc(h)} → ${esc(FIELD_LABEL[f] || f)}</li>`)}
      ${plan.unmapped.length ? `<p class="small">Not used: ${esc(plan.unmapped.join(', '))}</p>` : ''}</details>`;
}

function label(plan) {
  if (!plan || plan.missing.length) return 'Choose a file first';
  if (A.form.fillOnly) {
    const facts = plan.items.reduce((n, i) => n + Object.keys(i.values || {}).length, 0);
    return facts ? `Fill in ${facts} fact${facts === 1 ? '' : 's'} on ${plan.counts.changed} piece${plan.counts.changed === 1 ? '' : 's'}` : 'Nothing to fill in';
  }
  const n = plan.counts.new, c = plan.counts.changed;
  if (!n && !c) return 'Nothing new to import';
  return [n ? `Add ${n} new` : '', c ? `update ${c}` : ''].filter(Boolean).join(' and ').replace(/^u/, 'U');
}

function draw() {
  const f = A.form, k = KINDS[f.kind], plan = f.plan;
  const title = f.from ? { catalogue: 'Check suggested facts', measurements: 'Check suggested measurements', references: 'Check suggested photo links' }[f.kind] : k.title;
  const can = plan && !plan.missing.length && (plan.counts.new || plan.counts.changed);
  openSheet(`<div class="sheet">${sheetHead(title)}
    <div class="sheet-body">
      ${f.from ? `<p class="small">${f.fillOnly ? 'Suggestions only fill in what’s empty. Anything you already have is kept, and differences are listed to check.' : 'Nothing is saved until you agree below.'}</p>` : `<p class="small">Choose the CSV of ${k.what}. From Google Sheets: File → Download → CSV. You’ll see what would change before anything is saved.</p>
      <label class="f"><span>CSV file</span><input id="importFile" type="file" accept=".csv,text/csv" data-change="import-file"></label>
      ${A.preview ? '<button type="button" class="link" data-action="import-example">Or try a made-up example file</button>' : ''}`}
      ${f.file ? `<p class="small muted">${esc(f.file)}</p>` : ''}
      ${plan ? results(plan) : ''}
      ${f.kind === 'measurements' && !f.from ? '<button type="button" class="link" data-action="import-template">Download a blank template</button>' : ''}
      ${plan && f.kind === 'catalogue' && !f.from && !plan.missing.length ? '<p class="tiny muted">IDs are kept exactly. Measurement notes stay as written until you add them as measurements. Planned changes come in as planned, never as done.</p>' : ''}
    </div>
    <div class="sheet-foot">${plan ? '<button type="button" class="btn" data-action="import-report">Save this report</button>' : ''}<button type="button" class="btn primary" data-action="import-apply" ${can ? '' : 'disabled'}>${esc(label(plan))}</button></div>
  </div>`);
}
registerSheet('import', () => { planNow(); draw(); });

changes['import-file'] = async el => {
  const file = el.files?.[0];
  if (!file) return;
  A.form.file = file.name;
  A.form.text = await file.text();
  planNow(); draw();
};
actions['import-example'] = () => { A.form.file = 'example.csv (made up)'; A.form.text = A.form.kind === 'catalogue' ? EXAMPLE_CSV : A.form.kind === 'measurements' ? MEASUREMENT_TEMPLATE : 'Reference ID,Garment IDs,Type,View\nREF-0003,TE-01; TR-01,Personal fit photo,Front\nREF-0004,ZZ-01,Official product photo,'; planNow(); draw(); };
actions['import-template'] = () => downloadFile('measurements-template.csv', MEASUREMENT_TEMPLATE);
actions['import-apply'] = () => {
  const plan = A.form.plan;
  if (!plan) return;
  const after = A.form.afterApply, fromReply = Boolean(A.form.from);
  send(A.repo.apply(plan.writes));
  finishSheet();
  after?.();
  toast(fromReply ? 'Saved. Check the next part of the reply, if any.' : 'Imported. Running the same file again won’t add anything twice.');
};
actions['import-report'] = () => {
  const plan = A.form.plan;
  const rows = [['ID', 'Result', 'Details'], ...plan.items.map(i => [i.id, i.kind, [...(i.problems || []), ...(i.changes || []), ...(i.warnings || [])].join('; ')])];
  const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  downloadFile(`import-report-${today()}.csv`, csv);
};
