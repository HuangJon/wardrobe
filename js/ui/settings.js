/** Settings: units, importing, exporting everything, and signing out. */
import { A, actions, changes } from './state.js';
import { esc, svg, ICON, downloadFile, today, toast, failed, openSheet, openChild, sheetHead, registerSheet } from './dom.js';
import { unit, setUnit, setActivitySeen } from './prefs.js';
import { openImport } from './import.js';
import { APP_VERSION, SCHEMA_VERSION } from '../config/app.js';
import { exampleData } from '../data/example.js';
import { lastBackup, startBackup, backupJob } from './backup.js';
import { pickPhotos, fetchable, byHand } from './photos.js';
import { photoImg } from './images.js';
import { PHOTO, storageUsed, storageLevel, fmtBytes, nextRefId } from '../core/photos.js';
import { auditBrief, auditCsv, auditPieces } from '../core/audit.js';
import { brandList } from '../core/closet.js';
import { GROUPS, groupOf } from '../core/ids.js';
import { openResearch } from './intake.js';
import { recentActivity, undoWrites } from '../core/activity.js';
import { SUPABASE_URL } from '../config/supabase.js';
import { approvedRefs, APPROVED_ROLES } from '../core/attempts.js';

/**
 * The work done with ChatGPT and Claude, shown in Studio: bringing things in (the one door for
 * replies, zips and tables), then the audit, the body reference and product photos.
 */
export function bringInSection() {
  const d = A.repo.data;
  return `<section class="panel pad stack" data-testid="bring-in-section">
      <h2>Bring things in</h2>
      <p class="small">Everything ChatGPT or Claude sends back comes in here: a .zip, a .md file, tables, photos named by ID, or a pasted reply. You see where each thing goes before anything is saved, and bringing the same thing in twice adds nothing.</p>
      <button type="button" class="btn primary" data-action="bring-in" data-testid="settings-bring-in">${svg(ICON.upload)} Bring things in</button>
      <details class="more-imports"><summary class="small">Or one table at a time</summary>
      <div class="row wrap gap8"><button type="button" class="btn" data-action="open-import" data-kind="catalogue">${svg(ICON.upload)} Import catalogue</button>
        <button type="button" class="btn" data-action="open-import" data-kind="measurements" ${d.garments.length ? '' : 'disabled'}>${svg(ICON.ruler)} Import measurements</button>
        <button type="button" class="btn" data-action="open-import" data-kind="references" ${d.garments.length ? '' : 'disabled'}>${svg(ICON.upload)} Import photo links</button></div>
      ${d.garments.length ? '' : '<p class="tiny muted">Measurements and photo links attach to pieces, so they need the catalogue first.</p>'}</details>
    </section>`;
}
export function studioTools() {
  const d = A.repo.data;
  return `<section class="panel pad stack" aria-labelledby="au">
      <h2 id="au">Check everything with ChatGPT</h2>
      <p class="small">Every piece in one table, with a message asking ChatGPT to look for duplicates, values that look wrong, missing facts and sizes, and better photos of the exact item. Its fixes come back here to check, or to Claude.</p>
      <button type="button" class="btn" data-action="audit-open" ${d.garments.length ? '' : 'disabled'} data-testid="audit-open">Export for an audit</button>
    </section>
    ${body()}
    ${approvedList()}
    ${productPhotos()}`;
}
/** The photos and renders you've approved as references: what studies send as they are. */
function approvedList() {
  const list = approvedRefs(A.repo.data);
  return `<section class="panel pad stack" aria-labelledby="apr" data-testid="approved-list">
    <h2 id="apr">Approved references</h2>
    ${list.length ? `<div class="thumbs">${list.map(a => `<button type="button" class="thumb" data-action="open-photo" data-id="${a.id}">${photoImg(a.thumb_key, a.approved_label)}<span class="thumb-cap">${esc(a.approved_label)} · ${esc(APPROVED_ROLES[a.approved_role] || 'Primary')}</span></button>`).join('')}</div>
      <p class="tiny muted">Locked: they can’t be deleted or replaced until you unapprove them. Studies say to use them as they are.</p>`
      : '<p class="small muted">None yet. Open a photo or render you’ve accepted, like your body photo, and choose “Approve as a reference”.</p>'}
  </section>`;
}

export function settingsScreen() {
  const u = unit();
  const d = A.repo.data;
  return `<header class="screen-head"><div><span class="label">${esc(A.user?.email || '')}</span><h1>Settings</h1></div></header>
    <section class="panel pad stack">
      <h2>Units</h2>
      <div class="seg" role="group" aria-label="Units"><button type="button" data-action="unit" data-u="in" aria-pressed="${u === 'in'}">Inches</button><button type="button" data-action="unit" data-u="cm" aria-pressed="${u === 'cm'}">Centimetres</button></div>
      <p class="tiny muted">How lengths show on this device. Everything is stored the same way, so switching changes nothing saved.</p>
    </section>
    ${connector()}
    ${storage()}
    <section class="panel pad stack" aria-labelledby="bk">
      <h2 id="bk">Back up everything</h2>
      <p class="small">One .zip with every record, every stored photo named by its reference ID, and a checksum for each. Save it to Google Drive. Your free database keeps no backups of its own, so this is the backup.</p>
      <p class="tiny ${lastBackup() ? 'muted' : 'nudge'}">${lastBackup() ? `Last full backup from this device: ${esc(lastBackup().slice(0, 10))}` : 'No full backup from this device yet.'}</p>
      <div class="row wrap gap8"><button type="button" class="btn primary" data-action="backup-zip" ${backupJob()?.state === 'running' ? 'disabled' : ''}>${backupJob()?.state === 'running' ? 'Backing up…' : 'Download full backup (.zip)'}</button>
        <button type="button" class="btn" data-action="export-json">Records only (.json)</button></div>
      <p class="tiny muted" id="backupProgress">${backupJob()?.state === 'running' ? 'It carries on while you use the rest of the app; a popup tells you when it’s ready.' : 'It runs in the background; a popup tells you when it’s ready to save.'}</p>
    </section>
    <section class="panel pad stack" aria-labelledby="rs">
      <h2 id="rs">Restore from a backup</h2>
      <p class="small">Choose a full backup .zip. You’ll see what it would add before anything is saved. Nothing already here is changed or removed.</p>
      <button type="button" class="btn" data-action="restore-pick">${svg(ICON.upload)} Choose a backup</button>
    </section>
    ${A.preview ? `<section class="panel pad stack"><h2>Preview</h2><p class="small">This preview uses made-up pieces and keeps changes on this device only.</p><div class="row wrap gap8"><button type="button" class="btn" data-action="preview-reset">Start over with the example pieces</button><button type="button" class="btn" data-action="preview-empty">Start empty, to try my own files</button></div></section>`
      : '<button type="button" class="btn" data-action="sign-out">Sign out</button>'}
    <p class="tiny muted center">Version ${esc(APP_VERSION)}</p>`;
}

actions['open-import'] = el => openImport(el.dataset.kind);
actions['export-json'] = () => {
  const d = A.repo.data;
  const file = { app: 'FORM', schema_version: SCHEMA_VERSION, app_version: APP_VERSION, exported_at: new Date().toISOString(), tables: d };
  downloadFile(`form-backup-${today()}.json`, JSON.stringify(file, null, 1), 'application/json');
};
actions['preview-empty'] = () => { try { localStorage.setItem('form:previewEmpty', '1'); } catch { /* not remembered */ } A.backend.reset(null); A.repo.load(); location.hash = '#settings'; toast('Empty. Import your catalogue to try it; it stays on this device.'); };
actions['preview-reset'] = () => { try { localStorage.removeItem('form:previewEmpty'); } catch { /* not remembered */ } A.backend.reset(exampleData({ samplePhotos: !navigator.webdriver })); A.repo.load(); location.hash = '#closet'; toast('Back to the example pieces'); };
actions['sign-out'] = async () => {
  try { await A.repo.auth.signOut(); } finally {
    // A fresh page drops every private record and photo held in memory.
    location.replace(location.pathname);
  }
};

function body() {
  const shots = A.repo.data.assets.filter(a => a.type === 'body' && !a.deleted && a.ingestion_state === 'ready');
  return `<section class="panel pad stack" aria-labelledby="bh">
    <h2 id="bh">Body reference</h2>
    <p class="small">Photos of you for studies: front, side, three-quarter and back, same distance and light. Open one and tick “Use as the body for renders” to make it the editing canvas (BODY-01); a sheet of all four views works well.</p>
    ${shots.length ? `<div class="thumbs">${shots.map(a => `<button type="button" class="thumb" data-action="open-photo" data-id="${a.id}">${photoImg(a.thumb_key, `${a.ref_id} body reference`)}<span class="thumb-cap">${esc(a.ref_id)}${a.canvas ? ' · canvas' : ''}</span></button>`).join('')}</div>` : ''}
    ${pickPhotos({ label: 'Add body photos' })}
    <p class="tiny muted">Choose “Body reference” as the kind of photo.</p>
  </section>`;
}
/** Claude's connector: the address to add in Claude, and every change made through it, with Undo. */
function connector() {
  const list = recentActivity(A.repo.data.activity || [], 30);
  // Looking here counts as having seen them, so the Closet stops listing them as new.
  setActivitySeen(list.map(x => String(x.created_at || '')).sort().pop());
  const address = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/mcp` : '';
  return `<section class="panel pad stack" aria-labelledby="cc">
    <h2 id="cc">Claude</h2>
    <p class="small">Connect Claude to your wardrobe so it can look things up, add measurements and product details, add photo links and save looks. It can take a wrong entry off a piece, but never erases anything: every change shows below, where you can undo it.</p>
    ${A.preview ? '<p class="tiny muted">In the real app, this shows the address to add in Claude → Settings → Connectors → Add custom connector.</p>'
      : `<div class="row gap8"><input id="mcpAddress" class="grow" readonly value="${esc(address)}" aria-label="Connector address"><button type="button" class="btn small" data-action="copy-mcp">Copy</button></div>
         <p class="tiny muted">In Claude: Settings → Connectors → Add custom connector, paste this, then sign in and allow it here.</p>`}
    <div class="stack tight" data-testid="activity"><span class="flabel">Changes from Claude</span>
      ${list.length ? list.map(a => `<div class="ref-row"><span class="grow small">${esc(a.summary)}<span class="tiny muted block">${esc(a.created_at ? new Date(a.created_at).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')}${a.undone ? ' · undone' : ''}</span></span>
        ${a.undone ? '' : `<button type="button" class="btn small" data-action="undo-activity" data-id="${a.id}">Undo</button>`}</div>`).join('') : '<p class="tiny muted">Nothing yet.</p>'}</div>
  </section>`;
}
actions['copy-mcp'] = async () => { try { await navigator.clipboard.writeText(document.getElementById('mcpAddress').value); toast('Copied'); } catch { document.getElementById('mcpAddress').select(); } };
actions['undo-activity'] = async el => {
  const a = A.repo.data.activity.find(x => x.id === el.dataset.id);
  if (!a || a.undone) return;
  const w = undoWrites(a, A.repo.data);
  try { await A.repo.apply({ insert: w.insert, update: w.update }); toast(w.kept.length ? `Undone. Kept ${w.kept.slice(0, 3).join(', ')}${w.kept.length > 3 ? ` and ${w.kept.length - 3} more` : ''}: changed since` : 'Undone'); } catch { failed('That couldn’t be undone: something it changed has changed again since. Fix it by hand on the piece.'); }
};

/** Product photos imported as links: fetch them all at once, or add a batch named by ID. */
function productPhotos() {
  const waiting = A.repo.data.assets.filter(fetchable), manual = A.repo.data.assets.filter(byHand).length;
  return `<section class="panel pad stack" aria-labelledby="pp">
    <h2 id="pp">Product photos</h2>
    ${waiting.length ? `<p class="small" data-testid="fetch-count">${waiting.length} photo link${waiting.length === 1 ? '' : 's'} waiting. The app fetches them from the shop and stores them like your own photos.</p>
      <button type="button" class="btn" data-action="fetch-all-photos">Review ${waiting.length} photo${waiting.length === 1 ? '' : 's'}</button>` : '<p class="small muted">No photo links the app can fetch. Import photo links, or ask Claude or ChatGPT to find product photos.</p>'}
    ${manual ? `<p class="tiny muted">${manual} other link${manual === 1 ? '' : 's'} from shops that don’t allow it: open each from its piece, save the photo, then add the file.</p>` : ''}
    ${pickPhotos({ label: 'Add photos named by ID', byName: true })}
    <p class="tiny muted">Name each file with its piece’s ID (TR-05_front.jpg) or its reference (REF-0011.jpg).</p>
  </section>`;
}
function storage() {
  const used = storageUsed(A.repo.data.assets), level = storageLevel(used);
  const pct = Math.min(100, Math.round((used / PHOTO.freeBytes) * 100));
  return `<section class="panel pad stack" aria-labelledby="sh">
    <div class="row between"><h2 id="sh">Photo storage</h2><span class="small">${esc(fmtBytes(used))} of 1 GB</span></div>
    <div class="track" role="img" aria-label="${pct}% of free photo storage used"><div class="fill ${level === 'ok' ? '' : 'warn'}" style="width:${Math.max(pct, used ? 1 : 0)}%"></div></div>
    <p class="tiny ${level === 'ok' ? 'muted' : 'nudge'}">${level === 'full' ? 'Nearly full: new photos are paused at 900 MB so the free plan is never exceeded.' : level === 'warn' ? 'Over 750 MB. Back up, then archive older photos soon.' : 'Free up to 1 GB. A warning shows at 750 MB, and new photos pause at 900 MB. Nothing ever upgrades or charges.'}</p>
  </section>`;
}

actions['backup-zip'] = () => startBackup();

/* An audit of part of the wardrobe: by kind, brand, or only pieces still missing something. */
function drawAuditSetup() {
  const f = A.form, d = A.repo.data;
  const base = auditPieces(d, { gapsOnly: f.gapsOnly });
  const ofGroup = auditPieces(d, { group: f.group, gapsOnly: f.gapsOnly });
  const brands = brandList(ofGroup);
  const n = auditPieces(d, f).length;
  openSheet(`<div class="sheet">${sheetHead('Audit with ChatGPT')}
    <div class="sheet-body stack" data-testid="audit-setup">
      <p class="small muted">Smaller tables get a more careful check. One kind at a time works well.</p>
      <div class="stack tight"><span class="flabel">Kind</span><div class="chips" role="group" aria-label="Kind">
        <button type="button" class="chip" data-action="audit-group" data-key="" aria-pressed="${!f.group}">All <span class="count">${base.length}</span></button>
        ${GROUPS.map(gr => { const c = base.filter(g => groupOf(g.category) === gr.key).length; return c ? `<button type="button" class="chip" data-action="audit-group" data-key="${gr.key}" aria-pressed="${f.group === gr.key}">${gr.label} <span class="count">${c}</span></button>` : ''; }).join('')}
      </div></div>
      <label class="f"><span>Brand</span><select id="auditBrand" data-change="audit-brand" data-testid="audit-brand"><option value="">All brands</option>
        ${brands.map(b => `<option value="${esc(b.key)}" ${f.brand === b.key ? 'selected' : ''}>${esc(b.label)} (${b.count})</option>`).join('')}</select></label>
      <label class="check small"><input type="checkbox" data-change="audit-gaps" ${f.gapsOnly ? 'checked' : ''}> Only pieces still missing something</label>
      ${n > 40 ? '<p class="tiny nudge">Over 40 pieces: ChatGPT tends to check long tables less carefully.</p>' : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="audit-make" data-testid="audit-make" ${n ? '' : 'disabled'}>${n ? `Make the message for ${n} piece${n === 1 ? '' : 's'}` : 'No pieces match'}</button></div>
  </div>`);
}
registerSheet('audit-setup', drawAuditSetup);
actions['audit-open'] = () => openChild({ kind: 'audit-setup' }, drawAuditSetup, { group: '', brand: '', gapsOnly: false });
actions['audit-group'] = el => { A.form.group = el.dataset.key; A.form.brand = ''; drawAuditSetup(); };
changes['audit-brand'] = el => { A.form.brand = el.value; drawAuditSetup(); };
changes['audit-gaps'] = el => { A.form.gapsOnly = el.checked; drawAuditSetup(); };
actions['audit-make'] = () => {
  const d = A.repo.data, date = today(), filter = { ...A.form };
  const n = auditPieces(d, filter).length;
  const brand = filter.brand && brandList(auditPieces(d, filter)).find(b => b.key === filter.brand)?.label;
  const kind = filter.group && GROUPS.find(g => g.key === filter.group).label.toLowerCase();
  const scope = [kind, brand && `from ${brand}`, filter.gapsOnly && 'still missing something'].filter(Boolean);
  const scopeText = scope.length ? `just my ${[kind || 'pieces', brand && `from ${brand}`, filter.gapsOnly && 'that are still missing something'].filter(Boolean).join(' ')}` : '';
  const slug = [filter.group, filter.brand && filter.brand.replace(/[^a-z0-9]+/g, '-')].filter(Boolean).join('-');
  openResearch({ title: 'Audit with ChatGPT', covers: `It has ${n} piece${n === 1 ? '' : 's'} in a table at the end${scope.length ? ` (${scope.join(', ')})` : ''}. Check it all pasted.`,
    brief: auditBrief(d, { firstRef: nextRefId(d.assets), today: date, filter, scope: scopeText, fileName: `form-audit-${slug ? `${slug}-` : ''}${date}.md` }), file: { name: `form-audit-${slug ? `${slug}-` : ''}${date}.csv`, text: auditCsv(d, filter) } });
};
