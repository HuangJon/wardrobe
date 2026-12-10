/** Adding or changing one measurement. The way it was measured is required, and remembered per dimension. */
import { A, actions, inputs, changes } from './state.js';
import { esc, openSheet, openChild, registerSheet, protect, sheetHead, finishSheet, toast, failed, send, today } from './dom.js';
import { DIMENSIONS, METHODS, EVIDENCE, CONFIGS, methodsFor, dimsFor, keyDimsFor, readings, measurementProblems } from '../core/measure.js';
import { toMm } from '../core/units.js';
import { unit, lastMethod, rememberMethod } from './prefs.js';
import { LIMITS } from '../config/app.js';

const garmentOf = id => A.repo.data.garments.find(g => g.id === id);
const startMethod = dim => (methodsFor(dim).includes(lastMethod(dim)) ? lastMethod(dim) : '');

export function openMeasureForm({ id = null, garmentId = null, dimension = null, evidence = null }) {
  const m = id ? A.repo.data.measurements.find(x => x.id === id) : null;
  const g = garmentOf(m?.garment_id || garmentId);
  if (!g) return;
  let form;
  if (m) {
    const u = m.original_unit || unit();
    form = { dimension: m.dimension, value: m.original_value != null && m.original_unit === u ? String(m.original_value) : String(Number((m.value_mm / (u === 'in' ? 25.4 : 10)).toFixed(1))), unit: u, method: m.method || '', evidence: m.evidence, source: m.source || '', measured_on: m.measured_on || '', note: m.note || '', config: m.config || '' };
  } else {
    const r = readings(A.repo.data.measurements, g.id);
    const dim = dimension || keyDimsFor(g.catalogue_id).find(d => !r[d]) || dimsFor(g.catalogue_id)[0] || 'length';
    form = { dimension: dim, value: '', unit: unit(), method: startMethod(dim), evidence: evidence || 'physical', source: '', measured_on: today(), note: '', config: '' };
  }
  form.startRevision = m?.revision ?? null;
  protect(form, { keys: Object.keys(form) });
  openChild({ kind: 'measure', id: m?.id || null, garmentId: g.id }, draw, form);
}

function problems() {
  const f = A.form;
  return measurementProblems({ dimension: f.dimension, value_mm: toMm(f.value, f.unit), method: f.method || null, evidence: f.evidence });
}
const SHORT = { relaxed: 'relaxed', cinched: 'cinched', before_alteration: 'pre-alteration', planned: 'planned' };
function label() {
  const f = A.form, d = (DIMENSIONS[f.dimension] || 'measurement').toLowerCase();
  const who = `${f.evidence === 'physical' ? 'my' : 'listed'}${f.config ? ` ${SHORT[f.config]}` : ''}`;
  const v = toMm(f.value, f.unit) ? ` ${f.value}${f.unit === 'in' ? '″' : ' cm'}` : '';
  return `${A.sheet.id ? 'Save' : 'Add'} ${who} ${d}${v}`;
}
function updateFoot() {
  const btn = document.getElementById('mfSave'), why = document.getElementById('mfWhy');
  if (!btn) return;
  const p = problems();
  const body = btn.closest('.sheet')?.querySelector('.sheet-body');
  if (body) body.inert = Boolean(A.form.saving);
  btn.textContent = A.form.saving ? 'Saving…' : label();
  btn.disabled = Boolean(A.form.saving) || p.length > 0;
  why.textContent = p.join(' ') || A.form.saveError || '';
}

function draw() {
  const f = A.form, g = garmentOf(A.sheet.garmentId);
  const dims = [...new Set([...dimsFor(g.catalogue_id), f.dimension, ...Object.keys(DIMENSIONS)])];
  const methods = methodsFor(f.dimension);
  const seg = (action, current, options) => `<div class="seg" role="group">${Object.entries(options).map(([k, v]) => `<button type="button" data-action="${action}" data-v="${k}" aria-pressed="${current === k}">${esc(v)}</button>`).join('')}</div>`;
  const p = problems();
  openSheet(`<div class="sheet">${sheetHead(`${g.catalogue_id} measurement`)}
    <div class="sheet-body" ${f.saving ? 'inert' : ''}>
      <label class="f"><span>What was measured</span><select id="mfDim" data-change="mf-dim">${dims.map(d => `<option value="${d}" ${d === f.dimension ? 'selected' : ''}>${esc(DIMENSIONS[d])}</option>`).join('')}</select></label>
      <div class="stack tight"><span class="flabel">Where the number came from</span>${seg('mf-evidence', f.evidence, EVIDENCE)}</div>
      <div class="grid-len"><label class="f"><span>Length</span><input id="mfValue" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${esc(f.value)}" data-input="mf" data-field="value" placeholder="${f.unit === 'in' ? '23.5' : '59.7'}"></label>
        <div class="stack tight"><span class="flabel">Unit</span>${seg('mf-unit', f.unit, { in: 'in', cm: 'cm' })}</div></div>
      <label class="f"><span>How it was measured</span><select id="mfMethod" data-change="mf-method"><option value="">Choose how</option>${methods.map(k => `<option value="${k}" ${k === f.method ? 'selected' : ''}>${esc(METHODS[k])}</option>`).join('')}</select>
        <span class="tiny muted">Lengths taken different ways are never compared with each other.</span></label>
      <label class="f"><span>Worn how</span><select id="mfConfig" data-change="mf-config"><option value="">As it is now</option>${Object.entries(CONFIGS).map(([k, v]) => `<option value="${k}" ${f.config === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <span class="tiny muted">${f.config ? 'Kept next to the main reading, never in its place.' : 'The piece as you wear it today. Pick another if, say, the waist was cinched or this is before an alteration.'}</span></label>
      <div class="grid2"><label class="f"><span>From <span class="optional">(optional)</span></span><input id="mfSource" maxlength="${LIMITS.source}" value="${esc(f.source)}" data-input="mf" data-field="source" placeholder="${f.evidence === 'listed' ? 'Product page' : 'Tape, laid flat'}"></label>
        <label class="f"><span>Date</span><input id="mfDate" type="date" value="${esc(f.measured_on)}" data-input="mf" data-field="measured_on"></label></div>
      <label class="f"><span>Note <span class="optional">(optional)</span></span><input id="mfNote" maxlength="${LIMITS.source}" value="${esc(f.note)}" data-input="mf" data-field="note"></label>
      ${A.sheet.id ? '<button type="button" class="btn danger" data-action="mf-delete">Delete this measurement</button>' : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny" id="mfWhy" aria-live="polite">${esc(p.join(' ') || f.saveError || '')}</p><button type="button" class="btn primary" id="mfSave" data-action="mf-save" ${f.saving || p.length ? 'disabled' : ''}>${esc(f.saving ? 'Saving…' : label())}</button></div>
  </div>`);
}

registerSheet('measure', draw);
inputs.mf = el => { A.form[el.dataset.field] = el.value; updateFoot(); };
changes['mf-dim'] = el => { A.form.dimension = el.value; A.form.method = startMethod(el.value); draw(); };
changes['mf-method'] = el => { A.form.method = el.value; updateFoot(); };
changes['mf-config'] = el => { A.form.config = el.value; draw(); };
actions['mf-evidence'] = el => { A.form.evidence = el.dataset.v; draw(); };
actions['mf-unit'] = el => { A.form.unit = el.dataset.v; draw(); };
actions['mf-save'] = async () => {
  if (A.form.saving || problems().length) return;
  const f = A.form, s = A.sheet;
  const fields = {
    dimension: f.dimension, value_mm: toMm(f.value, f.unit), original_value: Number(String(f.value).replace(',', '.')), original_unit: f.unit,
    method: f.method, evidence: f.evidence, source: f.source.trim() || null, measured_on: f.measured_on || null, note: f.note.trim() || null, config: f.config || null,
  };
  f.saving = true;
  f.saveError = '';
  updateFoot();
  try {
    if (s.id) await A.repo.apply({ update: [{ table: 'measurements', id: s.id, revision: f.startRevision, fields }] });
    else await A.repo.addMeasurement({ garment_id: s.garmentId, ...fields });
    rememberMethod(f.dimension, f.method);
    if (A.form === f) { f.saving = false; finishSheet(); }
    toast(s.id ? 'Measurement saved' : 'Measurement added');
  } catch (e) {
    f.saveError = e?.code === 'conflict' ? 'This measurement changed elsewhere. Your draft is still here; copy your edits before reopening the latest version.' : 'That didn’t save. Your draft is still here; check your connection and retry.';
    failed(f.saveError);
  } finally {
    f.saving = false;
    if (A.form === f) updateFoot();
  }
};
actions['mf-delete'] = () => {
  if (A.form.saving) return;
  const id = A.sheet.id;
  send(A.repo.removeMeasurement(id));
  finishSheet();
  toast('Measurement deleted', () => send(A.repo.restoreMeasurement(id)));
};
