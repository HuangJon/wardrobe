/** Setting up a focused study: the pieces, which of their photos go, and how. */
import { A, actions, inputs, changes } from './state.js';
import { esc, openSheet, openChild, sheetHead, closeSheet, failed, today } from './dom.js';
import { compareIds, uuid } from '../core/ids.js';
import { mainPhoto, PHOTO_TYPES, VIEWS } from '../core/photos.js';
import { readings } from '../core/measure.js';
import { planFocusedFiles, focusedBrief, referenceConfidence, fileSpecs, STUDY_TYPES, LIMIT } from '../core/focused.js';
import { nextStudyCode } from '../core/handoff.js';
import { APP_VERSION } from '../config/app.js';
import { photoImg, showPhotos } from './images.js';
import { drawReady, makeFiles } from './studio.js';

const d = () => A.repo.data;
const gById = id => d().garments.find(g => g.id === id);
const readyPhotos = gid => {
  const ids = new Set(d().garment_assets.filter(l => l.garment_id === gid && !l.deleted).map(l => l.asset_id));
  return d().assets.filter(a => ids.has(a.id) && a.ingestion_state === 'ready' && !a.deleted);
};
const viewOf = (gid, aid) => d().garment_assets.find(l => l.garment_id === gid && l.asset_id === aid)?.view || null;
const bodyPhotos = () => d().assets.filter(a => a.type === 'body' && !a.deleted && a.ingestion_state === 'ready');
const remembered = () => { try { return localStorage.getItem('form:sendAs') || 'auto'; } catch { return 'auto'; } };

function defaultRefs(gid) {
  const all = readyPhotos(gid), main = mainPhoto(gid, d().garment_assets, d().assets);
  const pick = [main, ...all.filter(a => a.type === 'fit' && a !== main)].filter(Boolean).slice(0, 2);
  return new Set(pick.map(a => a.id));
}

/** Opens the setup with some pieces, or from an outfit idea (its pieces, styling and NEW items). */
export function openFocused({ garmentIds = [], outfitId = null } = {}) {
  const outfit = outfitId && d().outfits.find(o => o.id === outfitId);
  const items = outfit ? d().outfit_items.filter(i => i.outfit_id === outfit.id && !i.deleted).sort((a, b) => a.layer_order - b.layer_order) : [];
  const gids = outfit ? items.filter(i => i.garment_id).map(i => i.garment_id) : garmentIds;
  const aspirational = items.filter(i => i.aspirational).map(i => i.aspirational);
  A.form = {
    outfitId, type: aspirational.length ? 'C' : 'B',
    question: outfit ? `How does “${outfit.name}” look on me? Render it as one outfit, then judge proportions.` : '',
    variable: '', aspirational,
    pieces: gids.map(gid => ({ gid, refs: defaultRefs(gid), item: items.find(i => i.garment_id === gid) || null })),
    body: new Set(bodyPhotos().map(a => a.id)), sendAs: remembered(), bodyOnSheet: false,
  };
  openChild({ kind: 'focused' }, draw);
}

function current() {
  const f = A.form;
  const refs = f.pieces.flatMap(p => [...p.refs].map(id => ({ asset: d().assets.find(a => a.id === id), garmentIds: [gById(p.gid).catalogue_id], view: viewOf(p.gid, id) }))).filter(r => r.asset);
  const body = bodyPhotos().filter(a => f.body.has(a.id));
  return { refs, body, plan: planFocusedFiles(refs, body, { sendAs: f.sendAs, bodyOnSheet: f.bodyOnSheet }) };
}
function problems() {
  const f = A.form, out = [];
  if (!f.pieces.length) out.push('Add at least one piece.');
  if (!f.question.trim()) out.push('Write the question.');
  if (f.type === 'A' && !f.variable.trim()) out.push('A controlled study needs the one thing to change.');
  if (f.type === 'B' && f.aspirational.length) out.push('“Only pieces I own” can’t include NEW pieces: choose Creative, or start without them.');
  return out;
}

function draw() {
  const f = A.form, { plan } = current();
  const p = problems();
  const seg = (action, value, options) => `<div class="seg" role="group">${Object.entries(options).map(([k, v]) => `<button type="button" data-action="${action}" data-v="${k}" aria-pressed="${value === k}">${esc(v)}</button>`).join('')}</div>`;
  const others = d().garments.filter(g => !g.deleted && !f.pieces.some(x => x.gid === g.id) && g.status !== 'sold' && g.status !== 'donated').sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id));
  openSheet(`<div class="sheet">${sheetHead('Focused study')}
    <div class="sheet-body">
      <div class="stack tight"><span class="flabel">Kind of study</span>${seg('fs-type', f.type, { A: 'Change one thing', B: 'Only mine', C: 'Creative' })}<span class="tiny muted">${esc(STUDY_TYPES[f.type])}</span></div>
      <label class="f"><span>Question</span><textarea id="fsQuestion" rows="3" maxlength="500" data-input="fs" data-field="question">${esc(f.question)}</textarea></label>
      ${f.type === 'A' ? `<label class="f"><span>The one thing to change</span><input id="fsVariable" maxlength="200" value="${esc(f.variable)}" data-input="fs" data-field="variable" placeholder="Tee length: 23.5″ vs 24″ from the high point of the shoulder"></label>` : ''}
      <div class="stack"><span class="flabel">Pieces and the photos to send</span>
        ${f.pieces.map((x, i) => { const g = gById(x.gid); const photos = readyPhotos(x.gid); const r = readings(d().measurements, x.gid);
          return `<div class="panel pad stack tight" data-testid="fs-piece"><div class="row between"><b>${esc(g.catalogue_id)} ${esc(g.name)}</b><button type="button" class="x" data-action="fs-remove" data-i="${i}" aria-label="Remove ${esc(g.catalogue_id)}">×</button></div>
            ${photos.length ? `<div class="pick-photos">${photos.map(a => `<button type="button" class="pick" data-action="fs-ref" data-i="${i}" data-id="${a.id}" aria-pressed="${x.refs.has(a.id)}">${photoImg(a.thumb_key, `${a.ref_id}`)}<span class="tiny">${esc(a.ref_id)} · ${esc(VIEWS[viewOf(x.gid, a.id)] || PHOTO_TYPES[a.type] || '')}</span></button>`).join('')}</div>`
              : '<span class="tiny nudge">No photo yet. ChatGPT will work from the description and measurements, marked approximate.</span>'}
            ${Object.keys(r).length ? '' : '<span class="tiny nudge">No measurements yet.</span>'}</div>`; }).join('')}
        ${f.aspirational.map(a => `<div class="panel pad"><span class="pill">${esc(a)}</span> <span class="tiny muted">not owned</span></div>`).join('')}
        <select id="fsAdd" data-change="fs-add" aria-label="Add a piece"><option value="">Add a piece…</option>${others.map(g => `<option value="${g.id}">${esc(g.catalogue_id)} ${esc(g.name)}</option>`).join('')}</select>
      </div>
      ${bodyPhotos().length ? `<div class="stack tight"><span class="flabel">Body photos</span><div class="pick-photos">${bodyPhotos().map(a => `<button type="button" class="pick" data-action="fs-body" data-id="${a.id}" aria-pressed="${f.body.has(a.id)}">${photoImg(a.thumb_key, a.ref_id)}<span class="tiny">${esc(a.ref_id)}</span></button>`).join('')}</div>
        <label class="check"><input type="checkbox" id="fs-bodyOnSheet" data-change="fs-bodysheet" ${f.bodyOnSheet ? 'checked' : ''}><span>Put body photos on one sheet</span></label></div>` : ''}
      <div class="stack tight"><span class="flabel">Send photos as</span>${seg('fs-send', f.sendAs, { auto: 'Automatic', individual: 'One by one', sheets: 'Sheets', both: 'Both' })}
        <div class="panel pad stack tight summary-box" data-testid="fs-summary"><b>${plan.total} photo${plan.total === 1 ? '' : 's'} → ${plan.mode === 'individual' ? 'one by one' : plan.mode === 'sheets' ? 'sheets of up to 6' : 'one by one and on sheets'} = ${plan.count} attachment${plan.count === 1 ? '' : 's'}</b>
          <span class="tiny muted">${f.sendAs === 'auto' ? `Automatic sends one by one up to ${LIMIT} photos, and switches to sheets above that.` : ''}</span>
          ${plan.over ? `<span class="tiny nudge">That’s over ${LIMIT}, the most ChatGPT is reported to use at once. ${f.sendAs === 'individual' ? 'Choose Sheets, or' : ''} leave out extra detail shots${bodyPhotos().length > 1 && !f.bodyOnSheet ? ' or put body photos on one sheet' : ''}.</span>` : ''}</div></div>
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(p.join(' '))}</p><button type="button" class="btn primary" data-action="fs-create" ${p.length ? 'disabled' : ''}>Make the brief and ${plan.count} image${plan.count === 1 ? '' : 's'}</button></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}

inputs.fs = el => {
  A.form[el.dataset.field] = el.value;
  const p = problems(), btn = document.querySelector('[data-action=fs-create]'), why = document.querySelector('.sheet-foot .why');
  if (btn) btn.disabled = p.length > 0;
  if (why) why.textContent = p.join(' ');
};
actions['fs-type'] = el => { A.form.type = el.dataset.v; draw(); };
actions['fs-send'] = el => { A.form.sendAs = el.dataset.v; try { localStorage.setItem('form:sendAs', el.dataset.v); } catch { /* not remembered */ } draw(); };
actions['fs-remove'] = el => { A.form.pieces.splice(Number(el.dataset.i), 1); draw(); };
actions['fs-ref'] = el => { const s = A.form.pieces[Number(el.dataset.i)].refs; if (s.has(el.dataset.id)) s.delete(el.dataset.id); else s.add(el.dataset.id); draw(); };
actions['fs-body'] = el => { const s = A.form.body; if (s.has(el.dataset.id)) s.delete(el.dataset.id); else s.add(el.dataset.id); draw(); };
changes['fs-bodysheet'] = el => { A.form.bodyOnSheet = el.checked; draw(); };
changes['fs-add'] = el => { if (el.value) A.form.pieces.push({ gid: el.value, refs: defaultRefs(el.value), item: null }); draw(); };

actions['fs-create'] = async () => {
  if (problems().length) return;
  const f = A.form, data = d();
  const { refs, body, plan } = current();
  const code = nextStudyCode(data.studies, today());
  const id = uuid();
  const pieces = f.pieces.map(x => {
    const g = gById(x.gid);
    return { g, item: x.item, refs: refs.filter(r => r.garmentIds[0] === g.catalogue_id), measured: Object.keys(readings(data.measurements, x.gid)).length > 0 };
  });
  const confidence = referenceConfidence(pieces, f.aspirational);
  const brief = focusedBrief({ code, date: new Date(`${today()}T12:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }), version: APP_VERSION, type: f.type, question: f.question.trim(), variable: f.variable.trim(), pieces, aspirational: f.aspirational, plan, confidence, data });
  const specs = fileSpecs(plan);
  const snapshot = {
    mode: 'focused', outfit_id: f.outfitId, sendAs: plan.mode, bodyOnSheet: f.bodyOnSheet, aspirational: f.aspirational,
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
  A.form = { stage: 'making', code, brief, files: [], progress: 'Making the images…' };
  openChild({ kind: 'overview' }, drawReady);
  makeFiles(A.form, specs);
};
actions['study-from-outfit'] = el => openFocused({ outfitId: el.dataset.id });
actions['new-focused'] = () => openFocused({});
