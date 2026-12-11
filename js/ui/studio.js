/**
 * Studio: getting the wardrobe to ChatGPT (or Claude) and bringing its reply back. The
 * whole-wardrobe overview is the cheap first pass; replies are pasted back and checked before
 * anything is saved; findings stay unreviewed until you agree with them.
 */
import { A, actions, inputs, changes, render } from './state.js';
import { studioTools, bringInSection } from './settings.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, finishSheet, closeSheet, toast, send, failed, today, registerSheet, backButton, protect } from './dom.js';
import { GROUPS, uuid } from '../core/ids.js';
import { DIMENSIONS, METHODS } from '../core/measure.js';
import { overviewPieces, planOverviewSheets, attachments, overviewBrief, ATTACHMENT_LIMIT } from '../core/overview.js';
import { nextStudyCode, extractJson, canonical, planHandoff, EVIDENCE_LABELS } from '../core/handoff.js';
import { makeZip } from '../core/zip.js';
import { APP_VERSION } from '../config/app.js';
import { drawSheet, LAYOUT } from './sheets.js';
import { sha256, preparePhoto, photoImg, showPhotos } from './images.js';
import { storeNewPhoto, openPhoto } from './photos.js';
import { openLightbox } from './lightbox.js';
import { compareOrder } from '../core/study-compare.js';
import { attemptsOf, approvedRefs, REJECTED, APPROVED_ROLES } from '../core/attempts.js';
import { chooseFiles } from './drop.js';

const DEFAULT_QUESTION = 'Look across my whole wardrobe. Which combinations work best with what I already own? Which pieces are under-used or hard to pair? Are there real gaps (not just empty categories)? Suggest 5–8 outfits using only my pieces, best first.';
const bodyPhotos = () => A.repo.data.assets.filter(a => a.type === 'body' && !a.deleted && a.ingestion_state === 'ready').sort((a, b) => String(a.ref_id).localeCompare(String(b.ref_id)));
const fmtDay = d => new Date(`${d}T12:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const studyByCode = code => A.repo.data.studies.find(s => s.study_code === code);
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- The Studio screen ---------- */
export function studioScreen() {
  const studies = A.repo.data.studies.filter(s => !s.deleted).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const owned = overviewPieces(A.repo.data);
  const replied = new Set(A.repo.data.handoffs.filter(h => !h.deleted).map(h => h.study_id));
  const waiting = studies.filter(s => !replied.has(s.id));
  return `<header class="screen-head"><div><span class="label">Work with ChatGPT and Claude</span><h1>Studio</h1></div></header>
    ${waiting.length ? `<section class="panel pad stack" data-testid="waiting"><h2>Waiting for a reply</h2>${waiting.slice(0, 3).map(s => `<div class="row gap8 wait-row"><a class="grow small" href="#st-${esc(s.study_code)}"><b class="block">${esc(s.study_code)}</b><span class="muted">${esc((s.question || '').slice(0, 60))}${(s.question || '').length > 60 ? '…' : ''}</span></a><button type="button" class="btn small" data-action="open-import-reply" data-study="${esc(s.study_code)}">Paste the reply</button></div>`).join('')}</section>` : ''}
    ${bringInSection()}
    <section class="panel pad stack">
      <h2>Whole-wardrobe overview</h2>
      <p class="small">The cheap first pass. Every piece goes into the written brief with its measurements; photos go on a few labelled sheets. Paste it into ChatGPT, then paste its reply back here.</p>
      <p class="tiny muted">${owned.length} pieces you own · ${owned.filter(p => p.photo).length} with photos</p>
      <button type="button" class="btn primary" data-action="open-overview" ${A.repo.data.garments.some(g => !g.deleted) ? '' : 'disabled'}>Prepare the overview</button>
      ${A.repo.data.garments.some(g => !g.deleted) ? '' : '<p class="tiny muted">Add or import your pieces first.</p>'}
    </section>
    <section class="panel pad stack">
      <h2>Focused study</h2>
      <p class="small">Build a look, then ask one clear question about it. Open any look and tap “Study this look”, or start a new one here.</p>
      <div class="row wrap gap8"><button type="button" class="btn" data-action="new-focused">Build a look to study</button><a class="btn" href="#looks">Pick a saved look</a></div>
    </section>
    ${studioTools()}
    ${studies.length ? `<section class="stack"><h2>Studies</h2><div class="panel list">${studies.map(s => {
      const obs = A.repo.data.observations.filter(o => o.study_id === s.id && !o.deleted && o.review_state === 'unreviewed').length;
      return `<a class="tap" href="#st-${esc(s.study_code)}"><span class="grow"><b class="block">${esc(s.study_code)} · ${s.mode === 'overview' ? 'Whole wardrobe' : 'Focused'}</b>
        <span class="tiny muted">${esc((s.question || '').slice(0, 90))}${(s.question || '').length > 90 ? '…' : ''}</span></span>
        ${obs ? `<span class="pill warn">${obs} to review</span>` : replied.has(s.id) ? '' : '<span class="pill">No reply yet</span>'}${svg(ICON.next)}</a>`;
    }).join('')}</div></section>` : ''}`;
}

/* ---------- Whole-wardrobe overview ---------- */
export function openOverview() {
  A.form = { stage: 'setup', question: DEFAULT_QUESTION, arriving: false, wishlist: false, groups: GROUPS.map(g => g.key), bodyOnSheet: false, files: [], progress: '' };
  openChild({ kind: 'overview' }, drawOverview);
}
function plan() {
  const f = A.form;
  const pieces = overviewPieces(A.repo.data, { arriving: f.arriving, wishlist: f.wishlist, groups: f.groups });
  const sheets = planOverviewSheets(pieces);
  const body = bodyPhotos();
  return { pieces, sheets, body, count: attachments(sheets, body.length, f.bodyOnSheet) };
}
const scopeWords = f => ['owned', f.arriving && 'arriving', f.wishlist && 'wishlist (not owned)'].filter(Boolean).join(', ');

function drawOverview() {
  const f = A.form;
  if (f.stage !== 'setup') { drawReady(); return; }
  const p = plan();
  const toggle = (key, label) => `<label class="check"><input type="checkbox" id="ov-${key}" data-change="ov-toggle" data-key="${key}" ${f[key] ? 'checked' : ''}><span>${label}</span></label>`;
  const over = p.count > ATTACHMENT_LIMIT;
  openSheet(`<div class="sheet">${sheetHead('Whole-wardrobe overview')}
    <div class="sheet-body">
      <label class="f"><span>What you’d like ChatGPT to look at</span><textarea id="ovQuestion" rows="5" maxlength="500" data-input="ov-question">${esc(f.question)}</textarea></label>
      <div class="stack tight"><span class="flabel">Include</span>
        <span class="tiny muted">Owned pieces are always in.</span>
        ${toggle('arriving', 'Arriving pieces')}${toggle('wishlist', 'Wishlist pieces, marked as not owned')}</div>
      <div class="stack tight"><span class="flabel">Kinds</span><div class="chips">${GROUPS.map(g => `<button type="button" class="chip" data-action="ov-group" data-key="${g.key}" aria-pressed="${f.groups.includes(g.key)}">${g.label}</button>`).join('')}</div></div>
      ${p.body.length ? `<div class="stack tight"><span class="flabel">Body photos (${p.body.length})</span>${toggle('bodyOnSheet', 'Put them on one sheet instead of one by one')}</div>` : ''}
      <div class="panel pad stack tight summary-box" data-testid="ov-summary">
        <b>${p.pieces.length} pieces · ${p.sheets.length} sheet${p.sheets.length === 1 ? '' : 's'}${p.body.length ? ` + ${p.body.length} body photo${p.body.length === 1 ? '' : 's'}${f.bodyOnSheet ? ' on 1 sheet' : ''}` : ''} = ${p.count} attachment${p.count === 1 ? '' : 's'}</b>
        <span class="tiny muted">${p.pieces.filter(x => !x.photo).length} without a photo are listed in the brief as “no photo yet”. Up to 20 photos per sheet, each labelled with its ID.</span>
        ${over ? `<span class="tiny nudge">That’s over ${ATTACHMENT_LIMIT}, the most ChatGPT is reported to use at once. ${!f.bodyOnSheet && p.body.length > 1 ? 'Put body photos on one sheet, or leave' : 'Leave'} out a kind.</span>` : ''}
      </div>
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="ov-create" ${p.pieces.length ? '' : 'disabled'}>Make the brief and ${p.count} image${p.count === 1 ? '' : 's'}</button></div>
  </div>`);
}
inputs['ov-question'] = el => { A.form.question = el.value; };
changes['ov-toggle'] = el => { A.form[el.dataset.key] = el.checked; drawOverview(); };
actions['ov-group'] = el => {
  const f = A.form, k = el.dataset.key;
  f.groups = f.groups.includes(k) ? f.groups.filter(x => x !== k) : [...f.groups, k];
  drawOverview();
};

actions['ov-create'] = async () => {
  const f = A.form, d = A.repo.data;
  const { pieces, sheets, body } = plan();
  const code = nextStudyCode(d.studies, today());
  const id = uuid();
  const question = (f.question || '').trim().slice(0, 500) || DEFAULT_QUESTION;
  const brief = overviewBrief({ code, date: fmtDay(today()), version: APP_VERSION, question, pieces, sheets, body, bodyOnSheet: f.bodyOnSheet, scope: scopeWords(f), data: d });
  const snapshot = {
    mode: 'overview', scope: { arriving: f.arriving, wishlist: f.wishlist, groups: f.groups }, bodyOnSheet: f.bodyOnSheet,
    pieces: pieces.map(p => ({ id: p.g.id, catalogue_id: p.g.catalogue_id, revision: p.g.revision, photo: p.photo?.ref_id || null })),
    sheets: sheets.map(s => ({ name: s.name, title: s.title, ids: s.pieces.map(p => p.g.catalogue_id) })),
    body: body.map(b => b.ref_id),
    files: overviewSpecs(sheets, body, f.bodyOnSheet),
  };
  const refs = [
    ...sheets.flatMap(s => s.pieces.map(p => ({ id: uuid(), study_id: id, asset_id: p.photo.id, viewing_sha256: p.photo.viewing_sha256 || null, sent_as: 'sheet', sheet_name: s.name }))),
    ...body.map(b => ({ id: uuid(), study_id: id, asset_id: b.id, viewing_sha256: b.viewing_sha256 || null, sent_as: f.bodyOnSheet ? 'sheet' : 'individual', sheet_name: f.bodyOnSheet ? 'BODY' : null })),
  ];
  try {
    await A.repo.apply({ insert: { studies: [{ id, study_code: code, type: 'B', mode: 'overview', question, snapshot, brief, reference_confidence: 'moderate', status: 'open' }], study_references: refs } });
  } catch { failed('The overview couldn’t be saved. Check your connection and try again.'); return; }
  Object.assign(f, { stage: 'making', code, brief, files: [], progress: 'Making the images…' });
  drawReady();
  await makeFiles(f, snapshot.files);
};

/** Saved descriptions of the overview's images: sheets by kind, then body photos. */
function overviewSpecs(sheets, body, bodyOnSheet) {
  const note = g => (g.status === 'wishlist' ? 'not owned' : g.status === 'arriving' ? 'arriving' : '');
  return [
    ...sheets.map(s => ({ kind: 'sheet', name: `${s.name}_${slug(s.title)}.jpg`, title: `${s.name} · ${s.title}`, layout: 'overview',
      cells: s.pieces.map(p => ({ ref: p.photo.ref_id, id: p.g.catalogue_id, name: p.g.name.length > 30 ? `${p.g.name.slice(0, 29)}…` : p.g.name, note: note(p.g) })) })),
    ...(body.length && bodyOnSheet ? [{ kind: 'sheet', name: 'BODY_sheet.jpg', title: 'BODY · body reference', layout: 'body', cells: body.map(b => ({ ref: b.ref_id, id: b.ref_id, name: 'Body reference', note: '' })) }]
      : body.map(b => ({ kind: 'photo', name: `BODY_${b.ref_id}.jpg`, ref: b.ref_id }))),
  ];
}

/** Draws the sheets and fetches the photos a study sends, from its saved descriptions. */
export async function makeFiles(f, specs = []) {
  const byRef = ref => A.repo.data.assets.find(a => a.ref_id === ref && !a.deleted && a.ingestion_state === 'ready');
  let broke = 0;
  for (const [i, spec] of specs.entries()) {
    f.progress = `Making image ${i + 1} of ${specs.length}…`;
    if (A.sheet?.kind === 'overview') drawReady();
    try {
      let blob;
      if (spec.kind === 'photo') blob = await A.repo.getImage(byRef(spec.ref).object_key);
      else {
        const cells = spec.cells.map(c => ({ ...c, key: byRef(c.ref)?.object_key })).filter(c => c.key);
        const L = LAYOUT[spec.layout] || LAYOUT.focused;
        blob = await drawSheet({ title: spec.title, subtitle: `${f.code} · ${cells.length} photos · labels sit outside each photo`, cells, cols: L.cols, box: L.box });
      }
      f.files.push({ name: spec.name, blob, url: URL.createObjectURL(blob) });
    } catch { broke += 1; }
  }
  f.stage = 'ready';
  f.progress = broke ? `${broke} image${broke === 1 ? '' : 's'} couldn’t be made. Check your connection, then use “Brief and images again”.` : '';
  if (A.sheet?.kind === 'overview') drawReady();
}

export function drawReady() {
  const f = A.form, who = f.audience === 'claude' ? 'Claude' : 'ChatGPT';
  const canShare = !A.preview && f.files.length && navigator.canShare?.({ files: f.files.map(x => new File([x.blob], x.name, { type: 'image/jpeg' })) });
  openSheet(`<div class="sheet">${sheetHead(f.code || 'Overview')}
    <div class="sheet-body">
      <ol class="steps">
        <li><b>Copy the brief</b> and paste it into a new ${who} chat${f.audience === 'claude' ? ' (your Fashion project is best)' : ''}.
          <div class="row wrap gap8"><button type="button" class="btn primary" data-action="copy-brief">Copy the brief</button></div>
          <details><summary class="small">See the brief</summary><textarea class="brief" readonly rows="10" aria-label="The brief">${esc(f.brief)}</textarea></details></li>
        <li><b>Attach the images</b> to the same message, in their numbered order.
          ${f.progress ? `<p class="small" role="status">${esc(f.progress)}</p>` : ''}
          ${f.files.length ? `<div class="sheet-files" data-testid="ov-files">${f.files.map(x => `<a class="sheet-file" href="${x.url}" download="${esc(x.name)}" target="_blank" rel="noopener"><img src="${x.url}" alt="${esc(x.name)}"><span class="tiny">${esc(x.name)}</span></a>`).join('')}</div>` : ''}
          <div class="row wrap gap8">${canShare ? '<button type="button" class="btn" data-action="share-files">Share to ${who}…</button>' : ''}
            <button type="button" class="btn" data-action="download-files" ${f.files.length ? '' : 'disabled'}>Download all (.zip)</button></div>
          <p class="tiny muted">Tap an image to save it on its own.</p></li>
        <li><b>When ${who} replies,</b> paste the whole reply back here. You can close this; the study waits at the top of Studio.
          <div class="row wrap gap8"><button type="button" class="btn" data-action="open-import-reply" data-study="${esc(f.code || '')}">Paste the reply</button></div></li>
      </ol>
    </div></div>`);
}
registerSheet('overview', () => drawOverview());

actions['copy-brief'] = async () => {
  try { await navigator.clipboard.writeText(A.form.brief); toast(`Brief copied. Paste it into ${A.form.audience === 'claude' ? 'Claude' : 'ChatGPT'}.`); } catch {
    const t = document.querySelector('textarea.brief');
    t?.closest('details')?.setAttribute('open', '');
    t?.select();
    toast('Copying isn’t allowed here. The brief is selected: copy it from the box.');
  }
};
actions['share-files'] = async () => {
  const files = A.form.files.map(x => new File([x.blob], x.name, { type: 'image/jpeg' }));
  try { await navigator.share({ files, title: A.form.code }); } catch { /* closed the share sheet */ }
};
actions['download-files'] = async () => {
  if (A.preview) { toast('Saving files works in the real app.'); return; }
  const f = A.form;
  const files = [{ name: 'brief.txt', data: f.brief }];
  for (const x of f.files) files.push({ name: x.name, data: new Uint8Array(await x.blob.arrayBuffer()) });
  const url = URL.createObjectURL(new Blob([makeZip(files)], { type: 'application/zip' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${f.code}.zip` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

/** Opens a saved study's brief and images again, remade from what was sent. */
export function reopenStudyFiles(code) {
  const s = studyByCode(code);
  if (!s) return;
  A.form = { stage: 'making', code, brief: s.brief, files: [], progress: 'Making the images…', audience: s.snapshot?.audience };
  openChild({ kind: 'overview' }, drawReady);
  makeFiles(A.form, s.snapshot?.files || []);
}

/* ---------- Bringing a reply back ---------- */
export function openImportReply(studyCode = '', text = '') {
  openChild({ kind: 'reply' }, drawReply, protect({ text, parsed: null, plan: null, error: '', studyCode, renders: [] }, { isDirty: f => Boolean(f.text.trim()) && !f.plan?.already }));
  if (text) check();
}
async function check() {
  const f = A.form;
  const got = extractJson(f.text);
  if (got.error) { f.error = got.error; f.plan = null; drawReply(); return; }
  const sha = await sha256(new TextEncoder().encode(canonical(got.value)));
  f.error = '';
  f.plan = planHandoff(got.value, A.repo.data, { sha, today: today() });
  drawReply();
}
function drawReply() {
  const f = A.form, p = f.plan;
  const can = p && !p.errors.length && !p.already;
  const s = p?.summary || {};
  const parts = p ? [s.observations && `${s.observations} finding${s.observations === 1 ? '' : 's'}`, s.outfits && `${s.outfits} outfit idea${s.outfits === 1 ? '' : 's'}`, s.variants && `${s.variants} variant${s.variants === 1 ? '' : 's'}`, s.suggestions && `${s.suggestions} suggested change${s.suggestions === 1 ? '' : 's'}`].filter(Boolean) : [];
  openSheet(`<div class="sheet">${sheetHead('Paste a reply')}
    <div class="sheet-body">
      <label class="f"><span>ChatGPT’s or Claude’s whole reply</span><textarea id="replyText" rows="8" data-input="reply-text" placeholder="Paste everything, including the JSON block at the end">${esc(f.text)}</textarea></label>
      <button type="button" class="btn" data-action="reply-check" ${f.text.trim() ? '' : 'disabled'}>Check it</button>
      ${f.error ? `<div class="notice" role="alert">${esc(f.error)}</div>` : ''}
      ${p?.already ? `<div class="notice">This reply was already imported as ${esc(p.already)}. Nothing new to add.</div>` : ''}
      ${p && p.errors.length ? `<div class="notice" role="alert">${p.errors.map(esc).join('<br>')}</div>` : ''}
      ${can ? `<div class="panel pad stack tight" data-testid="reply-preview"><b>${esc(s.code)}${s.study ? ` · for ${esc(s.study)}` : ''} · from ${esc(s.author === 'chatgpt' ? 'ChatGPT' : s.author === 'claude' ? 'Claude' : 'you')}</b>
        ${parts.length ? `<span class="small">Adds ${esc(parts.join(', '))}.</span>` : ''}
        <span class="tiny muted">Findings arrive as “to review” until you agree. Outfit ideas go to Study ideas in the Lookbook, never counted as wears. Suggested changes are a to-do list; nothing about your pieces changes by itself. No piece is ever created from a reply.</span>
        ${p.writes.insert.observations.length ? `<details><summary class="small">Findings</summary><ul class="plain">${p.writes.insert.observations.map(o => `<li>${esc(o.text)} <span class="tiny muted">(${esc(EVIDENCE_LABELS[o.evidence_type] || o.evidence_type)})</span></li>`).join('')}</ul></details>` : ''}
        ${p.writes.insert.outfits.length ? `<details><summary class="small">Outfit ideas</summary><ul class="plain">${p.writes.insert.outfits.map(o => `<li><b>${esc(o.look_id)}</b> ${esc(o.name)}: ${esc(p.writes.insert.outfit_items.filter(i => i.outfit_id === o.id).map(i => i.garment_id ? A.repo.data.garments.find(g => g.id === i.garment_id)?.catalogue_id : i.aspirational).join(' + '))}</li>`).join('')}</ul></details>` : ''}
        ${s.kept?.length ? s.kept.map(k => `<span class="small">${esc(k)}</span>`).join('') : ''}
        ${s.limitations?.length ? `<details><summary class="small">What it says it couldn’t judge</summary><ul class="plain">${s.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
      </div>` : ''}
      ${can && (p.pending.length || p.writes.insert.study_variants.length) ? rendersBlock(p) : ''}
      ${p && p.warnings.length ? `<details ${can ? '' : 'open'}><summary class="small">${p.warnings.length} thing${p.warnings.length === 1 ? '' : 's'} to check</summary><ul class="plain">${p.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="reply-import" ${can ? '' : 'disabled'}>${can ? esc(`Import ${parts.join(', ')}`) : 'Check the reply first'}</button></div>
  </div>`);
}
inputs['reply-text'] = el => {
  A.form.text = el.value; A.form.plan = null; A.form.error = '';
  const btn = document.querySelector('[data-action=reply-check]'); if (btn) btn.disabled = !el.value.trim();
  const imp = document.querySelector('[data-action=reply-import]'); if (imp) { imp.disabled = true; imp.textContent = 'Check the reply first'; }
};
actions['reply-check'] = () => { check(); };

/** The variants a render can belong to: new ones in this reply, then ones already in the study. */
function variantChoices(p) {
  const fresh = p.writes.insert.study_variants.map(v => ({ client: v.client_id, label: v.label, id: v.id }));
  const study = A.repo.data.studies.find(s => s.study_code === p.summary.study);
  const old = study ? A.repo.data.study_variants.filter(v => v.study_id === study.id && !v.deleted).map(v => ({ client: v.client_id, label: v.label, id: v.id })) : [];
  return [...fresh, ...old.filter(o => !fresh.some(f => f.client === o.client))];
}
function rendersBlock(p) {
  const f = A.form, choices = variantChoices(p);
  return `<div class="panel pad stack tight" data-testid="reply-renders"><b>Renders</b>
    ${p.pending.length ? `<span class="tiny muted">The reply mentions: ${esc(p.pending.map(x => x.filename).join(', '))}. Save them from ChatGPT, then attach them here.</span>` : ''}
    ${f.renders.map((r, i) => `<div class="row"><img class="new-photo-pic" src="${r.prep.previewUrl}" alt="${esc(r.prep.name)}"><div class="stack tight grow"><span class="small">${esc(r.prep.name)}</span>
      <select id="rv-${i}" data-change="render-variant" data-i="${i}" aria-label="Which variant">${choices.length > 1 ? `<option value="" ${!r.variant ? 'selected' : ''}>Not sure: keep it with the study</option>` : ''}${choices.map(c => `<option value="${esc(c.client)}" ${c.client === r.variant ? 'selected' : ''}>Variant ${esc(c.label)}</option>`).join('')}</select></div></div>`).join('')}
    ${choices.length ? '<button type="button" class="btn" data-action="pick-renders">Attach renders</button>' : '<span class="tiny nudge">Renders need a variant in the reply.</span>'}
    <span class="tiny muted">Renders are kept as ideas: never proof of fit, never counted as worn.</span></div>`;
}
actions['pick-renders'] = () => { const el = document.getElementById('renderInput'); el.value = ''; chooseFiles(el); };
changes['renders-picked'] = async el => {
  const files = [...(el.files || [])];
  el.value = '';
  if (A.sheet?.kind === 'reply') {
    const p = A.form.plan, choices = variantChoices(p);
    for (const file of files) {
      try {
        const prep = await preparePhoto(file);
        const named = p.pending.find(x => x.filename.toLowerCase() === file.name.toLowerCase());
        // Named in the reply → that variant; only one variant → that one; otherwise you choose (or leave it with the study).
        A.form.renders.push({ prep, variant: named?.variant && choices.some(c => c.client === named.variant) ? named.variant : choices.length === 1 ? choices[0].client : '' });
      } catch (e) { toast(`${file.name}: ${e.reason || 'couldn’t be read'}`); }
    }
    drawReply();
  } else if (A.pickVariant) {
    const v = A.repo.data.study_variants.find(x => x.id === A.pickVariant);
    A.pickVariant = null;
    for (const file of files) {
      try { await storeNewPhoto(await preparePhoto(file), { type: 'render', source: 'Render', other: [{ variant_id: v.id }] }); } catch (e) { failed(`${file.name}: ${e.reason || 'didn’t upload'}`); }
    }
    render();
  }
};
changes['render-variant'] = el => { A.form.renders[Number(el.dataset.i)].variant = el.value; };
actions['reply-import'] = async () => {
  const p = A.form.plan, renders = A.form.renders;
  if (!p || p.errors.length || p.already) return;
  const code = p.summary.study;
  const choices = variantChoices(p);
  closeSheet();
  if (code) location.hash = `#st-${code}`;
  // The attempt remembers the body photo it was made with.
  const canvas = A.repo.data.assets.find(a => a.canvas && !a.deleted);
  if (canvas?.ref_id && p.writes.insert.handoffs?.[0]) p.writes.insert.handoffs[0].canvas_ref = canvas.ref_id;
  try { await A.repo.apply(p.writes); } catch { failed('The reply couldn’t be saved. Check your connection and try again.'); return; }
  let broke = 0;
  for (const [i, r] of renders.entries()) {
    toast(`Saving render ${i + 1} of ${renders.length}…`);
    const v = choices.find(c => c.client === r.variant);
    const studyId = A.repo.data.studies.find(x => x.study_code === p.summary.study)?.id;
    try { await storeNewPhoto(r.prep, { type: 'render', source: p.summary.author === 'claude' ? 'Claude' : 'ChatGPT', other: v ? [{ variant_id: v.id }] : studyId ? [{ study_id: studyId }] : [], extra: p.summary.code ? { handoff_code: p.summary.code } : {} }); } catch { broke += 1; }
  }
  render();
  if (broke) failed(`${broke} render${broke === 1 ? '' : 's'} didn’t upload. Add ${broke === 1 ? 'it' : 'them'} again from the variant.`);
  else toast(renders.length ? `Imported, with ${renders.length} render${renders.length === 1 ? '' : 's'}` : `Imported ${p.summary.code}`);
};

/* ---------- One study ---------- */
export function studyScreen(code) {
  const s = studyByCode(code);
  if (!s) return `<section class="panel empty"><h2>${esc(code)} isn’t in the app</h2><a class="btn" href="#studio">Back to Studio</a></section>`;
  const d = A.repo.data;
  const handoffs = d.handoffs.filter(h => h.study_id === s.id && !h.deleted);
  const hIds = new Set(handoffs.map(h => h.id));
  const obs = d.observations.filter(o => o.study_id === s.id && !o.deleted);
  const ideas = d.outfits.filter(o => o.handoff_id && hIds.has(o.handoff_id) && !o.deleted);
  const todo = d.suggestions.filter(x => x.study_id === s.id && !x.deleted);
  const gByCat = new Map(d.garments.map(g => [g.catalogue_id, g]));
  const idLink = id => (gByCat.has(id) ? `<a href="#g-${esc(id)}">${esc(id)}</a>` : esc(id));
  const STATE = { unreviewed: 'To review', endorsed: 'You agreed', rejected: 'You disagreed' };
  return `<header class="topbar">${backButton('#studio', 'Back to Studio')}
      <span class="grow label">${esc(s.study_code)} · ${s.mode === 'overview' ? 'Whole wardrobe' : 'Focused'}</span></header>
    <div class="stack tight"><h1 class="detail-title ${s.mode === 'focused' ? 'question-title' : ''}">${s.mode === 'overview' ? 'Whole-wardrobe overview' : esc(s.question || 'Study')}</h1>
      ${s.mode === 'focused' ? `<div class="row wrap gap6">${(s.snapshot?.pieces || []).map(p => `<a class="pill" href="#g-${esc(p.catalogue_id)}">${esc(p.catalogue_id)}</a>`).join('')}${(s.snapshot?.aspirational || []).map(a => `<span class="pill">${esc(a)}</span>`).join('')}</div>${s.variable ? `<p class="small">Changing: ${esc(s.variable)}</p>` : ''}` : ''}
      <p class="small muted">${esc(new Date(s.created_at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }))} · ${(s.snapshot?.pieces || []).length} pieces · ${handoffs.length ? `${handoffs.length} repl${handoffs.length === 1 ? 'y' : 'ies'}` : 'no reply yet'}</p></div>
    ${s.mode === 'overview' ? `<p class="small">${esc(s.question || '')}</p>` : ''}
    <div class="row wrap gap8"><button type="button" class="btn" data-action="study-files" data-code="${esc(s.study_code)}">Brief and images again</button>
      <button type="button" class="btn primary" data-action="open-import-reply" data-study="${esc(s.study_code)}">Paste a reply</button></div>
    ${obs.length ? `<section class="stack" aria-labelledby="fh"><h2 id="fh">Findings</h2><div class="panel list">${obs.map(o => `<div class="finding">
        <p class="small">${esc(o.text)}</p>
        <div class="row wrap gap6"><span class="pill ${o.review_state === 'unreviewed' ? 'warn' : o.review_state === 'endorsed' ? 'good' : ''}">${STATE[o.review_state]}</span><span class="tiny muted">${esc(EVIDENCE_LABELS[o.evidence_type] || o.evidence_type)}${o.attributed_to === 'user' ? ' · says it’s yours' : ''}</span>
          ${(o.garment_refs || []).map(idLink).join(' ')}</div>
        <div class="row gap8"><button type="button" class="btn small" data-action="obs-review" data-id="${o.id}" data-v="endorsed" aria-pressed="${o.review_state === 'endorsed'}">Agree</button><button type="button" class="btn small" data-action="obs-review" data-id="${o.id}" data-v="rejected" aria-pressed="${o.review_state === 'rejected'}">Disagree</button></div>
      </div>`).join('')}</div></section>` : ''}
    ${ideas.length ? `<section class="stack" aria-labelledby="ih"><h2 id="ih">Outfit ideas</h2><div class="panel list">${ideas.map(o => {
        const items = d.outfit_items.filter(i => i.outfit_id === o.id && !i.deleted).sort((a, b) => a.layer_order - b.layer_order);
        return `<div class="finding"><b>${esc(o.look_id)} · ${esc(o.name)}</b>
          <div class="row wrap gap6">${items.map(i => (i.garment_id ? `<a class="pill" href="#g-${esc(d.garments.find(g => g.id === i.garment_id)?.catalogue_id)}">${esc(d.garments.find(g => g.id === i.garment_id)?.catalogue_id)}</a>` : `<span class="pill ${/^CHECK/.test(i.aspirational) ? 'warn' : ''}">${esc(i.aspirational)}</span>`)).join('')}</div>
          ${o.notes ? `<p class="tiny muted">${esc(o.notes)}</p>` : ''}
          <button type="button" class="btn small" data-action="study-from-outfit" data-id="${o.id}">Make a focused study from this</button></div>`;
      }).join('')}</div></section>` : ''}
    ${variantsBlock(s)}
    ${attemptsBlock(s)}
    ${todo.length ? `<section class="stack" aria-labelledby="th"><h2 id="th">Suggested changes</h2><p class="tiny muted">A to-do list. Make a change on the piece yourself if you agree, then tick it off.</p><div class="panel list">${todo.map(x => `<div class="finding">
        <span class="small">${idLink(x.target)} · ${esc(describeSuggestion(x))}</span>${x.evidence ? `<span class="tiny muted">${esc(x.evidence)}</span>` : ''}
        <div class="row gap8">${x.state === 'open' ? `<button type="button" class="btn small" data-action="todo" data-id="${x.id}" data-v="applied">I did this</button><button type="button" class="btn small" data-action="todo" data-id="${x.id}" data-v="dismissed">Dismiss</button>` : `<span class="pill">${x.state === 'applied' ? 'Done' : 'Dismissed'}</span><button type="button" class="link small" data-action="todo" data-id="${x.id}" data-v="open">Reopen</button>`}</div>
      </div>`).join('')}</div></section>` : ''}
    ${!handoffs.length ? '<section class="panel empty"><p class="muted">No reply yet. Copy the brief into ChatGPT with the images, then paste its reply here.</p></section>' : ''}`;
}

actions['open-overview'] = () => openOverview();
actions['open-import-reply'] = el => { if (A.sheet?.kind === 'overview') closeSheet(); openImportReply(el.dataset.study || ''); };
actions['study-files'] = el => reopenStudyFiles(el.dataset.code);
actions['obs-review'] = el => {
  const o = A.repo.data.observations.find(x => x.id === el.dataset.id);
  const v = o.review_state === el.dataset.v ? 'unreviewed' : el.dataset.v;
  send(A.repo.apply({ update: [{ table: 'observations', id: o.id, revision: o.revision, fields: { review_state: v } }] }));
  render();
};
actions.todo = el => {
  const x = A.repo.data.suggestions.find(s => s.id === el.dataset.id);
  send(A.repo.apply({ update: [{ table: 'suggestions', id: x.id, revision: x.revision, fields: { state: el.dataset.v } }] }));
  render();
};
export { DEFAULT_QUESTION, finishSheet };

/** A suggested change in plain words: "Set a target: body length 61 cm / 24″, from the high point of the shoulder". */
function describeSuggestion(x) {
  const v = x.value && typeof x.value === 'object' ? x.value : {};
  const mm = Number.isInteger(v.length_mm ?? v.value_mm) ? (v.length_mm ?? v.value_mm) : null;
  const len = mm ? `${Number((mm / 10).toFixed(1))} cm / ${Number((mm / 25.4).toFixed(1))}″` : '';
  const dim = DIMENSIONS[v.dimension] ? DIMENSIONS[v.dimension].toLowerCase() : '';
  const how = METHODS[v.method] ? `, ${METHODS[v.method].toLowerCase()}` : '';
  const words = { set_alteration_target: 'Set a target', add_measurement: 'Add a measurement', update_note: 'Update the note' }[x.operation] || x.operation.replace(/_/g, ' ');
  if (len) return `${words}: ${[dim, len].filter(Boolean).join(' ')}${how}`;
  const rest = Object.entries(v).map(([k, val]) => `${k.replace(/_/g, ' ')} ${typeof val === 'object' ? JSON.stringify(val) : val}`).join(', ');
  return rest ? `${words}: ${rest.slice(0, 160)}` : words;
}

/* ---------- Variants: renders and three separate judgements ---------- */
const SCORES = [['aesthetic', 'How it looks'], ['render_fidelity', 'How true the render is'], ['physical_fit', 'How it really fits']];
/** Every reply to this study, oldest first: who, when, the body photo used, and all its renders. */
function attemptsBlock(s) {
  const list = attemptsOf(s.id, A.repo.data);
  if (!list.length) return '';
  const when = h => new Date(h.created_at).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  return `<section class="stack" aria-labelledby="ath" data-testid="attempts"><h2 id="ath">Attempts <span class="tiny muted">${list.length}</span></h2>
    <p class="tiny muted">Each reply is an attempt. Nothing in one is thrown away: rejected renders stay here to look back on.</p>
    ${[...list].reverse().map(t => `<div class="panel pad stack tight" data-testid="attempt"><div class="row between wrap gap8"><b class="small">Attempt ${t.n} · ${t.author === 'claude' ? 'Claude' : t.author === 'me' ? 'You' : 'ChatGPT'} · ${esc(when(t.h))}</b><span class="tiny muted">${esc(t.h.handoff_code)}</span></div>
      <span class="tiny muted">Body photo: ${t.canvas ? `${esc(t.canvas.ref_id)}${t.canvas.approved_label ? ` (${esc(t.canvas.approved_label)})` : ''}${t.canvas.missing ? ', no longer here' : ''}` : 'not recorded'}</span>
      ${t.renders.length ? `<div class="thumbs">${t.renders.map(r => `<div class="attempt-render${r.rejected ? ' rejected' : ''}"><button type="button" class="thumb" data-action="open-photo" data-id="${r.a.id}">${photoImg(r.a.thumb_key, `${r.a.ref_id} render`)}<span class="thumb-cap">${esc(r.a.ref_id)}${r.variant ? ` · ${esc(r.variant.label)}` : ''}${r.a.approved_label ? ' · approved' : ''}</span></button>
        ${r.rejected ? '<span class="pill">Rejected</span>' : ''}${r.link ? `<button type="button" class="btn small" data-action="render-reject" data-link="${r.link.id}" data-testid="render-reject">${r.rejected ? 'Keep it' : 'Reject'}</button>` : ''}</div>`).join('')}</div>` : '<span class="tiny muted">No renders came with it.</span>'}
    </div>`).join('')}
  </section>`;
}

function variantsBlock(s) {
  const d = A.repo.data;
  const vs = d.study_variants.filter(v => v.study_id === s.id && !v.deleted).sort((a, b) => String(a.label).localeCompare(String(b.label)));
  if (!vs.length) return '';
  const loose = d.asset_links.filter(l => l.study_id === s.id && !l.deleted).map(l => ({ l, a: d.assets.find(a => a.id === l.asset_id) })).filter(x => x.a && !x.a.deleted && x.a.type === 'render');
  const withRenders = vs.filter(v => rendersOf(v).length).length;
  return `<section class="stack" aria-labelledby="vh"><div class="row between wrap gap8"><h2 id="vh">Variants</h2>
      ${withRenders >= 2 ? `<button type="button" class="btn small" data-action="variant-compare" data-id="${s.id}" data-testid="variant-compare">Compare side by side</button>` : ''}</div>
    ${loose.length ? `<div class="panel pad stack tight" data-testid="loose-renders"><b class="small">Renders not given to a variant yet</b><span class="tiny muted">Their file names didn’t say which variant, so they weren’t guessed.</span>
      ${loose.map(({ l, a }) => `<div class="row gap8"><button type="button" class="thumb" data-action="open-photo" data-id="${a.id}">${photoImg(a.thumb_key, `${a.ref_id} render`)}<span class="thumb-cap">${esc(a.ref_id)}</span></button>
        <select data-change="loose-render" data-id="${l.id}" aria-label="Which variant ${esc(a.ref_id)} shows"><option value="">Which variant?</option>${vs.map(v => `<option value="${v.id}">Variant ${esc(v.label)}</option>`).join('')}</select></div>`).join('')}</div>` : ''}
    ${vs.map(v => {
    const renders = rendersOf(v);
    const ev = d.evaluations.find(e => e.variant_id === v.id && !e.deleted) || {};
    return `<div class="panel pad stack" data-testid="variant"><div class="row between wrap gap8"><b>Variant ${esc(v.label)}</b>
        <span class="row gap8"><button type="button" class="chip${v.shortlisted ? ' on' : ''}" data-action="variant-shortlist" data-id="${v.id}" aria-pressed="${Boolean(v.shortlisted)}" data-testid="variant-shortlist">${v.shortlisted ? 'Shortlisted' : 'Shortlist'}</button>
        <label class="row gap6 small">Rank <select id="rank-${v.id}" data-change="variant-rank" data-id="${v.id}" aria-label="Rank of variant ${esc(v.label)}"><option value="">–</option>${vs.map((_, i) => `<option value="${i + 1}" ${v.user_rank === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></span></div>
      ${renders.length ? `<div class="thumbs">${renders.map(a => `<button type="button" class="thumb" data-action="open-photo" data-id="${a.id}">${photoImg(a.thumb_key, `${a.ref_id} render`)}<span class="thumb-cap">${esc(a.ref_id)}</span></button>`).join('')}</div>` : '<span class="tiny muted">No render attached.</span>'}
      <button type="button" class="btn small" data-action="variant-renders" data-id="${v.id}">Add renders</button>
      ${v.limitations ? `<p class="tiny muted">It says: ${esc(v.limitations)}</p>` : ''}
      <div class="scores">${SCORES.map(([k, label]) => `<label class="f"><span>${label}</span><select id="sc-${k}-${v.id}" data-change="variant-score" data-id="${v.id}" data-k="${k}"><option value="">–</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${ev[k] === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>`).join('')}</div>
      <span class="tiny muted">Three separate judgements. “How it really fits” only after trying it on; a render never counts. Rank and shortlist are yours too: ties and no rank are fine.</span>
      <label class="f"><span>Your comment</span><textarea id="cm-${v.id}" rows="2" maxlength="2000" data-change="variant-comment" data-id="${v.id}">${esc(v.user_comment || '')}</textarea></label>
    </div>`;
  }).join('')}</section>`;
}
const variant = id => A.repo.data.study_variants.find(v => v.id === id);
/** A variant's renders you haven't rejected (rejected: the ones you have). */
function rendersOf(v, { rejected = false } = {}) {
  const d = A.repo.data;
  return d.asset_links.filter(l => l.variant_id === v.id && !l.deleted && (l.role === REJECTED) === rejected).map(l => d.assets.find(a => a.id === l.asset_id)).filter(a => a && !a.deleted && a.ingestion_state === 'ready');
}
/* Reject or keep a render: nothing is deleted, a rejected one stays in its attempt. */
actions['render-reject'] = el => {
  const l = A.repo.data.asset_links.find(x => x.id === el.dataset.link);
  if (!l) return;
  const to = l.role === REJECTED ? null : REJECTED, ref = A.repo.data.assets.find(a => a.id === l.asset_id)?.ref_id;
  send(A.repo.apply({ update: [{ table: 'asset_links', id: l.id, revision: l.revision, fields: { role: to } }] }).then(render));
  toast(to ? `${ref} rejected; it stays under Attempts` : `${ref} kept`, () => { const x = A.repo.data.asset_links.find(y => y.id === l.id); if (x) send(A.repo.apply({ update: [{ table: 'asset_links', id: x.id, revision: x.revision, fields: { role: l.role || null } }] }).then(render)); });
};
actions['variant-shortlist'] = el => { const v = variant(el.dataset.id); send(A.repo.apply({ update: [{ table: 'study_variants', id: v.id, revision: v.revision, fields: { shortlisted: !v.shortlisted } }] }).then(() => { render(); if (A.sheet?.kind === 'variant-compare') drawCompare(); })); };
changes['loose-render'] = el => {
  const l = A.repo.data.asset_links.find(x => x.id === el.dataset.id);
  if (!el.value || !l) return;
  send(A.repo.apply({ insert: { asset_links: [{ id: uuid(), asset_id: l.asset_id, variant_id: el.value }] }, update: [{ table: 'asset_links', id: l.id, revision: l.revision, fields: { deleted: true } }] }).then(render));
};
/* Side by side: every variant's render at the same size, shortlisted first, then by your rank. */
actions['variant-compare'] = el => openChild({ kind: 'variant-compare' }, drawCompare, { study: el.dataset.id, shortlistOnly: false });
registerSheet('variant-compare', () => drawCompare());
function drawCompare() {
  const f = A.form, d = A.repo.data, s = d.studies.find(x => x.id === f.study);
  if (!s) { closeSheet(); return; }
  const all = d.study_variants.filter(v => v.study_id === s.id && !v.deleted);
  const list = compareOrder(all, { shortlistOnly: f.shortlistOnly && all.some(v => v.shortlisted) });
  const shortN = all.filter(v => v.shortlisted).length;
  openSheet(`<div class="sheet">${sheetHead(`Compare · ${s.study_code}`)}
    <div class="sheet-body stack">
      <div class="row wrap gap8"><button type="button" class="chip${!f.shortlistOnly ? ' on' : ''}" data-action="compare-only" data-v="0" aria-pressed="${!f.shortlistOnly}">All ${all.length}</button>
        <button type="button" class="chip${f.shortlistOnly ? ' on' : ''}" data-action="compare-only" data-v="1" aria-pressed="${Boolean(f.shortlistOnly)}" ${shortN ? '' : 'disabled'}>Shortlist ${shortN}</button></div>
      <div class="compare-grid" data-testid="compare-grid">${list.map(({ v, place }, i) => {
        const r = rendersOf(v), ev = d.evaluations.find(e => e.variant_id === v.id && !e.deleted) || {};
        return `<div class="compare-col" data-testid="compare-col">
          ${r[0] ? `<button type="button" class="compare-pic" data-action="compare-view" data-i="${i}" aria-label="Variant ${esc(v.label)} full size">${photoImg(r[0].thumb_key, `Variant ${v.label}`)}</button>` : '<span class="compare-pic empty tiny muted">No render</span>'}
          <div class="row between gap6"><b>Variant ${esc(v.label)}</b><span class="tiny muted">${esc(place)}</span></div>
          <span class="tiny muted">${[['aesthetic', 'Looks'], ['render_fidelity', 'True render'], ['physical_fit', 'Real fit']].map(([k, label]) => `${label} ${ev[k] || '–'}`).join(' · ')}</span>
          <button type="button" class="chip${v.shortlisted ? ' on' : ''}" data-action="variant-shortlist" data-id="${v.id}" aria-pressed="${Boolean(v.shortlisted)}">${v.shortlisted ? 'Shortlisted' : 'Shortlist'}</button></div>`;
      }).join('')}</div>
      <p class="tiny muted">Renders are shown at the same size so their proportions compare fairly. Tap one to see it full size; swipe between them.</p>
    </div></div>`);
  showPhotos(document.getElementById('dlg'));
}
actions['compare-only'] = el => { A.form.shortlistOnly = el.dataset.v === '1'; drawCompare(); };
actions['compare-view'] = el => {
  const d = A.repo.data, all = d.study_variants.filter(v => v.study_id === A.form.study && !v.deleted);
  const shown = compareOrder(all, { shortlistOnly: A.form.shortlistOnly && all.some(v => v.shortlisted) }).map(x => x.v);
  const pics = shown.map(v => rendersOf(v)[0]).filter(Boolean);
  const at = rendersOf(shown[Number(el.dataset.i)])[0];
  openLightbox(pics, Math.max(0, pics.indexOf(at)), { title: 'Compare' });
};
changes['variant-rank'] = el => { const v = variant(el.dataset.id); send(A.repo.apply({ update: [{ table: 'study_variants', id: v.id, revision: v.revision, fields: { user_rank: el.value ? Number(el.value) : null } }] })); };
changes['variant-comment'] = el => { const v = variant(el.dataset.id); send(A.repo.apply({ update: [{ table: 'study_variants', id: v.id, revision: v.revision, fields: { user_comment: el.value.trim() || null } }] })); };
changes['variant-score'] = el => {
  const v = variant(el.dataset.id), value = el.value ? Number(el.value) : null;
  const ev = A.repo.data.evaluations.find(e => e.variant_id === v.id && !e.deleted);
  send(ev ? A.repo.apply({ update: [{ table: 'evaluations', id: ev.id, revision: ev.revision, fields: { [el.dataset.k]: value, rated_on: today() } }] })
    : A.repo.apply({ insert: { evaluations: [{ id: uuid(), variant_id: v.id, [el.dataset.k]: value, rated_on: today() }] } }));
};
actions['variant-renders'] = el => { A.pickVariant = el.dataset.id; const input = document.getElementById('renderInput'); input.value = ''; chooseFiles(input); };
