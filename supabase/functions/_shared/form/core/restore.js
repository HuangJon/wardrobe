// Copied from js/core/restore.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Restoring from a full backup: read the .zip, check every photo against its checksum, and plan
 * what would be added. Nothing already here is changed, so running it twice adds nothing the
 * second time. Pure: the screen does the reading, uploading and saving.
 */
import { TABLES, TABLE_NAMES, pick } from '../data/tables.js';
import { SCHEMA_VERSION } from '../config/app.js';
import { crc32 } from './zip.js';

const dec = new TextDecoder();

/** Reads a .zip's entries: [{ name, method, data (still compressed if method 8), crc }]. */
export function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw Object.assign(new Error('not a zip'), { reason: 'This isn’t a .zip file.' });
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = [];
  for (let k = 0; k < count; k += 1) {
    if (v.getUint32(p, true) !== 0x02014b50) throw Object.assign(new Error('bad zip'), { reason: 'The .zip is damaged.' });
    const method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.push({ name, method, crc, data: bytes.subarray(start, start + size) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
/** True when a stored entry's bytes match the checksum the zip recorded. */
export const crcOk = entry => crc32(entry.data) === entry.crc;

/** Links each table has to others, parent first. A row is only added when everything it points at is here. */
export const PARENTS = {
  measurements: { garment_id: 'garments' }, alterations: { garment_id: 'garments' },
  garment_assets: { garment_id: 'garments', asset_id: 'assets' },
  outfits: { handoff_id: 'handoffs' }, outfit_items: { outfit_id: 'outfits', garment_id: 'garments' },
  wear_events: { outfit_id: 'outfits', asset_id: 'assets' }, wear_event_garments: { wear_event_id: 'wear_events', garment_id: 'garments' },
  study_references: { study_id: 'studies', asset_id: 'assets' }, handoffs: { study_id: 'studies' },
  study_variants: { study_id: 'studies', outfit_id: 'outfits' },
  observations: { handoff_id: 'handoffs', study_id: 'studies' }, suggestions: { handoff_id: 'handoffs', study_id: 'studies' },
  evaluations: { outfit_id: 'outfits', variant_id: 'study_variants' },
  asset_links: { asset_id: 'assets', outfit_id: 'outfits', variant_id: 'study_variants', wear_event_id: 'wear_events', study_id: 'studies' },
};
/** Values that must be unique per person. Another row already using one is a clash. */
export const UNIQUE = {
  garments: [['catalogue_id']], assets: [['ref_id']], outfits: [['look_id']], studies: [['study_code']],
  handoffs: [['handoff_code'], ['content_sha256']], study_variants: [['study_id', 'client_id']], suggestions: [['idempotency_key']],
  garment_assets: [['garment_id', 'asset_id']], wear_event_garments: [['wear_event_id', 'garment_id']],
};
const ORDER = ['garments', 'measurements', 'alterations', 'assets', 'garment_assets', 'studies', 'handoffs', 'outfits', 'outfit_items',
  'wear_events', 'wear_event_garments', 'study_references', 'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links', 'activity'];
// Every table the app keeps must be restored; a site test checks ORDER against TABLE_NAMES.
export { ORDER as RESTORE_ORDER };

const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x));
const same = (table, a, b) => TABLES[table].filter(f => !['object_key', 'thumb_key', 'ingestion_state'].includes(f)).every(f => canon(a[f] ?? null) === canon(b[f] ?? null));

/** Looks in an order where a look comes before its variations, so each link points at one already there. */
function basesFirst(rows) {
  const byId = new Map(rows.filter(r => r && typeof r.id === 'string').map(r => [r.id, r]));
  const depth = r => { let n = 0; const seen = new Set(); for (let b = r; b?.variant_of && byId.has(b.variant_of) && !seen.has(b.id); b = byId.get(b.variant_of)) { seen.add(b.id); n += 1; } return n; };
  return rows.map((r, i) => ({ r, i, d: depth(r) })).sort((a, b) => a.d - b.d || a.i - b.i).map(x => x.r);
}

/**
 * Plans a restore. backup: { manifest, records } read from the zip; photos: Map(path → { ok, sha }),
 * where ok is false when the bytes failed their checksum. current: this account's data.
 * keysFor(assetId) gives this account's storage paths.
 * Returns { errors, summary rows per table, insert (change set), uploads, retries, skipped }.
 */
export function planRestore({ manifest, records }, photos, current, keysFor) {
  const errors = [];
  if (!manifest || manifest.app !== 'FORM' || manifest.kind !== 'full-backup') errors.push('This .zip isn’t a FORM full backup.');
  const tables = records?.tables;
  if (!tables || typeof tables !== 'object') errors.push('The backup has no records.');
  if (Number(manifest.schema_version) > SCHEMA_VERSION) errors.push('This backup was made by a newer version of FORM. Update the app first (reload it), then try again.');
  if (errors.length) return { errors, summary: [], insert: {}, uploads: [], retries: [], skipped: [] };
  for (const t of Object.keys(tables)) if (!TABLE_NAMES.includes(t)) errors.push(`The backup has a table this version doesn’t know: ${t}. Update the app first.`);
  if (errors.length) return { errors, summary: [], insert: {}, uploads: [], retries: [], skipped: [] };

  const byPath = new Map((manifest.photos || []).map(p => [p.id, p]));
  const here = Object.fromEntries(TABLE_NAMES.map(t => [t, new Map((current[t] || []).map(r => [r.id, r]))]));
  const added = Object.fromEntries(TABLE_NAMES.map(t => [t, new Set()]));
  const insert = {}, uploads = [], retries = [], skipped = [], summary = [];

  for (const t of ORDER) {
    const rows = t === 'outfits' ? basesFirst(Array.isArray(tables[t]) ? tables[t] : []) : Array.isArray(tables[t]) ? tables[t] : [];
    const s = { table: t, inBackup: rows.length, add: 0, already: 0, differs: 0, skipped: 0 };
    for (const raw of rows) {
      if (!raw || typeof raw.id !== 'string') { s.skipped += 1; skipped.push({ table: t, why: 'A row without an ID' }); continue; }
      const existing = here[t].get(raw.id);
      if (existing) {
        if (same(t, existing, raw)) s.already += 1; else s.differs += 1;
        if (t === 'assets' && existing.ingestion_state !== 'ready' && existing.object_key && byPath.get(raw.id) && photos.get(byPath.get(raw.id).path)?.ok) {
          retries.push({ asset: existing, path: byPath.get(raw.id).path });
        }
        continue;
      }
      const missingParent = Object.entries(PARENTS[t] || {}).find(([f, pt]) => raw[f] && !here[pt].has(raw[f]) && !added[pt].has(raw[f]));
      if (missingParent) { s.skipped += 1; skipped.push({ table: t, id: raw.id, why: `It points at a ${missingParent[1].replace(/s$/, '').replace(/_/g, ' ')} that isn’t restored` }); continue; }
      const clash = (UNIQUE[t] || []).find(keys => [...here[t].values(), ...(insert[t] || [])].some(r => keys.every(k => r[k] != null && r[k] === raw[k])));
      if (clash) { s.skipped += 1; skipped.push({ table: t, id: raw.id, why: `${clash.map(k => raw[k]).join(' / ')} is already used by another entry here` }); continue; }
      let row = pick(t, raw);
      if (t === 'outfits') {
        // A look's cover photo or "variation of" that isn't coming back is let go; the look itself still comes back.
        const has = (pt, id) => here[pt].has(id) || added[pt].has(id);
        if (row.variant_of && !has('outfits', row.variant_of)) { row = { ...row, variant_of: null }; skipped.push({ table: t, id: raw.id, why: `${raw.look_id}: the look it was a variation of isn’t restored, so it’s no longer linked` }); }
        if (row.cover_asset_id && !has('assets', row.cover_asset_id)) row = { ...row, cover_asset_id: null };
      }
      if (t === 'assets') {
        const entry = byPath.get(raw.id), file = entry && photos.get(entry.path);
        if (raw.ingestion_state === 'ready' && file?.ok) {
          row = { ...row, ...keysFor(raw.id), ingestion_state: 'uploading' };
          uploads.push({ id: raw.id, path: entry.path, ref_id: raw.ref_id });
        } else {
          row = { ...row, object_key: null, thumb_key: null, ingestion_state: 'placeholder' };
          if (raw.ingestion_state === 'ready') skipped.push({ table: t, id: raw.id, why: `${raw.ref_id}: ${file ? 'its file failed the checksum' : 'its file isn’t in the backup'}; kept as “add the file”` });
        }
      }
      (insert[t] ||= []).push(row);
      added[t].add(raw.id);
      s.add += 1;
    }
    if (s.inBackup) summary.push(s);
  }
  return { errors, summary, insert, uploads, retries, skipped, exportedAt: manifest.exported_at };
}
