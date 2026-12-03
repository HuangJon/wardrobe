/**
 * Every read and write of wardrobe data, on top of either backend. The whole catalogue is small
 * (hundreds of rows), so it is read once and kept in memory; changes show at once on screen and
 * are sent in the background. If the database refuses a change, the screen goes back to what the
 * database holds.
 */
import { TABLE_NAMES, pick, conflictError } from './tables.js';
import { uuid, nextId, parseId } from '../core/ids.js';

export function createRepository(backend) {
  const data = Object.fromEntries(TABLE_NAMES.map(t => [t, []]));
  const listeners = new Set();
  let loaded = false;
  const notify = () => listeners.forEach(fn => fn(data));

  async function load() {
    const all = await Promise.all(TABLE_NAMES.map(t => backend.select(t)));
    TABLE_NAMES.forEach((t, i) => { data[t] = all[i]; });
    loaded = true;
    notify();
  }
  backend.onChange?.(() => load().catch(() => {}));

  /** Shows a change set at once, the same way the database will apply it. */
  function applyHere(writes) {
    const now = new Date().toISOString();
    for (const [table, rows] of Object.entries(writes.insert || {})) {
      for (const row of rows) data[table].push({ deleted: false, ...pick(table, row), revision: 1, created_at: now, updated_at: now });
    }
    for (const u of writes.update || []) {
      const row = data[u.table].find(r => r.id === u.id);
      if (!row || row.revision !== u.revision) throw conflictError(u.table, u.id);
      Object.assign(row, pick(u.table, u.fields), { revision: row.revision + 1, updated_at: now });
    }
  }
  async function apply(writes) {
    applyHere(writes);
    notify();
    try { await backend.apply(writes); } catch (e) { await load().catch(() => {}); throw e; }
  }
  const row = (table, id) => data[table].find(r => r.id === id);
  /** One update to one row, based on the revision showing now. */
  const change = (table, id, fields) => {
    const r = row(table, id);
    if (!r) return Promise.reject(conflictError(table, id));
    return apply({ update: [{ table, id, revision: r.revision, fields }] });
  };

  return {
    kind: backend.kind,
    auth: backend.auth,
    data,
    isLoaded: () => loaded,
    load,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    apply,
    uid: () => backend.uid(),
    uploadImage: (key, blob) => backend.uploadImage(key, blob),
    getImage: key => backend.getImage(key),
    oauth: backend.oauth || null,
    fetchPhoto: backend.fetchPhoto ? link => backend.fetchPhoto(link) : null,

    /* ---------- Garments ---------- */
    garmentByCatalogueId: id => data.garments.find(g => g.catalogue_id === id) || null,
    /** The ID a new garment in this category would get. Every ID ever used counts. */
    nextCatalogueId: prefix => nextId(prefix, data.garments.map(g => g.catalogue_id)),
    async addGarment(fields) {
      const prefix = fields.category;
      const g = { id: uuid(), ...fields, catalogue_id: nextId(prefix, data.garments.map(x => x.catalogue_id)) };
      if (!parseId(g.catalogue_id)) throw new Error('Unknown category');
      await apply({ insert: { garments: [g] } });
      return g;
    },
    updateGarment: (id, fields) => change('garments', id, fields),
    /** Marks deleted, so Undo can bring it back and its ID is never reused. */
    removeGarment: id => change('garments', id, { deleted: true }),
    restoreGarment: id => change('garments', id, { deleted: false }),

    /* ---------- Measurements ---------- */
    async addMeasurement(fields) {
      const m = { id: uuid(), ...fields };
      await apply({ insert: { measurements: [m] } });
      return m;
    },
    updateMeasurement: (id, fields) => change('measurements', id, fields),
    removeMeasurement: id => change('measurements', id, { deleted: true }),
    restoreMeasurement: id => change('measurements', id, { deleted: false }),

    /* ---------- Alterations ---------- */
    async addAlteration(fields) {
      const a = { id: uuid(), status: 'proposed', ...fields };
      await apply({ insert: { alterations: [a] } });
      return a;
    },
    updateAlteration: (id, fields) => change('alterations', id, fields),
    removeAlteration: id => change('alterations', id, { deleted: true }),
    restoreAlteration: id => change('alterations', id, { deleted: false }),
  };
}
