/**
 * The database on this device only, used by the preview and the tests. It behaves like the real
 * one where the app relies on it: revisions, conflict refusal, all-or-nothing change sets, and
 * changes that arrive a moment later. Sign-in is simulated. Fictional data only.
 */
import { TABLES, pick, conflictError } from './tables.js';
import { samplePhotoBlob } from './sample-photos.js';

const KEY = 'form:localdb:v1';
const clone = v => JSON.parse(JSON.stringify(v));

export function createLocalBackend({ delay = 25, area = safeStorage(), user = { id: 'preview-you', email: 'you@example.com' } } = {}) {
  let db = load();
  const watchers = new Set();
  function load() { try { return JSON.parse(area?.getItem(KEY) || 'null') || empty(); } catch { return empty(); } }
  function persist() { try { area?.setItem(KEY, JSON.stringify(db)); } catch { /* memory only */ } }
  /** Tells watchers a little later, like the real database, so code that assumes instant changes fails here too. */
  const emit = () => setTimeout(() => watchers.forEach(fn => fn()), delay);

  function applyTo(next, writes, now) {
    for (const [table, rows] of Object.entries(writes.insert || {})) {
      if (!TABLES[table]) throw new Error(`Unknown table ${table}`);
      next[table] ||= {};
      for (const row of rows) {
        if (next[table][row.id]) throw Object.assign(new Error(`${table} ${row.id} already exists`), { code: 'duplicate' });
        next[table][row.id] = { deleted: false, ...pick(table, row), owner_id: user.id, revision: 1, created_at: now, updated_at: now };
      }
    }
    for (const u of writes.update || []) {
      const row = next[u.table]?.[u.id];
      if (!row || row.revision !== u.revision) throw conflictError(u.table, u.id);
      Object.assign(row, pick(u.table, u.fields), { revision: row.revision + 1, updated_at: now });
    }
  }

  /* Photos: kept in this browser's own database (IndexedDB) when it can, otherwise in memory. */
  const images = new Map();
  const idb = openImages();
  return {
    kind: 'local',
    uid: () => user.id,
    async uploadImage(key, blob) {
      images.set(key, blob);
      try { const d = await idb; if (d) await tx(d, 'readwrite', s => s.put(blob, key)); } catch { /* memory only */ }
    },
    async getImage(key) {
      if (images.has(key)) return images.get(key);
      try { const d = await idb; const b = d && await tx(d, 'readonly', s => s.get(key)); if (b) { images.set(key, b); return b; } } catch { /* not stored */ }
      const sample = samplePhotoBlob(key); // the preview's made-up photos are drawn when asked for
      if (sample) return sample;
      throw Object.assign(new Error('Photo not found'), { code: 'not-found' });
    },
    auth: {
      current: () => user,
      onChange: () => () => {},
      sendLink: async () => {},
      signOut: async () => {},
    },
    async select(table) { return Object.values(db[table] || {}).map(clone); },
    /** All or nothing: a refused part leaves everything as it was. */
    async apply(writes) {
      const next = clone(db);
      applyTo(next, writes, new Date().toISOString());
      db = next; persist(); emit();
    },
    onChange(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    /** For the preview's "start over" and tests. */
    reset(seed = null) { db = empty(); if (seed) applyTo(db, seed, '2026-01-01T00:00:00.000Z'); persist(); },
    isEmpty: () => Object.values(db).every(t => !Object.keys(t).length),
  };
}
function openImages() {
  return new Promise(resolve => {
    try {
      const req = globalThis.indexedDB?.open('form-preview-images', 1);
      if (!req) { resolve(null); return; }
      req.onupgradeneeded = () => req.result.createObjectStore('images');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
const tx = (d, mode, fn) => new Promise((resolve, reject) => {
  const r = fn(d.transaction('images', mode).objectStore('images'));
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const empty = () => Object.fromEntries(Object.keys(TABLES).map(t => [t, {}]));

function safeStorage() {
  try { const s = globalThis.localStorage; s?.getItem('x'); return s; } catch { return null; }
}
