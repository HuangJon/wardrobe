/**
 * Work through a list: pick a job (measure, photograph, fill in facts) and a kind of piece, then go
 * one piece at a time with Save and next or Skip. Where you are is remembered on this device, so
 * you can stop and carry on later.
 */
import { A, actions, changes, inputs } from './state.js';
import { esc, openSheet, openChild, sheetHead, closeSheet, failed, toast, today, registerSheet, downloadFile, protect } from './dom.js';
import { TASKS, FACTS, SKIP_REASONS, NOT_NEEDED, researchBrief, researchBlocks, missingFor, measureRows, queueFor, groupCounts, newSession, progress, advance, resumeSession, measurementsFrom } from '../core/intake.js';
import { METHODS, DIMENSIONS, EVIDENCE, methodsFor, readings } from '../core/measure.js';
import { GROUPS, uuid } from '../core/ids.js';
import { mainPhoto } from '../core/photos.js';
import { evidenceFor } from '../core/evidence.js';
import { toMm, fmtLength } from '../core/units.js';
import { unit, setUnit, lastMethod, rememberMethod, loadIntake, saveIntake } from './prefs.js';
import { photoImg, showPhotos } from './images.js';
import { pickPhotos } from './photos.js';
import { openImport } from './import.js';
import { nextRefId } from '../core/photos.js';
import { findingsFrom } from '../core/audit.js';
import { parseCsv } from '../core/csv.js';

const d = () => A.repo.data;
const gById = id => d().garments.find(g => g.id === id);
let session = null;
const keep = () => saveIntake(session);

/* ---------- Choosing the list ---------- */
export function openIntake() {
  session ||= resumeSession(loadIntake(), d());
  closeSheet();
  openChild({ kind: 'intake' }, drawSetup, { task: session && !progress(session).finished ? session.task : 'measure', group: '' });
}
actions['intake-open'] = () => openIntake();

function drawSetup() {
  const f = A.form;
  const groups = groupCounts(d(), f.task);
  if (f.group && !groups.some(g => g.key === f.group)) f.group = '';
  const list = queueFor(d(), f.task, f.group);
  const p = session && progress(session);
  const carry = session && !p.finished && p.left > 0;
  const what = f.group ? GROUPS.find(g => g.key === f.group).label.toLowerCase() : `piece${list.length === 1 ? '' : 's'}`;
  openSheet(`<div class="sheet">${sheetHead('Work through a list')}
    <div class="sheet-body">
      ${carry ? `<div class="notice note-row" data-testid="intake-carry"><span><b>${esc(TASKS[session.task].label)}${session.group ? ` · ${esc(GROUPS.find(g => g.key === session.group)?.label || '')}` : ''}</b><br><span class="small">${p.saved + p.skipped} of ${p.total} done, ${p.left} left</span></span>
        <button type="button" class="btn small primary" data-action="intake-resume">Carry on</button></div>` : ''}
      <div class="seg" role="group" aria-label="Job">${Object.entries(TASKS).map(([k, t]) => `<button type="button" data-action="intake-task" data-key="${k}" aria-pressed="${f.task === k}">${esc(t.label)}</button>`).join('')}</div>
      <p class="small muted">${esc(TASKS[f.task].blurb)}</p>
      ${groups.length ? `<div class="chips wrap" role="group" aria-label="Which pieces">
        <button type="button" class="chip" data-action="intake-group" data-key="" aria-pressed="${!f.group}">All <span class="count">${groups.reduce((n, g) => n + g.count, 0)}</span></button>
        ${groups.map(g => `<button type="button" class="chip" data-action="intake-group" data-key="${g.key}" aria-pressed="${f.group === g.key}">${esc(g.label)} <span class="count">${g.count}</span></button>`).join('')}</div>` : ''}
      ${list.length ? `<div class="intake-list" data-testid="intake-list">${list.slice(0, 40).map(({ g, missing }) => `<div class="intake-item"><span class="tag">${esc(g.catalogue_id)}</span><span class="grow small">${esc(g.name)}<span class="tiny muted block">${esc(missingText(f.task, missing))}</span></span></div>`).join('')}
        ${list.length > 40 ? `<p class="tiny muted">and ${list.length - 40} more</p>` : ''}</div>`
        : `<section class="panel empty"><h2>Nothing ${esc(TASKS[f.task].verb)}</h2><p class="muted">Every piece you own has this covered.</p></section>`}
    ${f.task === 'facts' || f.task === 'measure' ? `<div class="panel pad stack tight"><b>Let ChatGPT look them up</b><span class="small muted">Get a message to paste into ChatGPT for up to ${ASK_MAX} of these pieces. Its reply comes back here as suggestions you check, and nothing you already have is overwritten.</span>
        <button type="button" class="btn small" data-action="research-open" ${researchPieces(f.group).length ? '' : 'disabled'}>Ask ChatGPT about ${Math.min(ASK_MAX, researchPieces(f.group).length)} piece${researchPieces(f.group).length === 1 ? '' : 's'}</button></div>` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="intake-start" ${list.length ? '' : 'disabled'}>${list.length ? `Start: ${list.length} ${esc(what)} ${esc(TASKS[f.task].verb)}` : `Nothing ${esc(TASKS[f.task].verb)}`}</button></div>
  </div>`);
}
registerSheet('intake', drawSetup);

function missingText(task, missing) {
  if (task === 'measure') return `Needs ${missing.map(k => DIMENSIONS[k].toLowerCase()).join(', ')}`;
  if (task === 'photo') return 'No photo of you wearing it';
  return `Needs ${missing.map(k => (k === 'product_code' ? 'product code or link' : FACTS[k].toLowerCase())).join(', ')}`;
}

actions['intake-task'] = el => { A.form.task = el.dataset.key; A.form.group = ''; drawSetup(); };
actions['intake-group'] = el => { A.form.group = el.dataset.key; drawSetup(); };
actions['intake-start'] = () => {
  const list = queueFor(d(), A.form.task, A.form.group);
  if (!list.length) return;
  session = newSession(A.form.task, A.form.group, list.map(x => x.g.id), new Date().toISOString());
  keep();
  openStep();
};
actions['intake-resume'] = () => openStep();
/** Starts a short list straight away, for pieces picked elsewhere (a piece that just arrived). */
export function startIntake(task, ids, start = null) {
  // start: how each piece's form opens (a size chart: listed numbers, every measurement showing).
  session = { ...newSession(task, '', ids, new Date().toISOString()), ...(start ? { start } : {}) };
  keep();
  openStep();
}

/* ---------- One piece at a time ---------- */
function freshForm() {
  return { entries: {}, evidence: 'physical', unit: unit(), measured_on: today(), more: false, facts: {}, problems: [], ...(session?.start || {}) };
}
function openStep() {
  openChild({ kind: 'intake-step' }, drawStep, freshForm());
}

function drawStep() {
  const s = session, p = progress(s);
  if (p.finished) return drawDone();
  const g = gById(s.ids[s.i]);
  if (!g || g.deleted) { session = advance(s, { status: 'skipped', reason: 'gone' }); keep(); return drawStep(); }
  const f = A.form;
  const main = mainPhoto(g.id, d().garment_assets, d().assets);
  const last = p.left <= 1;
  const body = s.task === 'measure' ? measureBody(g) : s.task === 'photo' ? photoBody(g) : factsBody(g);
  const foot = s.task === 'measure' ? measureFoot(last) : s.task === 'photo' ? photoFoot(g, last) : factsFoot(g, last);
  openSheet(`<div class="sheet">${sheetHead(`${TASKS[s.task].label} · ${p.at} of ${p.total}`)}
    <div class="sheet-body">
      <div class="track" role="img" aria-label="${p.saved + p.skipped} of ${p.total} done"><div class="fill" style="width:${Math.round(((p.saved + p.skipped) / p.total) * 100)}%"></div></div>
      <div class="intake-piece" data-testid="intake-piece">
        <div class="intake-pic">${main ? photoImg(main.thumb_key, '') : ''}</div>
        <div class="grow"><span class="tag">${esc(g.catalogue_id)}</span><b class="block">${esc(g.name)}</b><span class="tiny muted">${esc([g.brand, g.size_label, g.colour].filter(Boolean).join(' · '))}</span></div>
      </div>
      ${body}
      ${f.problems.length ? `<div class="notice" role="alert">${f.problems.map(x => `<p class="small">${esc(x)}</p>`).join('')}</div>` : ''}
      <div class="stack tight"><span class="flabel">Or skip this one</span>
        <div class="row wrap gap8">${Object.entries(SKIP_REASONS).map(([k, v]) => `<button type="button" class="btn small" data-action="intake-skip" data-reason="${k}">${esc(k === 'na' ? `${v}, stop asking` : v)}</button>`).join('')}</div></div>
    </div>
    <div class="sheet-foot">${foot}</div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}
registerSheet('intake-step', drawStep);

/* Measure */
// "Other" needs a note saying how, so it's left to the piece's own page.
const startMethod = dim => (methodsFor(dim).includes(lastMethod(dim)) && lastMethod(dim) !== 'other' ? lastMethod(dim) : methodsFor(dim)[0]);
function measureBody(g) {
  const f = A.form;
  const r = readings(d().measurements, g.id);
  const rows = measureRows(g);
  const missing = new Set(missingFor('measure', g, d()));
  const first = rows.filter(x => missing.has(x.dim)), rest = rows.filter(x => !missing.has(x.dim));
  const shown = f.more ? [...first, ...rest] : first;
  const row = x => {
    const e = f.entries[x.dim] ||= { value: '', method: startMethod(x.dim) };
    const had = r[x.dim];
    const was = had ? [had.listed && `Listed ${fmtLength(had.listed.value_mm, f.unit)}`, had.physical && `Mine ${fmtLength(had.physical.value_mm, f.unit)}`].filter(Boolean).join(' · ') : '';
    return `<div class="m-row" data-testid="m-row">
      <div class="row between"><label class="flabel" for="im-${x.dim}">${esc(x.label)}${missing.has(x.dim) ? ' <span class="pill warn">Needed</span>' : ''}</label>${was ? `<span class="tiny muted">${esc(was)}</span>` : ''}</div>
      ${x.how ? `<p class="tiny muted">${esc(x.how)}</p>` : ''}
      <div class="row gap8"><input id="im-${x.dim}" class="m-value" inputmode="decimal" enterkeyhint="next" autocomplete="off" placeholder="${f.unit === 'in' ? 'inches' : 'cm'}" value="${esc(e.value)}" data-input="im-value" data-dim="${x.dim}" aria-label="${esc(x.label)} in ${f.unit === 'in' ? 'inches' : 'centimetres'}">
        <select data-change="im-method" data-dim="${x.dim}" aria-label="How ${esc(x.label.toLowerCase())} was measured">${methodsFor(x.dim).filter(m => m !== 'other').map(m => `<option value="${m}" ${e.method === m ? 'selected' : ''}>${esc(METHODS[m])}</option>`).join('')}</select></div>
    </div>`;
  };
  return `<div class="row between wrap gap8">
      <div class="seg mini" role="group" aria-label="Whose numbers">${Object.entries(EVIDENCE).map(([k, v]) => `<button type="button" data-action="im-evidence" data-v="${k}" aria-pressed="${f.evidence === k}">${esc(v)}</button>`).join('')}</div>
      <div class="seg mini" role="group" aria-label="Unit"><button type="button" data-action="im-unit" data-v="in" aria-pressed="${f.unit === 'in'}">in</button><button type="button" data-action="im-unit" data-v="cm" aria-pressed="${f.unit === 'cm'}">cm</button></div></div>
    ${f.evidence === 'listed' ? `<label class="f"><span>From (optional)</span><input id="imSource" maxlength="200" value="${esc(f.source || '')}" data-input="im-source" placeholder="Brand size chart, shop listing"></label>` : ''}
    <div class="stack" data-testid="m-rows">${shown.map(row).join('')}</div>
    ${rest.length ? `<button type="button" class="btn small" data-action="im-more">${f.more ? 'Only the needed ones' : `Show ${rest.length} more (optional)`}</button>` : ''}
    ${f.evidence === 'physical' ? `<label class="f"><span>Measured on</span><input type="date" id="imDate" max="${today()}" value="${esc(f.measured_on)}" data-input="im-date"></label>` : ''}`;
}
const typed = () => Object.values(A.form.entries).filter(e => String(e.value).trim()).length;
function measureFoot(last) {
  const n = typed();
  return `<button type="button" class="btn primary" data-action="im-save" ${n ? '' : 'disabled'} id="imSave">${n ? `Save ${n} and ${last ? 'finish' : 'next'}` : 'Type a measurement, or skip'}</button>`;
}
const refreshFoot = () => { const b = document.getElementById('imSave'); if (b) b.outerHTML = measureFoot(progress(session).left <= 1); };
inputs['im-value'] = el => { A.form.entries[el.dataset.dim].value = el.value; refreshFoot(); };
inputs['im-source'] = el => { A.form.source = el.value; };
inputs['im-date'] = el => { A.form.measured_on = el.value; };
changes['im-method'] = el => { A.form.entries[el.dataset.dim].method = el.value; };
actions['im-evidence'] = el => { A.form.evidence = el.dataset.v; drawStep(); };
actions['im-unit'] = el => { A.form.unit = el.dataset.v; setUnit(el.dataset.v); drawStep(); };
actions['im-more'] = () => { A.form.more = !A.form.more; drawStep(); };
actions['im-save'] = async () => {
  const f = A.form, g = gById(session.ids[session.i]);
  const { rows, problems } = measurementsFrom(f.entries, {
    unit: f.unit, evidence: f.evidence, measured_on: f.evidence === 'physical' ? f.measured_on : null, toMm,
    methodOk: (dim, m) => methodsFor(dim).includes(m) && m !== 'other',
  });
  f.problems = problems;
  if (f.problems.length || !rows.length) { drawStep(); return; }
  for (const r of rows) { r.source = f.evidence === 'listed' ? (f.source || '').trim() || null : null; rememberMethod(r.dimension, r.method); }
  try { await A.repo.apply({ insert: { measurements: rows.map(r => ({ id: uuid(), garment_id: g.id, ...r })) } }); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
  next({ status: 'saved', n: rows.length }, `${g.catalogue_id}: ${rows.length} measurement${rows.length === 1 ? '' : 's'} saved`);
};

/* Photograph */
function photoBody(g) {
  const e = evidenceFor(g, d());
  const ready = d().garment_assets.filter(l => l.garment_id === g.id && !l.deleted).map(l => d().assets.find(a => a.id === l.asset_id)).filter(a => a && !a.deleted && a.ingestion_state === 'ready');
  return `<div class="ev-row three">${[['On me', e.fit, '1–2'], ['Product', e.product, '2–3'], ['Model', e.model, '1–2']].map(([k, n, aim]) => `<div class="ev ${n ? 'ok' : ''}"><b>${n}</b><span>${k}</span><span class="tiny muted">aim ${aim}</span></div>`).join('')}</div>
    ${ready.length ? `<div class="row gap8 scroll-x">${ready.slice(0, 8).map(a => `<div class="strip-pic">${photoImg(a.thumb_key, a.ref_id || '')}</div>`).join('')}</div>` : ''}
    <p class="small muted">Front and side, standing relaxed, arms down. An existing selfie that shows the fit is fine too.</p>
    <div class="row wrap gap8">${pickPhotos({ garmentId: g.id, view: 'fit', label: e.fit ? 'Add more of me in it' : 'Add photos of me in it', cls: 'btn' })}
      ${pickPhotos({ garmentId: g.id, view: 'front', label: 'Product or detail photos', cls: 'btn small' })}</div>`;
}
function photoFoot(g, last) {
  const has = evidenceFor(g, d()).fit > 0;
  return `<button type="button" class="btn primary" data-action="ip-next" ${has ? '' : 'disabled'}>${has ? (last ? 'Done, finish' : 'Done, next piece') : 'Add a photo of you in it, or skip'}</button>`;
}
actions['ip-next'] = () => { const g = gById(session.ids[session.i]); next({ status: 'saved' }, `${g.catalogue_id} photographed`); };

/* Fill in facts */
function factsBody(g) {
  const f = A.form;
  const missing = missingFor('facts', g, d());
  const keys = missing.flatMap(k => (k === 'product_code' ? ['product_code', 'product_url'] : [k]));
  return `<div class="stack">${keys.map(k => `<label class="f"><span>${esc(FACTS[k])}</span><input id="if-${k}" maxlength="${k === 'product_url' ? 2000 : k === 'materials' ? 500 : 120}" ${k === 'product_url' ? 'inputmode="url" type="url"' : ''} value="${esc(f.facts[k] ?? '')}" data-input="if-fact" data-k="${k}" placeholder="${esc(PLACEHOLDER[k] || '')}"></label>`).join('')}</div>
    <p class="tiny muted">Leave a box empty if you don’t know. Claude can look these up for you through the connector.</p>`;
}
const PLACEHOLDER = { materials: 'Shell: 100% Cotton / Lining: 100% Cotton', product_url: 'https://…', size_label: 'As printed on the label' };
const factFields = () => Object.fromEntries(Object.entries(A.form.facts).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
function factsFoot(g, last) {
  const n = Object.keys(factFields()).length;
  return `<button type="button" class="btn primary" data-action="if-save" id="ifSave" ${n ? '' : 'disabled'}>${n ? `Save ${n} and ${last ? 'finish' : 'next'}` : 'Fill in something, or skip'}</button>`;
}
inputs['if-fact'] = el => { A.form.facts[el.dataset.k] = el.value; const b = document.getElementById('ifSave'); if (b) b.outerHTML = factsFoot(null, progress(session).left <= 1); };
actions['if-save'] = async () => {
  const g = gById(session.ids[session.i]), fields = factFields();
  if (fields.product_url && !/^https?:\/\/\S+$/i.test(fields.product_url)) { A.form.problems = ['The product link should start with https://']; drawStep(); return; }
  try { await A.repo.apply({ update: [{ table: 'garments', id: g.id, revision: g.revision, fields }] }); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
  next({ status: 'saved', n: Object.keys(fields).length }, `${g.catalogue_id} updated`);
};

/* Moving on */
function next(outcome, message) {
  session = advance(session, outcome);
  keep();
  A.form = freshForm();
  drawStep();
  if (message) toast(message);
}
actions['intake-skip'] = async el => {
  const g = gById(session.ids[session.i]), task = session.task;
  if (el.dataset.reason === 'na') {
    // Remembered on the piece, so it stops coming back in lists; "Put back" on its page undoes it.
    try { await A.repo.apply({ update: [{ table: 'garments', id: g.id, revision: g.revision, fields: { not_needed: [...new Set([...(g.not_needed || []), task])] } }] }); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
    next({ status: 'skipped', reason: 'na' }, `${g.catalogue_id}: won’t ask for ${NOT_NEEDED[task]} again. Undo from its page.`);
    return;
  }
  next({ status: 'skipped', reason: el.dataset.reason }, `${g.catalogue_id} skipped: ${SKIP_REASONS[el.dataset.reason]}`);
};

function drawDone() {
  const p = progress(session);
  const skipped = session.ids.filter(id => session.done[id]?.status === 'skipped' && session.done[id].reason !== 'gone').map(id => ({ g: gById(id), reason: session.done[id].reason })).filter(x => x.g);
  openSheet(`<div class="sheet">${sheetHead('List done')}
    <div class="sheet-body" data-testid="intake-done">
      <section class="panel pad stack"><h2>${p.saved} saved${p.skipped ? `, ${p.skipped} skipped` : ''}</h2>
        <p class="small muted">${esc(TASKS[session.task].label)}${session.group ? ` · ${esc(GROUPS.find(g => g.key === session.group)?.label || '')}` : ''}</p></section>
      ${skipped.length ? `<div class="intake-list"><span class="flabel">Skipped · tap one to open it</span>${skipped.map(({ g, reason }) => `<button type="button" class="intake-item intake-skipped" data-action="intake-goto" data-id="${esc(g.catalogue_id)}"><span class="tag">${esc(g.catalogue_id)}</span><span class="grow small">${esc(g.name)}</span><span class="pill">${esc(SKIP_REASONS[reason] || 'Skipped')}</span></button>`).join('')}</div>` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="intake-again">Pick another list</button></div>
  </div>`);
}
actions['intake-again'] = () => { session = null; saveIntake(null); openIntake(); };
actions['intake-goto'] = el => { closeSheet(); location.hash = `#g-${el.dataset.id}`; };


/* ---------- Asking ChatGPT to look things up ---------- */
const ASK_MAX = 15;
/** Pieces missing facts or measurements in the chosen group, in ID order. */
function researchPieces(group) {
  const ids = new Set([...queueFor(d(), 'facts', group), ...queueFor(d(), 'measure', group)].map(x => x.g.id));
  return d().garments.filter(g => ids.has(g.id)).sort((a, b) => a.catalogue_id.localeCompare(b.catalogue_id, 'en', { numeric: true }));
}
/** A pasted reply counts as unsaved until every block in it has been checked and saved. */
const researchDirty = f => Boolean(f.reply.trim()) && !(f.blocks?.length && f.blocks.every((b, i) => f.done[i]));
actions['research-open'] = () => {
  const pieces = researchPieces(A.form.group).slice(0, ASK_MAX);
  const brief = researchBrief(pieces, d(), { firstRef: nextRefId(d().assets), fileName: `form-research-${today()}.md` });
  openChild({ kind: 'research' }, drawResearch, protect({ brief, count: pieces.length, reply: '', blocks: null, done: {} }, { isDirty: researchDirty }));
};
/**
 * The same ask-and-paste-back popup for any message: title, what it covers, and an optional file
 * to save alongside (the audit's spreadsheet).
 */
export function openResearch({ brief, title, covers, file = null }) {
  openChild({ kind: 'research' }, drawResearch, protect({ brief, title, covers, file, reply: '', blocks: null, done: {} }, { isDirty: researchDirty }));
}
const BLOCK_NAMES = { catalogue: ['piece', 'facts'], measurements: ['measurement', 'measurements'], references: ['photo link', 'photo links'] };
function drawResearch() {
  const f = A.form;
  const findings = (f.blocks || []).filter(b => b.kind === 'findings').flatMap(b => findingsFrom(b.text, parseCsv));
  const imports = (f.blocks || []).map((b, i) => ({ b, i })).filter(x => x.b.kind !== 'findings');
  openSheet(`<div class="sheet">${sheetHead(f.title || 'Ask ChatGPT')}
    <div class="sheet-body">
      <ol class="steps">
        <li><b>Copy the message</b> and paste it into a new ChatGPT chat. ${f.covers ? esc(f.covers) : `It covers ${f.count} piece${f.count === 1 ? '' : 's'}.`}
          <textarea class="brief" readonly rows="6" aria-label="Message for ChatGPT">${esc(f.brief)}</textarea>
          <div class="row wrap gap8"><button type="button" class="btn" data-action="research-copy">Copy the message</button><a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a>${f.file ? '<button type="button" class="btn" data-action="research-file">Save the table (.csv)</button>' : ''}</div></li>
        <li><b>Bring the answer back.</b> ChatGPT gives you a .md file: download it, then open it here. You’ll check everything before it’s saved.
          <div class="row wrap gap8"><button type="button" class="btn" data-action="bring-in" data-testid="research-file-in">Open the file</button></div>
          <span class="small muted">Or paste its reply:</span>
          <textarea id="researchReply" rows="6" placeholder="Paste the reply" data-input="research-reply" aria-label="ChatGPT’s reply">${esc(f.reply)}</textarea>
          <button type="button" class="btn" data-action="research-read" ${f.reply.trim() ? '' : 'disabled'} id="researchRead">Read the reply</button></li>
      </ol>
      ${findings.length ? `<div class="stack tight" data-testid="findings"><span class="flabel">What it found · ${findings.length}</span>
        ${findings.map(x => `<div class="finding"><span class="small"><b>${esc(x.id || 'General')}</b> ${esc(x.problem)}</span>
          ${x.fix ? `<span class="tiny muted">Fix: ${esc(x.fix)}</span>` : ''}${x.sure ? `<span class="pill ${x.sure === 'high' ? 'warn' : ''}">${esc(x.sure)}</span>` : ''}</div>`).join('')}
        <p class="tiny muted">Nothing here changes on its own. Fix what’s right from each piece, or paste the reply to Claude to apply.</p></div>` : ''}
      ${f.blocks ? (imports.length ? `<div class="stack tight" data-testid="research-blocks"><span class="flabel">Check each part before it’s saved</span>${imports.map(({ b, i }) => `<div class="note-row"><span class="small"><b>${b.rows}</b> ${esc(BLOCK_NAMES[b.kind][b.kind === 'catalogue' ? 0 : b.rows === 1 ? 0 : 1])}${b.kind === 'catalogue' ? `${b.rows === 1 ? '’s' : 's’'} facts` : ''}</span>
          ${f.done[i] ? '<span class="pill good">Saved</span>' : `<button type="button" class="btn small" data-action="research-check" data-i="${i}">Check</button>`}</div>`).join('')}</div>`
        : findings.length ? '' : '<div class="notice">No tables found in that reply. Ask ChatGPT to answer again with the csv blocks from the message.</div>') : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="sheet-back">Done</button></div>
  </div>`);
}
registerSheet('research', drawResearch);
actions['research-file'] = () => downloadFile(A.form.file.name, A.form.file.text);
actions['research-copy'] = async () => {
  try { await navigator.clipboard.writeText(A.form.brief); toast('Copied. Paste it into ChatGPT.'); } catch { document.querySelector('textarea.brief')?.select(); }
};
inputs['research-reply'] = el => { A.form.reply = el.value; const b = document.getElementById('researchRead'); if (b) b.disabled = !el.value.trim(); };
actions['research-read'] = () => { A.form.blocks = researchBlocks(A.form.reply); A.form.done = {}; drawResearch(); };
actions['research-check'] = el => {
  const f = A.form, i = Number(el.dataset.i), b = f.blocks[i];
  openImport(b.kind, { text: b.text, from: 'ChatGPT’s reply', fillOnly: b.kind === 'catalogue', afterApply: () => { f.done[i] = true; drawResearch(); } });
};
