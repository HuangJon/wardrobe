/**
 * The full backup: one .zip with every record, every stored photo (named by reference ID) and a
 * manifest with each file's checksum. It lists any photo that couldn't be included, so a missing
 * file is never mistaken for a complete backup. Originals stay on the phone or computer.
 */
import { A, actions } from './state.js';
import { sha256 } from './images.js';
import { esc, svg, openSheet, openChild, sheetHead, sheetBack, registerSheet, today } from './dom.js';
import { makeZip } from '../core/zip.js';
import { APP_VERSION, SCHEMA_VERSION } from '../config/app.js';

const LAST = 'form:lastBackup';
export const lastBackup = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
const noteBackup = when => { try { localStorage.setItem(LAST, when); } catch { /* not remembered */ } };
/** Over a month since the last full backup on this device, with photos to lose. */
export function backupDue(now = Date.now()) {
  if (!A.repo.data.assets.some(a => a.ingestion_state === 'ready' && !a.deleted)) return false;
  const last = Date.parse(lastBackup() || '');
  return !last || now - last > 30 * 86400000;
}

/** Builds the backup; onProgress(done, total) while fetching photos. */
export async function buildBackup(onProgress = () => {}) {
  const d = A.repo.data;
  const photos = d.assets.filter(a => a.ingestion_state === 'ready');
  const files = [], included = [], missing = [];
  let n = 0;
  const got = new Array(photos.length);
  // A few at a time: faster than one by one, without flooding a phone's connection.
  let next = 0;
  const worker = async () => {
    while (next < photos.length) {
      const i = next++, a = photos[i];
      try {
        const bytes = new Uint8Array(await (await A.repo.getImage(a.object_key)).arrayBuffer());
        got[i] = { bytes, sha: await sha256(bytes) };
      } catch { got[i] = null; }
      onProgress(++n, photos.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, photos.length) }, worker));
  photos.forEach((a, i) => {
    const name = `photos/${a.ref_id || a.id}.jpg`, g = got[i];
    if (!g) { missing.push({ ref_id: a.ref_id, id: a.id, reason: 'Couldn’t be fetched' }); return; }
    if (a.viewing_sha256 && g.sha !== a.viewing_sha256) missing.push({ ref_id: a.ref_id, id: a.id, reason: 'The stored file doesn’t match its checksum' });
    files.push({ name, data: g.bytes });
    included.push({ ref_id: a.ref_id, id: a.id, path: name, sha256: g.sha, bytes: g.bytes.length, deleted: a.deleted });
  });
  for (const a of d.assets.filter(x => x.ingestion_state !== 'ready')) missing.push({ ref_id: a.ref_id, id: a.id, reason: a.ingestion_state === 'placeholder' ? 'No file added yet' : 'Upload didn’t finish' });
  const exportedAt = new Date().toISOString();
  const manifest = {
    app: 'FORM', kind: 'full-backup', schema_version: SCHEMA_VERSION, app_version: APP_VERSION, exported_at: exportedAt,
    counts: Object.fromEntries(Object.entries(d).map(([t, rows]) => [t, rows.length])),
    photos: included, missing,
    note: 'Photos are the stored viewing copies (JPEG). Originals are not in the app; they stay on your phone or computer.',
  };
  files.unshift({ name: 'manifest.json', data: JSON.stringify(manifest, null, 1) }, { name: 'records.json', data: JSON.stringify({ schema_version: SCHEMA_VERSION, tables: d }, null, 1) });
  return { zip: makeZip(files), manifest, exportedAt };
}
export const markBackedUp = when => noteBackup(when);

/* ---------- Backing up in the background ---------- */
/**
 * The backup runs while you carry on: a small pill shows how far it's got on every screen, and a
 * popup says when it's ready, with the button that saves the file (a tap, so phones allow the save).
 */
let job = null; // { done, total, state: 'running'|'ready'|'failed', file, manifest, exportedAt }
export const backupJob = () => job;

function pill() {
  let el = document.getElementById('jobPill');
  if (!job || job.state !== 'running') { el?.remove(); return; }
  if (!el) {
    el = Object.assign(document.createElement('div'), { id: 'jobPill', className: 'job-pill' });
    el.setAttribute('role', 'status');
    el.dataset.testid = 'backup-pill';
    document.body.appendChild(el);
  }
  el.textContent = job.total ? `Backing up: ${job.done} of ${job.total} photos` : 'Backing up…';
}

export async function startBackup() {
  if (job?.state === 'running') return;
  job = { done: 0, total: 0, state: 'running' };
  pill();
  A.redraw?.();
  try {
    const { zip, manifest, exportedAt } = await buildBackup((done, total) => { job.done = done; job.total = total; pill(); });
    job = { ...job, state: 'ready', file: new Blob([zip], { type: 'application/zip' }), name: `form-backup-${today()}.zip`, manifest, exportedAt };
  } catch {
    job = { ...job, state: 'failed' };
  }
  pill();
  A.redraw?.();
  openChild({ kind: 'backup-done' }, drawDone);
}

function drawDone() {
  if (!job) return;
  const m = job.manifest;
  openSheet(`<div class="sheet">${sheetHead(job.state === 'ready' ? 'Your backup is ready' : 'The backup didn’t finish')}
    <div class="sheet-body stack" data-testid="backup-done">
      ${job.state === 'ready' ? `<p>${m.photos.length} photo${m.photos.length === 1 ? '' : 's'} and every record, in one file: <b>${esc(job.name)}</b> (${esc((job.file.size / 1048576).toFixed(1))} MB).</p>
        ${m.missing.length ? `<p class="small nudge">${m.missing.length} photo${m.missing.length === 1 ? '' : 's'} couldn’t be included; the file lists ${m.missing.length === 1 ? 'it' : 'them'} so nothing goes missing unnoticed.</p>` : '<p class="small muted">Every stored photo is in it, each with a checksum.</p>'}
        <p class="small muted">Save it, then put it in Google Drive.</p>`
        : '<p class="small">Check your connection and try again. Nothing was changed.</p>'}
    </div>
    <div class="sheet-foot">${job.state === 'ready' ? `<button type="button" class="btn primary block" data-action="backup-save" data-testid="backup-save">${svg('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>')} Save ${esc(job.name)}</button>`
      : '<button type="button" class="btn primary block" data-action="backup-zip">Try again</button>'}</div>
  </div>`);
}
registerSheet('backup-done', drawDone);
actions['backup-save'] = () => {
  if (!job?.file) return;
  const url = URL.createObjectURL(job.file);
  const a = Object.assign(document.createElement('a'), { href: url, download: job.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  markBackedUp(job.exportedAt);
  job = null;
  sheetBack();
  A.redraw?.();
};
