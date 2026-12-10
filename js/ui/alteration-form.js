/**
 * Planning or updating a change to a piece (a hem, a sleeve). A target is never the same as done:
 * the status says where it is, and marking it done never changes the measurements.
 */
import { A, actions, inputs, changes } from './state.js';
import { esc, openSheet, openChild, sheetHead, finishSheet, toast, send, protect, saveFromSheet } from './dom.js';
import { DIMENSIONS, METHODS, methodsFor, dimsFor, readings, best } from '../core/measure.js';
import { toMm, fmtLength, parseMoney } from '../core/units.js';
import { ALTERATION_STATUSES, LIMITS } from '../config/app.js';
import { unit } from './prefs.js';

const garmentOf = id => A.repo.data.garments.find(g => g.id === id);

export function openAlterationForm({ id = null, garmentId = null }) {
  const a = id ? A.repo.data.alterations.find(x => x.id === id) : null;
  const g = garmentOf(a?.garment_id || garmentId);
  if (!g) return;
  const u = unit();
  const toText = mm => (mm ? String(Number((mm / (u === 'in' ? 25.4 : 10)).toFixed(1))) : '');
  const form = a
    ? { description: a.description, dimension: a.dimension || '', target: toText(a.target_mm), unit: u, method: a.method || '', status: a.status, cost: a.cost_cents != null ? String(a.cost_cents / 100) : '', done_by: a.done_by || '', done_on: a.done_on || '' }
    : { description: '', dimension: '', target: '', unit: u, method: '', status: 'proposed', cost: '', done_by: '', done_on: '' };
  openChild({ kind: 'alteration', id: a?.id || null, garmentId: g.id }, draw, protect(form));
}

function problems() {
  const f = A.form, out = [];
  if (!f.description.trim()) out.push('Say what to alter.');
  if (f.target && !toMm(f.target, f.unit)) out.push('The target isn’t a length.');
  if (f.target && !f.dimension) out.push('Say which measurement the target is for.');
  if (f.target && f.dimension && !f.method) out.push('Say how the target is measured.');
  if (f.cost && parseMoney(f.cost) == null) out.push('The cost isn’t an amount.');
  return out;
}
const label = () => (A.sheet.id ? 'Save this alteration' : A.form.description.trim() ? `Plan: ${A.form.description.trim()}`.slice(0, 48) : 'Plan the alteration');
function updateFoot() {
  const btn = document.getElementById('afSave'), why = document.getElementById('afWhy');
  if (!btn) return;
  const p = problems();
  btn.textContent = label(); btn.disabled = p.length > 0; why.textContent = p.join(' ');
}

function draw() {
  const f = A.form, g = garmentOf(A.sheet.garmentId);
  const current = f.dimension ? best(readings(A.repo.data.measurements, g.id)[f.dimension]) : null;
  const p = problems();
  openSheet(`<div class="sheet">${sheetHead(`${g.catalogue_id} alteration`)}
    <div class="sheet-body">
      <label class="f"><span>What to alter</span><input id="afDesc" maxlength="${LIMITS.description}" value="${esc(f.description)}" data-input="af" data-field="description" placeholder="Hem to 24″"></label>
      <div class="grid2">
        <label class="f"><span>Measurement <span class="optional">(optional)</span></span><select id="afDim" data-change="af-dim"><option value="">None</option>${dimsFor(g.catalogue_id).map(d => `<option value="${d}" ${d === f.dimension ? 'selected' : ''}>${esc(DIMENSIONS[d])}</option>`).join('')}</select></label>
        <label class="f"><span>Target (${f.unit === 'in' ? 'inches' : 'cm'})</span><input id="afTarget" inputmode="decimal" value="${esc(f.target)}" data-input="af" data-field="target" ${f.dimension ? '' : 'disabled'}></label>
      </div>
      ${f.dimension ? `<label class="f"><span>How the target is measured</span><select id="afMethod" data-change="af-method"><option value="">Choose how</option>${methodsFor(f.dimension).map(k => `<option value="${k}" ${k === f.method ? 'selected' : ''}>${esc(METHODS[k])}</option>`).join('')}</select>
        ${current ? `<span class="tiny muted">Now ${esc(fmtLength(current.value_mm, f.unit))} (${esc(current.evidence === 'physical' ? 'measured by you' : 'listed')}${current.method ? `, ${esc(METHODS[current.method].toLowerCase())}` : ''}).</span>` : ''}</label>` : ''}
      <div class="stack tight"><span class="flabel">Where it is</span><div class="seg" role="group">${Object.entries(ALTERATION_STATUSES).map(([k, v]) => `<button type="button" data-action="af-status" data-v="${k}" aria-pressed="${f.status === k}" aria-label="${esc(v)}">${esc(k === 'validated' ? 'Checked' : v)}</button>`).join('')}</div>
        <span class="tiny muted">${f.status === 'done' || f.status === 'validated' ? 'Marking it done doesn’t change any measurement. Add a new “measured by me” reading once it’s back.' : 'A planned target is never shown as done.'}</span></div>
      <div class="grid2"><label class="f"><span>Cost <span class="optional">(optional)</span></span><input id="afCost" inputmode="decimal" value="${esc(f.cost)}" data-input="af" data-field="cost" placeholder="$15"></label>
        <label class="f"><span>Done on <span class="optional">(optional)</span></span><input id="afDone" type="date" value="${esc(f.done_on)}" data-input="af" data-field="done_on"></label></div>
      <label class="f"><span>Done by <span class="optional">(optional)</span></span><input id="afBy" maxlength="${LIMITS.source}" value="${esc(f.done_by)}" data-input="af" data-field="done_by" placeholder="Tailor, or me"></label>
      ${A.sheet.id ? '<button type="button" class="btn danger" data-action="af-delete">Delete this alteration</button>' : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny" id="afWhy" aria-live="polite">${esc(p.join(' '))}</p><button type="button" class="btn primary" id="afSave" data-action="af-save" ${p.length ? 'disabled' : ''}>${esc(label())}</button></div>
  </div>`);
}

inputs.af = el => { A.form[el.dataset.field] = el.value; updateFoot(); };
changes['af-dim'] = el => { A.form.dimension = el.value; A.form.method = ''; if (!el.value) A.form.target = ''; draw(); };
changes['af-method'] = el => { A.form.method = el.value; updateFoot(); };
actions['af-status'] = el => { A.form.status = el.dataset.v; draw(); };
actions['af-save'] = async () => {
  if (problems().length) return;
  const f = A.form, s = A.sheet;
  const current = f.dimension ? best(readings(A.repo.data.measurements, s.garmentId)[f.dimension]) : null;
  const fields = {
    description: f.description.trim(), dimension: f.dimension || null, target_mm: f.target ? toMm(f.target, f.unit) : null,
    method: f.dimension ? f.method || null : null, status: f.status, cost_cents: f.cost ? parseMoney(f.cost) : null,
    done_by: f.done_by.trim() || null, done_on: f.done_on || null,
  };
  if (!s.id && current && current.method === fields.method) fields.original_mm = current.value_mm;
  const f0 = A.form;
  if (!(await saveFromSheet(() => (s.id ? A.repo.updateAlteration(s.id, fields) : A.repo.addAlteration({ garment_id: s.garmentId, ...fields }))))) return;
  if (A.form === f0) finishSheet();
  toast(s.id ? 'Alteration saved' : 'Alteration planned');
};
actions['af-delete'] = () => {
  const id = A.sheet.id;
  send(A.repo.removeAlteration(id));
  finishSheet();
  toast('Change deleted', () => send(A.repo.restoreAlteration(id)));
};
