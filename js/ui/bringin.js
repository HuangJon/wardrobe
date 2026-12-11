/**
 * "Bring things in": the one door for anything coming back from ChatGPT or Claude. Pick files (a
 * .zip, tables, photos) or paste a reply; the app says what it found, which of your pieces each
 * thing is, and what it would do. Nothing is saved until you press the button.
 */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, closeSheet, toast, send, failed, registerSheet, protect } from './dom.js';
import { sortParts, pieceRows, matchPieces, planBringIn, likeness } from '../core/bringin.js';
import { readZip } from '../core/restore.js';
import { findingsFrom } from '../core/audit.js';
import { parseCsv } from '../core/csv.js';
import { PREFIXES, GROUPS, uuid } from '../core/ids.js';
import { sameFile, kindWords } from '../core/photos.js';
import { preparePhoto } from './images.js';
import { storeNewPhoto, openFetchReview } from './photos.js';
import { openImportReply } from './studio.js';
import { chooseFiles } from './drop.js';

const dec = new TextDecoder();
const IMAGE = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;
const TEXT = /\.(csv|tsv|json|md|markdown|txt)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' };
const gById = id => A.repo.data.garments.find(g => g.id === id);

export function openBringIn({ text = '' } = {}) {
  openChild({ kind: 'bring-in' }, draw, protect({ stage: 'pick', paste: text, entries: [], sorted: null, rows: [], decisions: {}, error: '', progress: '', result: null }, { isDirty: f => f.stage !== 'done' && (Boolean(f.paste.trim()) || f.entries.length > 0) }));
  if (text) readPaste();
}
actions['bring-in'] = () => openBringIn();

async function unzip(entry) {
  if (entry.method === 0) return entry.data;
  if (entry.method === 8 && typeof DecompressionStream === 'function') {
    return new Uint8Array(await new Response(new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  throw Object.assign(new Error('method'), { reason: 'This .zip was packed in a way the app can’t read. Unzip it and pick the files instead.' });
}
/** Turns picked files (and anything inside a .zip) into entries: text for tables and notes, files for photos. */
async function entriesOf(files) {
  const out = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      for (const e of readZip(new Uint8Array(await f.arrayBuffer()))) {
        if (e.name.endsWith('/')) continue;
        const base = e.name.split('/').pop();
        if (IMAGE.test(base)) { const bytes = await unzip(e); out.push({ name: e.name, file: new File([bytes], base, { type: MIME[base.split('.').pop().toLowerCase()] || 'image/jpeg' }) }); }
        else if (TEXT.test(base)) out.push({ name: e.name, text: dec.decode(await unzip(e)) });
        else out.push({ name: e.name });
      }
    } else if (IMAGE.test(f.name) || /^image\//.test(f.type)) out.push({ name: f.name, file: f });
    else if (TEXT.test(f.name)) out.push({ name: f.name, text: await f.text() });
    else out.push({ name: f.name });
  }
  return out;
}

function prepare(entries) {
  const f = A.form;
  f.entries = entries;
  f.sorted = sortParts(entries);
  f.rows = pieceRows(f.sorted.pieces);
  f.decisions = Object.fromEntries(matchPieces(f.rows, A.repo.data.garments).map(m => [m.key, m]));
  f.stage = 'check';
  draw();
}
changes['bi-files'] = async el => {
  const files = [...(el.files || [])];
  el.value = '';
  if (!files.length) return;
  const f = A.form;
  f.stage = 'reading'; f.error = ''; draw();
  try { prepare([...(await entriesOf(files)), ...(f.paste.trim() ? [{ name: 'Pasted', text: f.paste }] : [])]); }
  catch (e) { f.stage = 'pick'; f.error = e.reason || 'Those files couldn’t be read.'; draw(); }
};
actions['bi-pick'] = () => { const el = document.getElementById('biFile'); if (el) chooseFiles(el); };
inputs['bi-paste'] = el => { A.form.paste = el.value; const b = document.getElementById('biRead'); if (b) b.disabled = !el.value.trim(); };
function readPaste() { prepare([{ name: 'Pasted', text: A.form.paste }]); }
actions['bi-read'] = () => readPaste();
actions['bi-again'] = () => { Object.assign(A.form, { stage: 'pick', entries: [], sorted: null, rows: [], decisions: {}, error: '', result: null }); draw(); };

/* ---------- The check screen ---------- */
const plan = () => planBringIn(A.form.sorted, A.form.rows, A.form.decisions, A.repo.data);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function choicesFor(row, d) {
  const live = A.repo.data.garments.filter(g => !g.deleted);
  const near = live.map(g => ({ g, s: likeness(row, g) })).filter(x => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 5).map(x => x.g);
  const same = row.id && live.find(g => g.catalogue_id === row.id);
  const list = [...new Map([d.target && gById(d.target), same, ...near].filter(Boolean).map(g => [g.id, g])).values()];
  return [...list.map(g => [`g:${g.id}`, `Your ${g.catalogue_id} ${g.name}${[g.size_label, g.colour].filter(Boolean).length ? ` (${[g.size_label, g.colour].filter(Boolean).join(' · ')})` : ''}`]), ['new', 'A new piece'], ['skip', 'Leave it out']];
}
function pieceCard(row, idMap) {
  const d = A.form.decisions[row.key];
  const value = d.decision === 'match' ? `g:${d.target}` : d.decision;
  const pill = d.decision === 'match' ? (d.clash || (row.raw_id && row.id !== gById(d.target)?.catalogue_id) ? `<span class="pill warn">Different ID: your ${esc(gById(d.target).catalogue_id)}</span>` : `<span class="pill good">${esc(gById(d.target).catalogue_id)}</span>`)
    : d.decision === 'new' ? `<span class="pill accent">New${idMap.get(String(row.raw_id || '').trim().toUpperCase()) ? `: ${esc(idMap.get(String(row.raw_id).trim().toUpperCase()))}` : ''}</span>` : '<span class="pill">Left out</span>';
  return `<div class="bi-row" data-testid="bi-row">
    <div class="row between gap8"><span class="small"><b>${esc(row.raw_id || 'No ID')}</b> ${esc(row.name || row.product_name || '')}${row.brand ? ` <span class="muted">· ${esc(row.brand)}</span>` : ''}</span>${pill}</div>
    <span class="tiny muted">${esc(d.why || '')}</span>
    <div class="row gap8"><select id="bi-${esc(row.key)}" data-change="bi-decide" data-key="${esc(row.key)}" aria-label="What ${esc(row.raw_id || row.name)} is">${choicesFor(row, d).map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      ${d.decision === 'new' ? `<select data-change="bi-kind" data-key="${esc(row.key)}" aria-label="Kind of piece">${d.category ? '' : '<option value="">Kind…</option>'}${GROUPS.flatMap(gr => gr.prefixes).map(p => `<option value="${p}" ${d.category === p ? 'selected' : ''}>${esc(PREFIXES[p])}</option>`).join('')}</select>` : ''}</div>
  </div>`;
}
changes['bi-decide'] = el => {
  const d = A.form.decisions[el.dataset.key];
  if (el.value.startsWith('g:')) Object.assign(d, { decision: 'match', target: el.value.slice(2) });
  else Object.assign(d, { decision: el.value, target: null });
  draw();
};
changes['bi-kind'] = el => { A.form.decisions[el.dataset.key].category = el.value; draw(); };

function draw() {
  const f = A.form;
  if (f.stage === 'pick' || f.stage === 'reading') return drawPick();
  if (f.stage === 'done') return drawDone();
  const s = f.sorted, p = plan(), sum = p.summary;
  const findings = s.findings.flatMap(x => findingsFrom(x.text, parseCsv));
  const needKind = f.rows.filter(r => f.decisions[r.key].decision === 'new' && !PREFIXES[f.decisions[r.key].category]);
  const parts = [sum.newPieces.length && `add ${plural(sum.newPieces.length, 'piece')}`, sum.filled.length && `fill in ${plural(sum.filled.length, 'piece')}`, sum.measurements && plural(sum.measurements, 'measurement'),
    sum.links && plural(sum.links, 'photo link'), sum.files && plural(sum.files, 'photo')].filter(Boolean);
  const label = parts.length ? `Bring in: ${parts.join(', ')}` : 'Nothing to bring in';
  const files = p.files;
  const nameOf = id => gById(id)?.catalogue_id || p.writes.insert.garments?.find(g => g.id === id)?.catalogue_id || '?';
  openSheet(`<div class="sheet">${sheetHead('Check before saving')}
    <div class="sheet-body stack" data-testid="bi-check">
      <p class="small muted">From ${esc([...new Set(f.entries.map(e => e.name.split('/')[0]))].slice(0, 3).join(', '))}. Nothing is saved until you press the button. Facts only fill what’s empty; nothing you have is overwritten.</p>
      ${s.study.length ? `<div class="notice note-row"><span>This has a study reply in it.</span><button type="button" class="btn small" data-action="bi-study">Open it in the Studio</button></div>` : ''}
      ${f.rows.length ? `<section class="stack tight"><h3 class="flabel">Pieces · ${f.rows.length}</h3>${f.rows.map(row => pieceCard(row, p.idMap)).join('')}</section>` : ''}
      ${sum.filled.length ? `<details class="bi-more"><summary class="small">Facts filled in on ${plural(sum.filled.length, 'piece')}</summary><ul class="tiny">${sum.filled.map(x => `<li><b>${esc(x.id)}</b> ${esc(x.fields.map(k => k.replace(/_cents$/, '').replace(/_/g, ' ')).join(', '))}</li>`).join('')}</ul></details>` : ''}
      ${files.length ? `<section class="stack tight"><h3 class="flabel">Photos · ${files.length}</h3><div class="bi-files">${files.map((x, i) => `<div class="bi-file" data-testid="bi-file"><img alt="" data-bi-thumb="${i}"><span class="tiny">${x.unplaced ? '<span class="nudge">No piece: name it with an ID, or add it from the piece</span>' : esc(x.garmentIds.map(nameOf).join(' + '))}<br><span class="muted">${esc(kindWords(x.type))}</span></span></div>`).join('')}</div></section>` : ''}
      ${findings.length ? `<details class="bi-more" open data-testid="bi-findings"><summary class="small">Findings to read · ${findings.length}</summary>${findings.map(x => `<div class="finding"><span class="small"><b>${esc(x.id || 'General')}</b> ${esc(x.problem)}</span>${x.fix ? `<span class="tiny muted">Fix: ${esc(x.fix)}</span>` : ''}</div>`).join('')}<p class="tiny muted">Findings don’t change anything on their own.</p></details>` : ''}
      ${s.notes.length ? `<details class="bi-more"><summary class="small">Notes to read · ${s.notes.length}</summary>${s.notes.map(n => `<p class="tiny"><b>${esc(n.name)}</b></p><pre class="bi-note">${esc(n.text.slice(0, 6000))}</pre>`).join('')}</details>` : ''}
      ${sum.kept.length || sum.skipped.length || s.ignored.length ? `<details class="bi-more"><summary class="small">Left as it is · ${sum.kept.length + sum.skipped.length + s.ignored.length}</summary><ul class="tiny">${[...sum.kept, ...sum.skipped, ...s.ignored.map(n => `${n}: not something the app reads`)].map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      ${!f.rows.length && !files.length && !sum.measurements && !sum.links && !findings.length && !s.notes.length && !s.study.length ? '<div class="notice">Nothing the app can read was found. A .zip, a table (pieces, measurements or photos), photos named by ID, or ChatGPT’s whole reply all work.</div>' : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny">${needKind.length ? `Choose what kind of piece ${needKind.map(r => r.raw_id || r.name).join(', ')} ${needKind.length === 1 ? 'is' : 'are'}.` : ''}</p>
      <button type="button" class="btn primary" data-action="bi-save" data-testid="bi-save" ${parts.length && !needKind.length ? '' : 'disabled'}>${esc(label)}</button></div>
  </div>`);
  showThumbs(files);
}
function showThumbs(files) {
  files.forEach((x, i) => {
    const img = document.querySelector(`[data-bi-thumb="${i}"]`);
    if (!img) return;
    x.url ||= URL.createObjectURL(x.entry.file);
    img.src = x.url;
  });
}
function drawPick() {
  const f = A.form;
  openSheet(`<div class="sheet">${sheetHead('Bring things in')}
    <div class="sheet-body stack" data-testid="bi-pick">
      <p class="small">From ChatGPT or Claude: a .zip, tables, photos named by ID, or the whole reply pasted. You’ll see which piece each thing goes to before anything is saved.</p>
      <input type="file" id="biFile" multiple accept=".zip,.csv,.tsv,.json,.md,.txt,image/*" data-change="bi-files" hidden>
      <button type="button" class="btn primary" data-action="bi-pick" ${f.stage === 'reading' ? 'disabled' : ''}>${svg(ICON.upload)} ${f.stage === 'reading' ? 'Reading…' : 'Choose files, or drop them here'}</button>
      <label class="f"><span>Or paste a reply</span><textarea id="biPaste" rows="6" data-input="bi-paste" placeholder="Paste everything, tables and all" data-testid="bi-paste">${esc(f.paste)}</textarea></label>
      <button type="button" class="btn" data-action="bi-read" id="biRead" ${f.paste.trim() ? '' : 'disabled'}>Read what I pasted</button>
      ${f.error ? `<div class="notice" role="alert">${esc(f.error)}</div>` : ''}
    </div></div>`);
}
actions['bi-study'] = () => {
  const text = A.form.sorted.study[0].text;
  openImportReply('', text);
};

/* ---------- Saving ---------- */
/** The writes that undo the data part: added rows marked deleted, filled fields emptied again. */
function inverseOf(writes, before) {
  const update = [];
  for (const [table, list] of Object.entries(writes.insert || {})) for (const r of list) update.push({ table, id: r.id, fields: { deleted: true } });
  for (const u of writes.update || []) {
    const was = (before[u.table] || []).find(r => r.id === u.id);
    if (was) update.push({ table: u.table, id: u.id, fields: Object.fromEntries(Object.keys(u.fields).map(k => [k, was[k] ?? null])) });
  }
  return update;
}
actions['bi-save'] = async () => {
  const f = A.form, p = plan();
  const before = { garments: A.repo.data.garments.map(g => ({ ...g })) };
  f.stage = 'saving';
  const hasData = Object.values(p.writes.insert).some(l => l.length) || p.writes.update.length;
  openSheet(`<div class="sheet">${sheetHead('Bringing it in')}<div class="sheet-body"><p class="small" role="status" id="biProgress">Saving…</p></div></div>`);
  const say = t => { const el = document.getElementById('biProgress'); if (el) el.textContent = t; };
  try { if (hasData) await A.repo.apply(p.writes); }
  catch { f.stage = 'check'; draw(); failed('That didn’t save, so nothing changed. Check your connection and try again.'); return; }
  const undo = inverseOf(p.writes, before);
  let stored = 0; const problems = [];
  const placed = p.files.filter(x => !x.unplaced);
  for (const [i, x] of placed.entries()) {
    say(`Saving photo ${i + 1} of ${placed.length}…`);
    try {
      const prep = await preparePhoto(x.entry.file);
      const dup = sameFile(A.repo.data.assets, prep.sha);
      if (dup) {
        // Already stored once: just link it to any piece it isn't on yet.
        const have = new Set(A.repo.data.garment_assets.filter(l => l.asset_id === dup.id && !l.deleted).map(l => l.garment_id));
        const links = x.garmentIds.filter(id => !have.has(id)).map(gid => ({ id: uuid(), garment_id: gid, asset_id: dup.id, view: x.view, confirmed: true }));
        if (links.length) await A.repo.apply({ insert: { garment_assets: links } });
      } else {
        const a = await storeNewPhoto(prep, { type: x.type === 'product' ? 'product' : x.type, source: 'From a handoff', captured_on: prep.capturedOn || null, garmentIds: x.garmentIds, view: x.view });
        const extra = { ...(x.model_height_mm ? { model_height_mm: x.model_height_mm } : {}), ...(x.size_shown ? { size_shown: x.size_shown } : {}) };
        if (x.type === 'model' && Object.keys(extra).length) await A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: extra }] });
      }
      stored += 1;
    } catch (e) { problems.push(`${x.entry.name.split('/').pop()}: ${e.reason || 'didn’t save'}`); }
  }
  const newLinks = (p.writes.insert.assets || []).map(a => a.id);
  f.result = { summary: p.summary, stored, problems, newLinks, newIds: p.summary.newPieces.map(x => x.id) };
  f.stage = 'done';
  draw();
  render();
  if (hasData) toast('Brought in', () => send(A.repo.apply({ update: undo.map(u => { const r = A.repo.data[u.table].find(x => x.id === u.id); return r && { ...u, revision: r.revision }; }).filter(Boolean) })).then(() => toast('Undone. Photos saved as files stay; delete them from their pieces if you don’t want them.')));
};

function drawDone() {
  const r = A.form.result, s = r.summary;
  openSheet(`<div class="sheet">${sheetHead('Brought in')}
    <div class="sheet-body stack" data-testid="bi-done">
      <ul class="small">
        ${s.newPieces.length ? `<li>Added ${s.newPieces.map(x => `<a href="#g-${esc(x.id)}" data-action="bi-go" data-id="${esc(x.id)}">${esc(x.id)}</a> ${esc(x.name)}`).join(', ')}</li>` : ''}
        ${s.filled.length ? `<li>Filled in ${s.filled.map(x => esc(x.id)).join(', ')}</li>` : ''}
        ${s.measurements ? `<li>${plural(s.measurements, 'measurement')}</li>` : ''}
        ${r.stored ? `<li>${plural(r.stored, 'photo')} saved</li>` : ''}
        ${s.links ? `<li>${plural(s.links, 'photo link')} waiting to review</li>` : ''}
      </ul>
      ${r.problems.length ? `<div class="notice" role="alert">${r.problems.map(esc).join('<br>')}</div>` : ''}
      ${r.newLinks.length ? `<button type="button" class="btn primary" data-action="bi-review">Review the ${plural(r.newLinks.length, 'new photo link')}</button>` : ''}
      <button type="button" class="btn" data-action="bi-again">Bring in something else</button>
    </div>
    <div class="sheet-foot"><button type="button" class="btn" data-action="sheet-back">Done</button></div>
  </div>`);
}
actions['bi-review'] = () => { const ids = A.form.result.newLinks; closeSheet(); openFetchReview(ids); };
actions['bi-go'] = el => { closeSheet(); location.hash = `#g-${el.dataset.id}`; };
registerSheet('bring-in', draw);
