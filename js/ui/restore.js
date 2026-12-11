/** Restore from a full backup: a dry run first, then add only what's missing. Nothing here is changed. */
import { A, actions, changes, render } from './state.js';
import { esc, openChild, openSheet, sheetHead, closeSheet, failed, toast, registerSheet } from './dom.js';
import { readZip, crcOk, planRestore } from '../core/restore.js';
import { photoKeys } from '../core/photos.js';
import { preparePhoto, sha256, rememberPhoto } from './images.js';
import { chooseFiles } from './drop.js';

const dec = new TextDecoder();
const NAMES = {
  garments: 'Pieces', measurements: 'Measurements', alterations: 'Alterations', assets: 'Photos', garment_assets: 'Photo links',
  outfits: 'Outfits', outfit_items: 'Outfit pieces', wear_events: 'Days worn', wear_event_garments: 'Pieces worn',
  studies: 'Studies', study_references: 'Study photos', handoffs: 'Replies', study_variants: 'Variants', observations: 'Findings',
  suggestions: 'Suggested changes', evaluations: 'Scores', asset_links: 'Other photo links',
};

actions['restore-pick'] = () => { const el = document.getElementById('restoreInput'); el.value = ''; chooseFiles(el); };

async function bytesOf(entry) {
  if (entry.method === 0) return entry.data;
  if (entry.method === 8 && typeof DecompressionStream === 'function') {
    return new Uint8Array(await new Response(new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  throw Object.assign(new Error('method'), { reason: 'This .zip was repacked in a way the app can’t read. Use the original file.' });
}

changes['restore-picked'] = async el => {
  const file = el.files?.[0];
  el.value = '';
  if (!file) return;
  A.form = { stage: 'reading', name: file.name, plan: null, error: '', files: new Map() };
  openChild({ kind: 'restore' }, draw);
  try {
    const entries = readZip(new Uint8Array(await file.arrayBuffer()));
    const byName = new Map(entries.map(e => [e.name, e]));
    const json = async name => { const e = byName.get(name); if (!e) return null; return JSON.parse(dec.decode(await bytesOf(e))); };
    const manifest = await json('manifest.json'), records = await json('records.json');
    const photos = new Map();
    for (const p of manifest?.photos || []) {
      const e = byName.get(p.path);
      if (!e) continue;
      try {
        const bytes = await bytesOf(e);
        const ok = (e.method !== 0 || crcOk(e)) && (await sha256(bytes)) === p.sha256;
        photos.set(p.path, { ok });
        if (ok) A.form.files.set(p.path, bytes);
      } catch { photos.set(p.path, { ok: false }); }
    }
    A.form.photoCheck = { checked: photos.size, bad: [...photos.values()].filter(x => !x.ok).length, listed: (manifest?.photos || []).length };
    A.form.plan = planRestore({ manifest, records }, photos, A.repo.data, id => photoKeys(A.repo.uid(), id));
    A.form.stage = 'planned';
  } catch (e) {
    A.form.stage = 'error';
    A.form.error = e.reason || (e instanceof SyntaxError ? 'The backup’s records are damaged.' : 'The file couldn’t be read.');
  }
  if (A.sheet?.kind === 'restore') draw();
};
registerSheet('restore', () => draw());

function draw() {
  const f = A.form, p = f.plan;
  const adds = p ? Object.values(p.insert).reduce((n, rows) => n + rows.length, 0) : 0;
  const photos = p ? p.uploads.length + p.retries.length : 0;
  const can = p && !p.errors.length && (adds || photos) && f.stage === 'planned';
  const label = can ? `Add ${adds} entr${adds === 1 ? 'y' : 'ies'}${photos ? ` and ${photos} photo${photos === 1 ? '' : 's'}` : ''}` : 'Nothing to add';
  openSheet(`<div class="sheet">${sheetHead('Restore from a backup')}
    <div class="sheet-body">
      <p class="small"><b>${esc(f.name)}</b>${p?.exportedAt ? ` · made ${esc(p.exportedAt.slice(0, 10))}` : ''}</p>
      ${f.stage === 'reading' ? '<p class="muted" role="status">Reading the backup and checking every photo…</p>' : ''}
      ${f.stage === 'saving' ? `<p class="muted" role="status">${esc(f.progress || 'Saving…')}</p>` : ''}
      ${f.error ? `<p class="nudge">${esc(f.error)}</p>` : ''}
      ${p?.errors.length ? `<div class="notice">${p.errors.map(e => `<p>${esc(e)}</p>`).join('')}</div>` : ''}
      ${p && !p.errors.length ? `
        <p class="small">This is a preview: nothing is saved yet. Entries already here are left exactly as they are, so running it twice adds nothing the second time.</p>
        <table class="restore-table" data-testid="restore-summary"><thead><tr><th>What</th><th>To add</th><th>Already here</th></tr></thead>
          <tbody>${p.summary.map(s => `<tr><td>${esc(NAMES[s.table] || s.table)}</td><td>${s.add || '–'}</td><td>${s.already + s.differs || '–'}${s.differs ? '*' : ''}</td></tr>`).join('')}</tbody></table>
        ${p.summary.some(s => s.differs) ? '<p class="tiny muted">* Some of these were changed here since the backup. Yours stay as they are now.</p>' : ''}
        <p class="tiny ${f.photoCheck.bad ? 'nudge' : 'muted'}">Photos: ${f.photoCheck.checked - f.photoCheck.bad} of ${f.photoCheck.listed} match their checksum${f.photoCheck.bad ? `; ${f.photoCheck.bad} don’t and come back as “add the file”` : ''}.${p.retries.length ? ` ${p.retries.length} unfinished upload${p.retries.length === 1 ? '' : 's'} here will be finished from the backup.` : ''}</p>
        ${p.skipped.length ? `<details><summary class="small">${p.skipped.length} left out</summary><ul class="tiny">${p.skipped.slice(0, 50).map(s => `<li>${esc(NAMES[s.table] || s.table)}: ${esc(s.why)}</li>`).join('')}</ul></details>` : ''}` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="restore-go" ${can ? '' : 'disabled'}>${esc(label)}</button></div>
  </div>`);
}

/** One photo from the backup → this account's storage, with a fresh thumbnail. */
async function putPhoto(asset, bytes) {
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  const prep = await preparePhoto(new File([blob], `${asset.ref_id}.jpg`, { type: 'image/jpeg' }));
  await A.repo.uploadImage(asset.object_key, blob);
  await A.repo.uploadImage(asset.thumb_key, prep.thumb.blob);
  rememberPhoto(asset.object_key, blob);
  rememberPhoto(asset.thumb_key, prep.thumb.blob);
  const now = A.repo.data.assets.find(a => a.id === asset.id);
  await A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'ready', thumb_sha256: prep.thumb.sha, thumb_bytes: prep.thumb.bytes } }] });
}

actions['restore-go'] = async () => {
  const f = A.form, p = f.plan;
  if (!p || p.errors.length || f.stage !== 'planned') return;
  f.stage = 'saving'; f.progress = 'Adding the entries…'; draw();
  try { if (Object.keys(p.insert).length) await A.repo.apply({ insert: p.insert }); } catch {
    f.stage = 'planned'; draw(); failed('Nothing was added: the restore couldn’t be saved. Check your connection and try again.'); return;
  }
  const jobs = [...p.uploads.map(u => ({ id: u.id, path: u.path })), ...p.retries.map(r => ({ id: r.asset.id, path: r.path }))];
  let broke = 0;
  for (const [i, j] of jobs.entries()) {
    f.progress = `Uploading photo ${i + 1} of ${jobs.length}…`;
    if (A.sheet?.kind === 'restore') draw();
    try { await putPhoto(A.repo.data.assets.find(a => a.id === j.id), f.files.get(j.path)); } catch {
      broke += 1;
      const now = A.repo.data.assets.find(a => a.id === j.id);
      if (now) await A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'failed' } }] }).catch(() => {});
    }
  }
  closeSheet();
  render();
  if (broke) failed(`${broke} photo${broke === 1 ? '' : 's'} didn’t upload. Run the restore again with the same file to finish ${broke === 1 ? 'it' : 'them'}.`);
  else toast(`Restored ${Object.values(p.insert).reduce((n, r) => n + r.length, 0)} entries and ${jobs.length} photos`);
};
