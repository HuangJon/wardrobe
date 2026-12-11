// Copied from js/core/look-match.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Which look an outfit is. The clothes and shoes make the look; jewellery and watches, hats and
 * glasses, bags and belts are extras: wearing it with different extras is still the same look (the
 * extras of each day are kept on that day). One clothing piece or the shoes different makes a
 * variation: a new look, linked to the close one.
 */
import { lookPieces, isStudyIdea } from './looks.js';
import { GROUPS } from './ids.js';

/** Catalogue kinds that are extras, not part of what makes a look. */
export const EXTRA_KINDS = ['JW', 'HW', 'BG', 'BT'];
const kindOf = g => String(g?.category || g?.catalogue_id || '').slice(0, 2).toUpperCase();
export const isExtra = g => EXTRA_KINDS.includes(kindOf(g));

/** The core of a set of pieces: the IDs of the clothes and shoes, sorted. */
export function coreOf(garmentIds, data) {
  const byId = new Map((data.garments || []).map(g => [g.id, g]));
  return [...new Set(garmentIds)].filter(id => byId.has(id) && !isExtra(byId.get(id))).sort();
}

/** A look's core. A piece not owned ("NEW: …") is part of it too, so such a look never matches a day worn. */
export function lookCore(o, data) {
  const pieces = lookPieces(o, data);
  const ids = coreOf(pieces.filter(p => p.item.garment_id).map(p => p.item.garment_id), data);
  const fresh = pieces.filter(p => !p.item.garment_id).map(p => `new:${p.item.aspirational}`);
  return [...ids, ...fresh].sort();
}

/**
 * Looks matching these pieces. same: looks with exactly the same clothes and shoes. close: looks
 * one piece away (one swapped, added or left out), as { o, added, removed } from the look's side.
 * Study ideas and deleted looks don't count. exclude: a look to leave out (the one being edited).
 */
export function matchLooks(data, garmentIds, { exclude = null } = {}) {
  const want = coreOf(garmentIds, data);
  const out = { same: [], close: [] };
  if (!want.length) return out;
  for (const o of (data.outfits || []).filter(x => !x.deleted && !isStudyIdea(x) && x.id !== exclude)) {
    const have = lookCore(o, data);
    if (!have.length) continue;
    const added = want.filter(id => !have.includes(id)), removed = have.filter(id => !want.includes(id));
    if (!added.length && !removed.length) out.same.push(o);
    else if (added.length <= 1 && removed.length <= 1 && Math.min(want.length, have.length) >= 2) out.close.push({ o, added, removed });
  }
  return out;
}

/** Looks with every one of these pieces in them (extras count here: "looks with the S'yte belt"). */
export function looksWith(data, garmentIds) {
  if (!garmentIds.length) return null;
  const items = (data.outfit_items || []).filter(i => !i.deleted && i.garment_id);
  return new Set((data.outfits || []).filter(o => !o.deleted)
    .filter(o => garmentIds.every(id => items.some(i => i.outfit_id === o.id && i.garment_id === id))).map(o => o.id));
}

/**
 * A look's photos, best first: the chosen cover, then days it was worn (newest first), then photos
 * added to it and renders. Each as { a, kind: 'cover'|'worn'|'look'|'render', worn_on? }.
 */
export function lookPhotos(o, data) {
  const ready = new Map((data.assets || []).filter(a => !a.deleted && a.ingestion_state === 'ready').map(a => [a.id, a]));
  const out = [], seen = new Set();
  const add = (a, kind, extra = {}) => { if (a && !seen.has(a.id)) { seen.add(a.id); out.push({ a, kind, ...extra }); } };
  const worn = (data.wear_events || []).filter(e => e.outfit_id === o.id && !e.deleted && e.asset_id).sort((x, y) => (y.worn_on > x.worn_on ? 1 : y.worn_on < x.worn_on ? -1 : 0));
  const variants = new Set((data.study_variants || []).filter(v => v.outfit_id === o.id && !v.deleted).map(v => v.id));
  const linked = (data.asset_links || []).filter(l => !l.deleted && (l.outfit_id === o.id || variants.has(l.variant_id))).map(l => ready.get(l.asset_id)).filter(Boolean);
  const cover = o.cover_asset_id && ready.get(o.cover_asset_id);
  if (cover) add(cover, cover.type === 'render' ? 'render' : 'cover', { worn_on: worn.find(e => e.asset_id === cover.id)?.worn_on });
  for (const e of worn) add(ready.get(e.asset_id), 'worn', { worn_on: e.worn_on });
  for (const a of linked.filter(x => x.type !== 'render')) add(a, 'look');
  for (const a of linked.filter(x => x.type === 'render')) add(a, 'render');
  // Your order, if you've arranged them (its first is the cover); photos not in it keep their place after.
  const order = o.photo_order || [];
  if (order.length) { const at = id => { const i = order.indexOf(id); return i < 0 ? Infinity : i; }; out.sort((x, y) => at(x.a.id) - at(y.a.id)); }
  return out;
}

/** Where a piece sits on a photo (0–1000 across and down), or null if it hasn't been tagged. */
export function tagsOn(assetId, data) {
  return (data.garment_assets || []).filter(l => l.asset_id === assetId && !l.deleted && Number.isInteger(l.tag_x) && Number.isInteger(l.tag_y))
    .map(l => ({ link: l, garment_id: l.garment_id, x: l.tag_x, y: l.tag_y }));
}
/** A point on a photo, from a tap: whole numbers 0–1000, kept inside the photo. */
export const tagPoint = (fx, fy) => [Math.round(Math.min(1, Math.max(0, fx)) * 1000), Math.round(Math.min(1, Math.max(0, fy)) * 1000)];

/* ---------- Swapping pieces in a look ---------- */
const prefixOf = g => String(g?.catalogue_id || '').slice(0, 2).toUpperCase();
const SWAP_STATUS = { owned: 0, arriving: 1, to_sell: 2, wishlist: 3 };
/**
 * Pieces that could take this one's place: the same kind first (another pair of trousers for
 * trousers), then the rest of its group (any bottoms), most worn first. Pieces already in the look
 * are left out; wishlist pieces only when asked for.
 */
export function swapCandidates(data, g, { inLook = [], wishlist = false } = {}) {
  const groupKey = id => GROUPS.find(x => x.prefixes.includes(String(id).slice(0, 2)))?.key || 'acc';
  const group = groupKey(g.catalogue_id), kind = prefixOf(g), skip = new Set([g.id, ...inLook]);
  const worn = new Map();
  for (const x of data.wear_event_garments || []) if (!x.deleted) worn.set(x.garment_id, (worn.get(x.garment_id) || 0) + 1);
  return (data.garments || [])
    .filter(x => !x.deleted && !skip.has(x.id) && x.status in SWAP_STATUS && (wishlist || x.status !== 'wishlist') && groupKey(x.catalogue_id) === group)
    .sort((a, b) => (prefixOf(b) === kind) - (prefixOf(a) === kind) || SWAP_STATUS[a.status] - SWAP_STATUS[b.status]
      || (worn.get(b.id) || 0) - (worn.get(a.id) || 0) || a.catalogue_id.localeCompare(b.catalogue_id, 'en', { numeric: true }));
}
/**
 * A look with some pieces swapped. pieces: the look's pieces (lookPieces); swaps: { itemId: garmentId }.
 * Returns the new look's pieces (kept ones with their styling) and the changes as { from, to }.
 * Pieces not swapped never change.
 */
export function swapPlan(pieces, swaps, data) {
  const byId = new Map((data.garments || []).map(g => [g.id, g]));
  const changes = [];
  const out = pieces.map(p => {
    const to = swaps[p.item.id] && byId.get(swaps[p.item.id]);
    if (!to) return p.g ? { garment: p.g, role: p.item.role, styling: p.item.styling || '' } : { aspirational: p.item.aspirational, role: p.item.role, styling: p.item.styling || '' };
    changes.push({ from: p.g, to, itemId: p.item.id });
    return { garment: to, role: p.item.role, styling: '' };
  });
  return { pieces: out, changes };
}
