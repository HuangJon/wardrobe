/**
 * Studying a look: what you want to know, what's missing before sending (with a way to fix each
 * thing right there), which photos go, and whether it's for ChatGPT (renders) or Claude (analysis).
 */
import { A, actions, inputs, changes } from './state.js';
import { esc, svg, ICON, SHAPE, openSheet, openChild, sheetHead, closeSheet, failed, today, registerSheet } from './dom.js';
import { uuid, groupOf } from '../core/ids.js';
import { mainPhoto, PHOTO_TYPES, VIEWS } from '../core/photos.js';
import { readings, keyDimsFor, DIMENSIONS } from '../core/measure.js';
import { planFocusedFiles, focusedBrief, referenceConfidence, fileSpecs, STUDY_TYPES, QUESTIONS, LIMIT } from '../core/focused.js';
import { lookPieces } from '../core/looks.js';
import { nextStudyCode } from '../core/handoff.js';
import { APP_VERSION } from '../config/app.js';
import { photoImg, showPhotos } from './images.js';
import { drawReady, makeFiles } from './studio.js';
import { pickPhotos } from './photos.js';
import { openMeasureForm } from './measure-form.js';
import { openLookForm } from './looks.js';

const d = () => A.repo.data;
const gById = id => d().garments.find(g => g.id === id);
const readyPhotos = gid => {
  const ids = new Set(d().garment_assets.filter(l => l.garment_id === gid && !l.deleted).map(l => l.asset_id));
  return d().assets.filter(a => ids.has(a.id) && a.ingestion_state === 'ready' && !a.deleted);
};
const viewOf = (gid, aid) => d().garment_assets.find(l => l.garment_id === gid && l.asset_id === aid && !l.deleted)?.view || null;
const bodyPhotos = () => d().assets.filter(a => a.type === 'body' && !a.deleted && a.ingestion_state === 'ready');
const remembered = () => { try { return localStorage.getItem('form:sendAs') || 'auto'; } catch { return 'auto'; } };

function defaultRefs(gid) {
  const all = readyPhotos(gid), main = mainPhoto(gid, d().garment_assets, d().assets);
  return new Set([main, ...all.filter(a => a.type === 'fit' && a !== main)].filter(Boolean).slice(0, 2).map(a => a.id));
}

/** Studies always start from a look, so what's studied is saved and can be worn, edited and studied again. */
export function openStudyOfLook(outfitId) {
  const o = d().outfits.find(x => x.id === outfitId);
  if (!o) return;
  const pieces = lookPieces(o, d());
  const aspirational = pieces.filter(p => p.state === 'new').map(p => p.item.aspirational);
  const form = {
    outfitId, q: aspirational.length ? 'missing' : 'ways', question: '', variable: '', aspirational,
    type: aspirational.length ? 'C' : 'B',
    pieces: pieces.filter(p => p.g).map(p => ({ gid: p.g.id, refs: defaultRefs(p.g.id), auto: true, item: p.item })),
    body: new Set((bodyPhotos().some(a => a.canvas) ? bodyPhotos().filter(a => a.canvas) : bodyPhotos()).map(a => a.id)), sendAs: remembered(), bodyOnSheet: false,
  };
  form.question = QUESTIONS[form.q].text;
  openChild({ kind: 'focused' }, draw, form);
}
registerSheet('focused', () => draw());
actions['study-from-outfit'] = el => openStudyOfLook(el.dataset.id);
actions['new-focused'] = () => openLookForm(null);

/** Pieces that got their first photo while this was open pick it up automatically. */
function refreshRefs() {
  for (const p of A.form.pieces) if (p.auto && !p.refs.size) p.refs = defaultRefs(p.gid);
}

function current() {
  const f = A.form;
  const refs = f.pieces.flatMap(p => [...p.refs].map(id => ({ asset: d().assets.find(a => a.id === id && !a.deleted), garmentIds: [gById(p.gid).catalogue_id], view: viewOf(p.gid, id) }))).filter(r => r.asset);
  const body = bodyPhotos().filter(a => f.body.has(a.id));
  return { refs, body, plan: planFocusedFiles(refs, body, { sendAs: f.sendAs, bodyOnSheet: f.bodyOnSheet }) };
}

/** What would make the study better, each with a way to fix it here. */
function readiness() {
  const f = A.form, out = [];
  const o = d().outfits.find(x => x.id === f.outfitId);
  const roles = new Set(lookPieces(o, d()).map(p => p.item.role));
  for (const p of f.pieces) {
    const g = gById(p.gid);
    if (!readyPhotos(p.gid).length) out.push({ ok: false, html: `${esc(g.catalogue_id)} has no photo`, fix: pickPhotos({ garmentId: g.id, multiple: false, label: 'Add photo', cls: 'btn small' }) });
    const r = readings(d().measurements, p.gid);
    const need = keyDimsFor(g.catalogue_id).filter(k => !r[k]);
    if (need.length) out.push({ ok: false, html: `${esc(g.catalogue_id)} needs ${esc(need.map(k => (DIMENSIONS[k] || k).toLowerCase()).join(', '))}`, fix: `<button type="button" class="btn small" data-action="fs-measure" data-id="${g.id}" data-dim="${need[0]}">Add</button>` });
  }
  if (!roles.has('footwear')) out.push({ ok: false, html: 'No shoes in the look', fix: '<button type="button" class="btn small" data-action="fs-edit-look">Add</button>' });
  if (!roles.has('trousers')) out.push({ ok: false, html: 'No bottoms in the look', fix: '<button type="button" class="btn small" data-action="fs-edit-look">Add</button>' });
  const bodies = bodyPhotos().length;
  out.push(bodies ? { ok: true, html: `${bodies} body photo${bodies === 1 ? '' : 's'}` } : { ok: false, html: 'No body photos: renders won’t look like you', fix: '<a class="btn small" href="#settings">Add in Settings</a>' });
  const arriving = f.pieces.filter(p => gById(p.gid).status === 'arriving').map(p => gById(p.gid).catalogue_id);
  if (arriving.length) out.push({ ok: true, html: `${esc(arriving.join(', '))} still arriving: labelled in the brief` });
  return out;
}

function problems() {
  const f = A.form, out = [];
  if (!f.pieces.length && !f.aspirational.length) out.push('The look has no pieces.');
  if (!f.question.trim()) out.push('Write the question.');
  if (f.type === 'A' && !f.variable.trim()) out.push('Say the one thing to change.');
  if (f.type === 'B' && f.aspirational.length) out.push('This look has pieces you don’t own: choose “What’s missing?” or your own question as creative.');
  return out;
}

function draw() {
  refreshRefs();
  const f = A.form, { plan } = current(), p = problems(), ready = readiness();
  const o = d().outfits.find(x => x.id === f.outfitId);
  const seg = (action, value, options) => `<div class="seg" role="group">${Object.entries(options).map(([k, v]) => `<button type="button" data-action="${action}" data-v="${k}" aria-pressed="${value === k}">${esc(v)}</button>`).join('')}</div>`;
  const todo = ready.filter(r => !r.ok).length;
  openSheet(`<div class="sheet">${sheetHead(`Study ${o ? o.look_id : 'a look'}`)}
    <div class="sheet-body">
      <div class="row between"><b>${esc(o?.name || '')}</b><button type="button" class="btn small" data-action="fs-edit-look">Edit pieces</button></div>
      <div class="look-strip">${f.pieces.map(x => { const g = gById(x.gid), m = mainPhoto(g.id, d().garment_assets, d().assets);
        return `<span class="strip-pic tone-${esc(groupOf(g.category))}" title="${esc(g.catalogue_id)}">${m ? photoImg(m.thumb_key, g.catalogue_id) : svg(SHAPE[groupOf(g.category)])}<span>${esc(g.catalogue_id)}</span></span>`; }).join('')}
        ${f.aspirational.map(a => `<span class="strip-pic tone-acc"><span>${esc(a.replace(/^NEW:\s*/, 'NEW '))}</span></span>`).join('')}</div>

      <div class="stack tight"><span class="flabel">1 · What do you want to know?</span>
        <div class="chips wrap" role="group">${Object.entries(QUESTIONS).map(([k, q]) => `<button type="button" class="chip" data-action="fs-q" data-v="${k}" aria-pressed="${f.q === k}">${esc(q.label)}</button>`).join('')}</div>
        <textarea id="fsQuestion" rows="3" maxlength="500" data-input="fs" data-field="question" aria-label="Question">${esc(f.question)}</textarea>
        ${f.q === 'own' ? `<div class="stack tight"><span class="tiny muted">Kind of study</span>${seg('fs-type', f.type, { A: 'Change one thing', B: 'Only mine', C: 'Creative' })}</div>` : ''}
        ${f.type === 'A' ? `<input id="fsVariable" maxlength="200" value="${esc(f.variable)}" data-input="fs" data-field="variable" placeholder="The one thing: tee length 23.5″ vs 24″" aria-label="The one thing to change">` : ''}
        <span class="tiny muted">${esc(STUDY_TYPES[f.type])}</span></div>

      <div class="stack tight" data-testid="fs-ready"><span class="flabel">2 · Ready to send${todo ? ` <span class="tiny nudge">· ${todo} to improve</span>` : ''}</span>
        ${ready.map(r => `<div class="ready-row ${r.ok ? 'ok' : 'todo'}"><span class="ready-icon" aria-hidden="true">${r.ok ? svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>') : svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.5"/>')}</span><span class="grow small">${r.html}</span>${r.fix || ''}</div>`).join('')}
        <span class="tiny muted">You can send without fixing these; the brief says what’s missing.</span></div>

      <details class="stack tight" ${plan.over || f.photosOpen ? 'open' : ''}><summary class="flabel" data-action="fs-photos">3 · Photos to send: ${plan.count} image${plan.count === 1 ? '' : 's'}</summary>
        ${f.pieces.map((x, i) => { const g = gById(x.gid), photos = readyPhotos(x.gid);
          return photos.length ? `<div class="stack tight"><span class="small"><b>${esc(g.catalogue_id)}</b> ${esc(g.name)}</span><div class="pick-photos">${photos.map(a => `<button type="button" class="pick" data-action="fs-ref" data-i="${i}" data-id="${a.id}" aria-pressed="${x.refs.has(a.id)}">${photoImg(a.thumb_key, a.ref_id)}<span class="tiny">${esc(a.ref_id)} · ${esc(VIEWS[viewOf(x.gid, a.id)] || PHOTO_TYPES[a.type] || '')}</span></button>`).join('')}</div></div>` : ''; }).join('')}
        ${bodyPhotos().length ? `<div class="stack tight"><span class="small"><b>Body photos</b></span><div class="pick-photos">${bodyPhotos().map(a => `<button type="button" class="pick" data-action="fs-body" data-id="${a.id}" aria-pressed="${f.body.has(a.id)}">${photoImg(a.thumb_key, a.ref_id)}<span class="tiny">${esc(a.ref_id)}</span></button>`).join('')}</div>
          <label class="check"><input type="checkbox" id="fs-bodyOnSheet" data-change="fs-bodysheet" ${f.bodyOnSheet ? 'checked' : ''}><span>Put body photos on one sheet</span></label></div>` : ''}
        <span class="tiny muted">Send as</span>${seg('fs-send', f.sendAs, { auto: 'Automatic', individual: 'One by one', sheets: 'Sheets', both: 'Both' })}
        <div class="panel pad stack tight summary-box" data-testid="fs-summary"><b>${plan.total} photo${plan.total === 1 ? '' : 's'} → ${plan.mode === 'individual' ? 'one by one' : plan.mode === 'sheets' ? 'sheets of up to 6' : 'one by one and on sheets'} = ${plan.count} attachment${plan.count === 1 ? '' : 's'}</b>
          ${f.sendAs === 'auto' ? `<span class="tiny muted">One by one up to ${LIMIT} photos, sheets above that.</span>` : ''}
          ${plan.over ? `<span class="tiny nudge">That’s over ${LIMIT}, the most ChatGPT is reported to use at once. Untick some detail shots, or choose Sheets.</span>` : ''}</div>
      </details>
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(p.join(' '))}</p>
      <div class="row gap8"><button type="button" class="btn grow" data-action="fs-create" data-to="claude" ${p.length ? 'disabled' : ''}>To Claude</button>
      <button type="button" class="btn primary grow" data-action="fs-create" data-to="chatgpt" ${p.length ? 'disabled' : ''}>To ChatGPT</button></div></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}

inputs.fs = el => {
  A.form[el.dataset.field] = el.value;
  if (el.dataset.field === 'question' && A.form.q !== 'own' && el.value !== QUESTIONS[A.form.q].text) A.form.edited = true;
  const p = problems();
  document.querySelectorAll('[data-action=fs-create]').forEach(b => { b.disabled = p.length > 0; });
  const why = document.querySelector('.sheet-foot .why'); if (why) why.textContent = p.join(' ');
};
actions['fs-q'] = el => {
  const f = A.form, q = QUESTIONS[el.dataset.v];
  f.q = el.dataset.v;
  if (q.type) f.type = q.type; else if (f.type === 'B' && f.aspirational.length) f.type = 'C';
  if (q.text || !f.edited) f.question = q.text;
  f.edited = false;
  draw();
};
actions['fs-photos'] = el => { A.form.photosOpen = !el.parentElement.open; el.parentElement.open = A.form.photosOpen; };
actions['fs-type'] = el => { A.form.type = el.dataset.v; draw(); };
actions['fs-send'] = el => { A.form.sendAs = el.dataset.v; try { localStorage.setItem('form:sendAs', el.dataset.v); } catch { /* not remembered */ } draw(); };
actions['fs-ref'] = el => { const p = A.form.pieces[Number(el.dataset.i)]; p.auto = false; if (p.refs.has(el.dataset.id)) p.refs.delete(el.dataset.id); else p.refs.add(el.dataset.id); draw(); };
actions['fs-body'] = el => { const s = A.form.body; if (s.has(el.dataset.id)) s.delete(el.dataset.id); else s.add(el.dataset.id); draw(); };
changes['fs-bodysheet'] = el => { A.form.bodyOnSheet = el.checked; draw(); };
actions['fs-measure'] = el => openMeasureForm({ garmentId: el.dataset.id, dimension: el.dataset.dim, evidence: 'physical' });
actions['fs-edit-look'] = () => {
  const o = d().outfits.find(x => x.id === A.form.outfitId);
  closeSheet();
  openLookForm(o, { then: 'study' });
};

actions['fs-create'] = async el => {
  if (problems().length) return;
  const audience = el.dataset.to === 'claude' ? 'claude' : 'chatgpt';
  const f = A.form, data = d();
  const { refs, body, plan } = current();
  const code = nextStudyCode(data.studies, today());
  const id = uuid();
  const pieces = f.pieces.map(x => {
    const g = gById(x.gid);
    return { g, item: x.item, refs: refs.filter(r => r.garmentIds[0] === g.catalogue_id), measured: Object.keys(readings(data.measurements, x.gid)).length > 0 };
  });
  const confidence = referenceConfidence(pieces, f.aspirational);
  const date = new Date(`${today()}T12:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
  const brief = focusedBrief({ code, date, version: APP_VERSION, type: f.type, question: f.question.trim(), variable: f.variable.trim(), pieces, aspirational: f.aspirational, plan, confidence, data, audience, want: QUESTIONS[f.q]?.want });
  const specs = fileSpecs(plan);
  const snapshot = {
    mode: 'focused', audience, outfit_id: f.outfitId, sendAs: plan.mode, bodyOnSheet: f.bodyOnSheet, aspirational: f.aspirational,
    pieces: pieces.map(p => ({ id: p.g.id, catalogue_id: p.g.catalogue_id, revision: p.g.revision, refs: p.refs.map(r => r.asset.ref_id), item: p.item ? { role: p.item.role, styling: p.item.styling, simulated_length_mm: p.item.simulated_length_mm } : null })),
    body: body.map(b => b.ref_id), files: specs,
  };
  const sentAs = new Map(plan.files.flatMap(file => file.refs.map(r => [r.asset.id, file])));
  const study_references = [...new Map([...refs, ...body.map(a => ({ asset: a }))].map(r => [r.asset.id, r.asset])).values()].map(a => ({
    id: uuid(), study_id: id, asset_id: a.id, viewing_sha256: a.viewing_sha256 || null, sent_as: sentAs.get(a.id)?.kind === 'sheet' ? 'sheet' : 'individual', sheet_name: sentAs.get(a.id)?.kind === 'sheet' ? sentAs.get(a.id).name.slice(0, 120) : null,
  }));
  try {
    await A.repo.apply({ insert: { studies: [{ id, study_code: code, type: f.type, mode: 'focused', question: f.question.trim(), variable: f.variable.trim() || null, snapshot, brief, reference_confidence: confidence, status: 'open' }], study_references } });
  } catch { failed('The study couldn’t be saved. Check your connection and try again.'); return; }
  closeSheet();
  A.form = { stage: 'making', code, brief, files: [], progress: 'Making the images…', audience };
  openChild({ kind: 'overview' }, drawReady);
  makeFiles(A.form, specs);
};
