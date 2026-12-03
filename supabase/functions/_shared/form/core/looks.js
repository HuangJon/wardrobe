// Copied from js/core/looks.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** The lookbook: outfits as sets of pieces with roles, layers and how each is worn. */
import { groupOfId } from './ids.js';
import { METHODS } from './measure.js';

export const LOOK_STATUS = { concept: 'Idea', to_try: 'To try', real: 'Worn' };
/** A look a study suggested that you haven't taken on yet. Marking it "To try" or wearing it makes it yours. */
export const isStudyIdea = o => Boolean(o.handoff_id) && o.status === 'concept';
export const ROLE_ORDER = ['headwear', 'base', 'mid', 'outer', 'trousers', 'footwear', 'bag', 'accessory'];
export const ROLE_NAMES = { headwear: 'Headwear', base: 'Base layer', mid: 'Mid layer', outer: 'Outer layer', trousers: 'Bottoms', footwear: 'Shoes', bag: 'Bag', accessory: 'Accessory' };
const ROLE_FOR_GROUP = { tops: 'base', outer: 'outer', bottoms: 'trousers', shoes: 'footwear', bags: 'bag', acc: 'accessory' };
export const roleFor = catalogueId => ROLE_FOR_GROUP[groupOfId(catalogueId)] || 'accessory';
const rank = role => { const i = ROLE_ORDER.indexOf(role); return i < 0 ? 99 : i; };

/**
 * A look's pieces in wearing order, each with where it stands:
 * owned, arriving, wishlist (in the catalogue, not bought yet), new (not owned, written as "NEW: …"),
 * or gone (sold, given away or deleted).
 */
export function lookPieces(outfit, data) {
  const byId = new Map((data.garments || []).map(g => [g.id, g]));
  return (data.outfit_items || []).filter(i => i.outfit_id === outfit.id && !i.deleted)
    .sort((a, b) => rank(a.role) - rank(b.role) || a.layer_order - b.layer_order)
    .map(item => {
      if (!item.garment_id) return { item, g: null, state: 'new' };
      const g = byId.get(item.garment_id);
      const state = !g || g.deleted ? 'gone' : g.status === 'wishlist' ? 'wishlist' : !['owned', 'arriving', 'to_sell'].includes(g.status) ? 'gone' : g.status === 'arriving' ? 'arriving' : 'owned';
      return { item, g, state };
    });
}

/** What a look needs before it can be worn as is. */
export function lookReadiness(pieces) {
  const count = s => pieces.filter(p => p.state === s).length;
  const n = { owned: count('owned'), arriving: count('arriving'), wishlist: count('wishlist'), new: count('new'), gone: count('gone') };
  const blockers = [n.arriving && `${n.arriving} arriving`, n.wishlist && `${n.wishlist} on your wishlist`, n.new && `${n.new} not owned`, n.gone && `${n.gone} no longer here`].filter(Boolean);
  return { ...n, wearable: pieces.length > 0 && !blockers.length, blockers };
}

/** "tucked · hem 61 cm, from the high point of the shoulder (planned, not real yet)" */
export function howWorn(item, fmt) {
  const bits = [];
  if (item.styling) bits.push(item.styling);
  if (Number.isInteger(item.simulated_length_mm)) bits.push(`length ${fmt(item.simulated_length_mm)}${METHODS[item.simulated_method] ? `, ${METHODS[item.simulated_method].toLowerCase()}` : ''} (planned, not real yet)`);
  return bits.join(' · ');
}

/**
 * The writes for a new look. pieces: [{ garment } | { aspirational }]. Roles follow the kind of
 * piece; layers count up within a role in the order given.
 */
export function newLookWrites({ id, look_id, name, occasion = '', status = 'concept', pieces, uid }) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) return { error: 'Give the look a name.' };
  if (!pieces.length) return { error: 'Add at least one piece.' };
  const per = {};
  const items = pieces.map(p => {
    const role = p.role || (p.garment ? roleFor(p.garment.catalogue_id) : 'accessory');
    per[role] = (per[role] || 0) + 1;
    return { id: uid(), outfit_id: id, role, layer_order: per[role] - 1, ...(p.garment ? { garment_id: p.garment.id } : { aspirational: `NEW: ${String(p.aspirational).replace(/^NEW:\s*/i, '').trim()}`.slice(0, 120) }) };
  });
  return { insert: { outfits: [{ id, look_id, name: clean, occasion: occasion.trim().slice(0, 60) || null, status }], outfit_items: items } };
}
