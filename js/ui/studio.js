/**
 * Studio: getting the wardrobe to ChatGPT (or Claude) and bringing its reply back. The
 * whole-wardrobe overview is the cheap first pass; replies are pasted back and checked before
 * anything is saved; findings stay unreviewed until you agree with them.
 */
import { A, actions, inputs, changes, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, finishSheet, closeSheet, toast, send, failed, today, registerSheet } from './dom.js';
import { GROUPS, uuid } from '../core/ids.js';
import { overviewPieces, planOverviewSheets, attachments, overviewBrief, ATTACHMENT_LIMIT } from '../core/overview.js';
import { nextStudyCode, extractJson, canonical, planHandoff } from '../core/handoff.js';
import { makeZip } from '../core/zip.js';
import { APP_VERSION } from '../config/app.js';
import { drawSheet, LAYOUT } from './sheets.js';
import { sha256 } from './images.js';
import { mainPhoto } from '../core/photos.js';

const DEFAULT_QUESTION = 'Look across my whole wardrobe. Which combinations work best with what I already own? Which pieces are under-used or hard to pair? Are there real gaps (not just empty categories)? Suggest 5–8 outfits using only my pieces, best first.';
const bodyPhotos = () => A.repo.data.assets.filter(a => a.type === 'body' && !a.deleted && a.ingestion_state === 'ready').sort((a, b) => String(a.ref_id).localeCompare(String(b.ref_id)));
const fmtDay = d => new Date(`${d}T12:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
const studyByCode = code => A.repo.data.studies.find(s => s.study_code === code);
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- The Studio screen ---------- */
export function studioScreen() {
  const studies = A.repo.data.studies.filter(s => !s.deleted).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const owned = overviewPieces(A.repo.data);
  return `<header class="screen-head"><div><span class="label">Studies with ChatGPT and Claude</span><h1>Studio</h1></div></header>
    <section class="panel pad stack">
      <h2>Whole-wardrobe overview</h2>
      <p class="small">The cheap first pass. Every piece goes into the written brief with its measurements; photos go on a few labelled sheets. Paste it into ChatGPT, then paste its reply back here.</p>
      <p class="tiny muted">${owned.length} pieces you own · ${owned.filter(p => p.photo).length} with photos</p>
      <button type="button" class="btn primary" data-action="open-overview">Prepare the overview</button>
    </section>
    <section class="panel pad stack">
      <h2>Bring a reply back</h2>
      <p class="small">Paste what ChatGPT or Claude sent. You’ll see what it adds before anything is saved, and pasting it twice adds nothing.</p>
      <button type="button" class="btn" data-action="open-import-reply">Paste a reply</button>
    </section>
    ${studies.length ? `<section class="stack"><h2>Studies</h2><div class="panel list">${studies.map(s => {
      const obs = A.repo.data.observations.filter(o => o.study_id === s.id && !o.deleted && o.review_state === 'unreviewed').length;
      return `<a class="tap" href="#st-${esc(s.study_code)}"><span class="grow"><b class="block">${esc(s.study_code)} · ${s.mode === 'overview' ? 'Whole wardrobe' : 'Focused'}</b>
        <span class="tiny muted">${esc((s.question || '').slice(0, 90))}${(s.question || '').length > 90 ? '…' : ''}</span></span>
        ${obs ? `<span class="pill warn">${obs} to review</span>` : ''}${svg(ICON.next)}</a>`;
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
  await makeFiles(f, sheets.map(s => ({ name: s.name, title: s.title, ids: s.pieces.map(p => p.g.catalogue_id) })), body, f.bodyOnSheet);
};

/** Draws the sheets and gathers body photos for a study, from its snapshot. */
async function makeFiles(f, sheets, body, bodyOnSheet) {
  const garmentByCat = new Map(A.repo.data.garments.map(g => [g.catalogue_id, g]));
  const photoFor = g => mainPhotoOf(g);
  try {
    for (const [i, s] of sheets.entries()) {
      f.progress = `Making sheet ${i + 1} of ${sheets.length}…`;
      if (A.sheet?.kind === 'overview') drawReady();
      const cells = s.ids.map(id => garmentByCat.get(id)).filter(Boolean).map(g => ({ key: photoFor(g)?.object_key, id: g.catalogue_id, name: g.name.length > 30 ? `${g.name.slice(0, 29)}…` : g.name, note: g.status === 'owned' || g.status === 'to_sell' ? '' : g.status === 'wishlist' ? 'not owned' : g.status })).filter(c => c.key);
      const blob = await drawSheet({ title: `${s.name} · ${s.title}`, subtitle: `${f.code} · ${cells.length} pieces · labels are catalogue IDs`, cells, ...LAYOUT.overview });
      f.files.push({ name: `${s.name}_${slug(s.title)}.jpg`, blob, url: URL.createObjectURL(blob) });
    }
    if (body.length && bodyOnSheet) {
      f.progress = 'Making the body sheet…';
      const blob = await drawSheet({ title: 'BODY · body reference', subtitle: `${f.code} · same scale`, cells: body.map(b => ({ key: b.object_key, id: b.ref_id, name: 'Body reference' })), cols: Math.min(3, body.length), box: LAYOUT.body.box });
      f.files.push({ name: 'BODY_sheet.jpg', blob, url: URL.createObjectURL(blob) });
    } else {
      for (const b of body) {
        const blob = await A.repo.getImage(b.object_key);
        f.files.push({ name: `BODY_${b.ref_id}.jpg`, blob, url: URL.createObjectURL(blob) });
      }
    }
    f.stage = 'ready'; f.progress = '';
  } catch {
    f.stage = 'ready'; f.progress = 'Some images couldn’t be made. Check your connection, then use “Make the images again”.';
  }
  if (A.sheet?.kind === 'overview') drawReady();
}
const mainPhotoOf = g => mainPhoto(g.id, A.repo.data.garment_assets, A.repo.data.assets);

function drawReady() {
  const f = A.form;
  const canShare = !A.preview && f.files.length && navigator.canShare?.({ files: f.files.map(x => new File([x.blob], x.name, { type: 'image/jpeg' })) });
  openSheet(`<div class="sheet">${sheetHead(f.code || 'Overview')}
    <div class="sheet-body">
      <ol class="steps">
        <li><b>Copy the brief</b> and paste it into a new ChatGPT chat.
          <div class="row wrap gap8"><button type="button" class="btn primary" data-action="copy-brief">Copy the brief</button></div>
          <details><summary class="small">See the brief</summary><textarea class="brief" readonly rows="10" aria-label="The brief">${esc(f.brief)}</textarea></details></li>
        <li><b>Attach the images</b> to the same message.
          ${f.progress ? `<p class="small" role="status">${esc(f.progress)}</p>` : ''}
          ${f.files.length ? `<div class="sheet-files" data-testid="ov-files">${f.files.map(x => `<a class="sheet-file" href="${x.url}" download="${esc(x.name)}" target="_blank" rel="noopener"><img src="${x.url}" alt="${esc(x.name)}"><span class="tiny">${esc(x.name)}</span></a>`).join('')}</div>` : ''}
          <div class="row wrap gap8">${canShare ? '<button type="button" class="btn" data-action="share-files">Share to ChatGPT…</button>' : ''}
            <button type="button" class="btn" data-action="download-files" ${f.files.length ? '' : 'disabled'}>Download all (.zip)</button></div>
          <p class="tiny muted">Tap an image to save it on its own.</p></li>
        <li><b>When ChatGPT replies,</b> paste the whole reply back here.
          <button type="button" class="btn" data-action="open-import-reply" data-study="${esc(f.code || '')}">Paste the reply</button></li>
      </ol>
    </div></div>`);
}
registerSheet('overview', () => drawOverview());

actions['copy-brief'] = async () => {
  try { await navigator.clipboard.writeText(A.form.brief); toast('Brief copied. Paste it into ChatGPT.'); } catch {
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
  A.form = { stage: 'making', code, brief: s.brief, files: [], progress: 'Making the images…' };
  openChild({ kind: 'overview' }, drawReady);
  const snap = s.snapshot || {};
  const body = (snap.body || []).map(ref => A.repo.data.assets.find(a => a.ref_id === ref)).filter(Boolean);
  makeFiles(A.form, snap.sheets || [], body, snap.bodyOnSheet);
}

/* ---------- Bringing a reply back ---------- */
export function openImportReply(studyCode = '') {
  A.form = { text: '', parsed: null, plan: null, error: '', studyCode };
  openChild({ kind: 'reply' }, drawReply);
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
      <label class="f"><span>The assistant’s whole reply</span><textarea id="replyText" rows="8" data-input="reply-text" placeholder="Paste everything, including the JSON block at the end">${esc(f.text)}</textarea></label>
      <button type="button" class="btn" data-action="reply-check" ${f.text.trim() ? '' : 'disabled'}>Check it</button>
      ${f.error ? `<div class="notice" role="alert">${esc(f.error)}</div>` : ''}
      ${p?.already ? `<div class="notice">This reply was already imported as ${esc(p.already)}. Nothing new to add.</div>` : ''}
      ${p && p.errors.length ? `<div class="notice" role="alert">${p.errors.map(esc).join('<br>')}</div>` : ''}
      ${can ? `<div class="panel pad stack tight" data-testid="reply-preview"><b>${esc(s.code)}${s.study ? ` · for ${esc(s.study)}` : ''} · from ${esc(s.author === 'chatgpt' ? 'ChatGPT' : s.author === 'claude' ? 'Claude' : 'you')}</b>
        <span class="small">Adds ${esc(parts.join(', '))}.</span>
        <span class="tiny muted">Findings arrive as “to review” until you agree. Outfit ideas are concepts, never wears. Suggested changes are a to-do list; nothing about your pieces changes by itself. No piece is ever created from a reply.</span>
        ${p.writes.insert.observations.length ? `<details><summary class="small">Findings</summary><ul class="plain">${p.writes.insert.observations.map(o => `<li>${esc(o.text)} <span class="tiny muted">(${esc(o.evidence_type.replace(/_/g, ' '))})</span></li>`).join('')}</ul></details>` : ''}
        ${p.writes.insert.outfits.length ? `<details><summary class="small">Outfit ideas</summary><ul class="plain">${p.writes.insert.outfits.map(o => `<li><b>${esc(o.look_id)}</b> ${esc(o.name)}: ${esc(p.writes.insert.outfit_items.filter(i => i.outfit_id === o.id).map(i => i.garment_id ? A.repo.data.garments.find(g => g.id === i.garment_id)?.catalogue_id : i.aspirational).join(' + '))}</li>`).join('')}</ul></details>` : ''}
        ${s.limitations?.length ? `<details><summary class="small">What it says it couldn’t judge</summary><ul class="plain">${s.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
      </div>` : ''}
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
actions['reply-import'] = () => {
  const p = A.form.plan;
  if (!p || p.errors.length || p.already) return;
  const code = p.summary.study;
  send(A.repo.apply(p.writes));
  closeSheet();
  if (code) location.hash = `#st-${code}`;
  toast(`Imported ${p.summary.code}`);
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
  return `<header class="topbar"><a class="icon-btn" href="#studio" aria-label="Back to Studio">${svg(ICON.back)}</a>
      <span class="grow label">${esc(s.study_code)} · ${s.mode === 'overview' ? 'Whole wardrobe' : 'Focused'}</span></header>
    <div class="stack tight"><h1 class="detail-title">${s.mode === 'overview' ? 'Whole-wardrobe overview' : esc(s.question || 'Study')}</h1>
      <p class="small muted">${esc(fmtDay(String(s.created_at).slice(0, 10)))} · ${(s.snapshot?.pieces || []).length} pieces · ${handoffs.length ? `${handoffs.length} repl${handoffs.length === 1 ? 'y' : 'ies'}` : 'no reply yet'}</p></div>
    ${s.mode === 'overview' ? `<p class="small">${esc(s.question || '')}</p>` : ''}
    <div class="row wrap gap8"><button type="button" class="btn" data-action="study-files" data-code="${esc(s.study_code)}">Brief and images again</button>
      <button type="button" class="btn primary" data-action="open-import-reply" data-study="${esc(s.study_code)}">Paste a reply</button></div>
    ${obs.length ? `<section class="stack" aria-labelledby="fh"><h2 id="fh">Findings</h2><div class="panel list">${obs.map(o => `<div class="finding">
        <p class="small">${esc(o.text)}</p>
        <div class="row wrap gap6"><span class="pill ${o.review_state === 'unreviewed' ? 'warn' : o.review_state === 'endorsed' ? 'good' : ''}">${STATE[o.review_state]}</span><span class="tiny muted">${esc(o.evidence_type.replace(/_/g, ' '))}${o.attributed_to === 'user' ? ' · says it’s yours' : ''}</span>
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
    ${todo.length ? `<section class="stack" aria-labelledby="th"><h2 id="th">Suggested changes</h2><p class="tiny muted">A to-do list. Make a change on the piece yourself if you agree, then tick it off.</p><div class="panel list">${todo.map(x => `<div class="finding">
        <span class="small">${idLink(x.target)} · ${esc(x.operation.replace(/_/g, ' '))}${x.value ? ` · ${esc(JSON.stringify(x.value).slice(0, 120))}` : ''}</span>${x.evidence ? `<span class="tiny muted">${esc(x.evidence)}</span>` : ''}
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
