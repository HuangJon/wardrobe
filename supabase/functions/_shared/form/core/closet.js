// Copied from js/core/closet.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** The Closet's sort orders, its brand list, and changing several pieces at once. */
import { compareIds } from './ids.js';
import { cleanTags } from './tags.js';
import { totalCost } from './units.js';

/** Sort orders, in the order they're offered. */
export const SORTS = {
  id: 'Catalogue ID',
  newest: 'Newest added',
  worn: 'Most worn',
  least: 'Least worn',
  price: 'Price, highest first',
  name: 'Name, A to Z',
  brand: 'Brand, A to Z',
};

const byId = (a, b) => compareIds(a.catalogue_id, b.catalogue_id);
const text = s => String(s || '').toLowerCase();
/** Blanks always go last, whichever way a list is sorted. */
const blanksLast = (a, b, cmp) => (a == null || a === '') - (b == null || b === '') || ((a == null || a === '' || b == null || b === '') ? 0 : cmp(a, b));

/** Sorts pieces; `worn` maps garment id → { count }. Ties fall back to catalogue order. */
export function sortPieces(list, key, worn = new Map()) {
  const n = g => worn.get(g.id)?.count || 0;
  const cmp = {
    id: () => 0,
    newest: (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')),
    worn: (a, b) => n(b) - n(a),
    least: (a, b) => n(a) - n(b),
    price: (a, b) => blanksLast(totalCost(a), totalCost(b), (x, y) => y - x),
    name: (a, b) => text(a.name).localeCompare(text(b.name)),
    brand: (a, b) => blanksLast(text(a.brand), text(b.brand), (x, y) => x.localeCompare(y)),
  }[key] || (() => 0);
  return [...list].sort((a, b) => cmp(a, b) || byId(a, b));
}

/** Every brand in use, with how many pieces, spelled the way most pieces spell it. */
export function brandList(garments) {
  const groups = new Map();
  for (const g of garments) {
    if (!g.brand) continue;
    const k = text(g.brand).trim();
    const e = groups.get(k) || { key: k, count: 0, spellings: new Map() };
    e.count++; e.spellings.set(g.brand, (e.spellings.get(g.brand) || 0) + 1);
    groups.set(k, e);
  }
  return [...groups.values()].map(e => ({ key: e.key, label: [...e.spellings].sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}
export const brandKey = g => text(g.brand).trim();

/**
 * One change set for several pieces: a new status, a vibe added or taken off, a season. Returns
 * { writes, undo, changed } where undo puts each piece's old values back.
 */
export function bulkWrites(garments, ids, { status = '', addTag = '', removeTag = '', season, photoToAdd = '' } = {}) {
  const update = [], undo = [];
  const add = cleanTags([addTag])[0] || '', off = cleanTags([removeTag])[0] || '';
  for (const id of ids) {
    const g = garments.find(x => x.id === id && !x.deleted);
    if (!g) continue;
    const fields = {};
    if (status && g.status !== status) fields.status = status;
    if (season !== undefined && season !== null && String(season).trim() !== '' && g.season !== String(season).trim()) fields.season = String(season).trim();
    if (photoToAdd && Boolean(g.photo_to_add) !== (photoToAdd === 'yes')) fields.photo_to_add = photoToAdd === 'yes';
    let tags = [...(g.tags || [])];
    if (add && !tags.includes(add)) tags = cleanTags([...tags, add]);
    if (off) tags = tags.filter(t => t !== off);
    if (tags.join('\n') !== (g.tags || []).join('\n')) fields.tags = tags;
    if (!Object.keys(fields).length) continue;
    update.push({ table: 'garments', id: g.id, revision: g.revision, fields });
    undo.push({ id: g.id, fields: Object.fromEntries(Object.keys(fields).map(k => [k, g[k] ?? (k === 'tags' ? [] : k === 'photo_to_add' ? false : null)])) });
  }
  return { writes: { update }, undo, changed: update.length };
}

/** Turns a bulk change back, using the revisions the pieces have by then. */
export const bulkUndo = (undo, garments) => ({ update: undo.map(u => { const g = garments.find(x => x.id === u.id); return g && { table: 'garments', id: g.id, revision: g.revision, fields: u.fields }; }).filter(Boolean) });
