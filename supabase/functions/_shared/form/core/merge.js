// Copied from js/core/merge.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Merging two entries for the same real piece, and spotting entries that might be the same.
 *
 * Nothing is deleted and IDs are never reused: everything attached to the piece being merged
 * (measurements, planned changes, photos, looks, days worn) is copied onto the piece it merges
 * into, the originals are marked deleted, and the merged piece is retired with a note saying
 * where it went. Facts the kept piece is missing are filled in from the other. All of it is one
 * change set, and undoMerge turns it back.
 */
import { uuid } from './ids.js';

const MERGED = /^Merged into ([A-Z]{2}-\d{2,4})\b/;
/** Where a retired piece went, if it was merged. */
export const mergedInto = g => (g?.deleted && MERGED.exec(g.notes || '')?.[1]) || null;

/** Facts copied across only when the kept piece doesn't have them. */
export const FILL = ['brand', 'size_label', 'colour', 'season', 'materials', 'product_url', 'product_code', 'product_name', 'bought_from', 'price_cents', 'shipping_cents', 'duties_cents', 'other_costs_cents', 'year', 'verification'];
const blank = v => v == null || v === '' || (Array.isArray(v) && !v.length);

const live = (rows, garmentId) => (rows || []).filter(r => !r.deleted && r.garment_id === garmentId);
const copy = (row, into, drop = []) => {
  const out = { ...row, id: uuid(), garment_id: into };
  for (const k of ['revision', 'created_at', 'updated_at', 'owner_id', 'deleted', ...drop]) delete out[k];
  return out;
};

/**
 * Everything merging `fromId` into `intoId` would change. Returns { writes, undo, summary } where
 * undo lists what to put back, read against whatever revisions the rows have by then.
 */
export function planMerge(fromId, intoId, data) {
  const from = data.garments.find(g => g.id === fromId), into = data.garments.find(g => g.id === intoId);
  if (!from || !into || from.id === into.id || from.deleted || into.deleted) throw new Error('Pick two different pieces that are both in your closet.');
  const insert = {}, update = [], undo = { remove: [], restore: [] };
  const add = (table, row) => { (insert[table] ||= []).push(row); undo.remove.push({ table, id: row.id }); };
  const retire = (table, r) => { update.push({ table, id: r.id, revision: r.revision, fields: { deleted: true } }); undo.restore.push({ table, id: r.id, fields: { deleted: false } }); };
  const summary = { measurements: 0, alterations: 0, photos: 0, looks: 0, worn: 0, facts: [] };

  for (const m of live(data.measurements, from.id)) {
    // The same reading already on the kept piece isn't copied twice.
    const twin = live(data.measurements, into.id).some(x => x.dimension === m.dimension && x.value_mm === m.value_mm && x.evidence === m.evidence && (x.config || null) === (m.config || null));
    if (!twin) { add('measurements', copy(m, into.id)); summary.measurements++; }
    retire('measurements', m);
  }
  for (const a of live(data.alterations, from.id)) { add('alterations', copy(a, into.id)); summary.alterations++; retire('alterations', a); }
  const intoAssets = new Set(live(data.garment_assets, into.id).map(l => l.asset_id));
  for (const l of live(data.garment_assets, from.id)) {
    if (!intoAssets.has(l.asset_id)) { add('garment_assets', copy(l, into.id)); summary.photos++; }
    retire('garment_assets', l);
  }
  const items = (data.outfit_items || []).filter(i => !i.deleted);
  for (const i of items.filter(x => x.garment_id === from.id)) {
    if (!items.some(x => x.outfit_id === i.outfit_id && x.garment_id === into.id)) { add('outfit_items', copy(i, into.id)); summary.looks++; }
    retire('outfit_items', i);
  }
  const worn = (data.wear_event_garments || []).filter(w => !w.deleted);
  for (const w of worn.filter(x => x.garment_id === from.id)) {
    if (!worn.some(x => x.wear_event_id === w.wear_event_id && x.garment_id === into.id)) { add('wear_event_garments', copy(w, into.id)); summary.worn++; }
    retire('wear_event_garments', w);
  }

  const fill = {};
  for (const k of FILL) if (blank(into[k]) && !blank(from[k])) { fill[k] = from[k]; summary.facts.push(k); }
  const tags = [...new Set([...(into.tags || []), ...(from.tags || [])])];
  if (tags.length !== (into.tags || []).length) fill.tags = tags;
  if (from.notes) fill.notes = [into.notes, `From ${from.catalogue_id}: ${from.notes}`].filter(Boolean).join('\n').slice(0, 2000);
  if (Object.keys(fill).length) {
    update.push({ table: 'garments', id: into.id, revision: into.revision, fields: fill });
    undo.restore.push({ table: 'garments', id: into.id, fields: Object.fromEntries(Object.keys(fill).map(k => [k, into[k] ?? null])) });
  }
  const note = `Merged into ${into.catalogue_id}.${from.notes ? ` ${from.notes}` : ''}`.slice(0, 2000);
  update.push({ table: 'garments', id: from.id, revision: from.revision, fields: { deleted: true, notes: note } });
  undo.restore.push({ table: 'garments', id: from.id, fields: { deleted: false, notes: from.notes ?? null } });
  return { writes: { insert, update }, undo, summary, from, into };
}

/** The writes that turn a merge back, using each row's revision as it is now. */
export function undoMerge(undo, data) {
  const row = (t, id) => (data[t] || []).find(r => r.id === id);
  const update = [];
  for (const x of undo.remove) { const r = row(x.table, x.id); if (r && !r.deleted) update.push({ table: x.table, id: r.id, revision: r.revision, fields: { deleted: true } }); }
  for (const x of undo.restore) { const r = row(x.table, x.id); if (r) update.push({ table: x.table, id: r.id, revision: r.revision, fields: x.fields }); }
  return { update };
}

/** One line saying what a merge moves, for the confirm screen and the message after. */
export function describeMerge(s) {
  const parts = [[s.measurements, 'measurement'], [s.alterations, 'planned change'], [s.photos, 'photo'], [s.looks, 'look'], [s.worn, 'day worn', 'days worn']]
    .filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : (many || `${one}s`)}`);
  return parts.length ? parts.join(', ') : 'nothing attached';
}

/* ---------- Might be the same piece ---------- */

const WORDS = s => new Set(String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2));
const overlap = (a, b) => {
  const A = WORDS(a), B = WORDS(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
};
const norm = s => String(s || '').trim().toLowerCase();
const cleanUrl = u => norm(u).replace(/[?#].*$/, '').replace(/\/+$/, '');

/**
 * Why two pieces might be one, or null. Only pieces of the same kind are compared; a different
 * size or colour on both sides means two real pieces, so those are never suggested.
 */
export function sameReason(a, b) {
  if (a.category !== b.category) return null;
  // Your own note wins over everything else: you've seen both.
  const said = re => re.test(a.notes || '') || re.test(b.notes || '');
  if (said(new RegExp(`\\b(${b.catalogue_id}|${a.catalogue_id})\\b[^.]*\\b(same|duplicate)\\b|\\b(same|duplicate)\\b[^.]*\\b(${b.catalogue_id}|${a.catalogue_id})\\b`, 'i'))) return 'A note says they may be the same';
  if (a.size_label && b.size_label && norm(a.size_label) !== norm(b.size_label)) return null;
  if (a.colour && b.colour && overlap(a.colour, b.colour) === 0 && norm(a.colour) !== norm(b.colour)) return null;
  if (a.product_code && norm(a.product_code) === norm(b.product_code)) return 'Same product code';
  if (a.product_url && cleanUrl(a.product_url) === cleanUrl(b.product_url)) return 'Same product link';
  if (a.brand && norm(a.brand) === norm(b.brand) && overlap(a.product_name || a.name, b.product_name || b.name) >= 0.75) return 'Same brand and a very similar name';
  return null;
}

/** Every pair of current pieces that might be the same, with why. Dismissed pairs are left out. */
export function possibleDuplicates(garments, dismissed = []) {
  const off = new Set(dismissed);
  const live = garments.filter(g => !g.deleted && !['sold', 'donated', 'archived'].includes(g.status));
  const out = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const [a, b] = [live[i], live[j]].sort((x, y) => x.catalogue_id.localeCompare(y.catalogue_id));
    if (off.has(pairKey(a, b))) continue;
    const why = sameReason(a, b);
    if (why) out.push({ a, b, why });
  }
  return out;
}
export const pairKey = (a, b) => [a.catalogue_id, b.catalogue_id].sort().join('+');
