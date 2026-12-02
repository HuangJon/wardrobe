/**
 * The full backup: one .zip with every record, every stored photo (named by reference ID) and a
 * manifest with each file's checksum. It lists any photo that couldn't be included, so a missing
 * file is never mistaken for a complete backup. Originals stay on the phone or computer.
 */
import { A } from './state.js';
import { sha256 } from './images.js';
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
  for (const a of photos) {
    const name = `photos/${a.ref_id || a.id}.jpg`;
    try {
      const bytes = new Uint8Array(await (await A.repo.getImage(a.object_key)).arrayBuffer());
      const sha = await sha256(bytes);
      if (a.viewing_sha256 && sha !== a.viewing_sha256) missing.push({ ref_id: a.ref_id, id: a.id, reason: 'The stored file doesn’t match its checksum' });
      files.push({ name, data: bytes });
      included.push({ ref_id: a.ref_id, id: a.id, path: name, sha256: sha, bytes: bytes.length, deleted: a.deleted });
    } catch {
      missing.push({ ref_id: a.ref_id, id: a.id, reason: 'Couldn’t be fetched' });
    }
    onProgress(++n, photos.length);
  }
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
