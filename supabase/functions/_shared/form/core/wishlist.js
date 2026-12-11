// Copied from js/core/wishlist.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** The wishlist: will it fit, and buying it. */
import { compare } from './measure.js';
import { groupOf, compareIds } from './ids.js';
import { fmtLength } from './units.js';

/** Words for a difference: what "more" means for each measurement. */
const BIGGER = { shoulder: 'wider', chest_flat: 'wider', hem_width: 'wider', waist: 'wider', thigh: 'wider', knee: 'wider', leg_opening: 'wider', width: 'wider', outsole_width: 'wider', depth: 'deeper',
  length: 'longer', sleeve: 'longer', rise: 'longer', inseam: 'longer', insole_length: 'longer', height: 'taller', strap_drop: 'longer',
  front_length: 'longer', armhole: 'deeper', upper_arm: 'wider', high_hip: 'wider', seat: 'wider', back_rise: 'longer', outseam: 'longer' };
const SMALLER = { wider: 'narrower', longer: 'shorter', taller: 'shorter', deeper: 'shallower' };

/** "2 cm longer", "1″ narrower", "about the same" (within 0.5 cm). */
export function fitWords(dim, delta, unit) {
  if (Math.abs(delta) < 5) return 'about the same';
  const more = BIGGER[dim] || 'bigger';
  return `${fmtLength(Math.abs(delta), unit)} ${delta > 0 ? more : SMALLER[more] || 'smaller'}`;
}

const MINE = ['owned', 'to_sell'];
/**
 * What to compare a wished-for piece against: pieces you own of the same kind that can be compared
 * on at least one measurement, best first: same category, then more readings in common, then the
 * one you wear most. Returns [{ g, rows, common }].
 */
export function fitReferences(g, data, worn = new Map()) {
  const group = groupOf(g.category);
  return data.garments
    .filter(x => !x.deleted && x.id !== g.id && MINE.includes(x.status) && groupOf(x.category) === group)
    .map(x => { const rows = compare(data.measurements, g.id, x.id); return { g: x, rows, common: rows.filter(r => r.comparable).length }; })
    .filter(x => x.common > 0)
    // Your fit references first: they are the pieces you said fit well.
    .sort((a, b) => ((b.g.fit_reference || []).length > 0) - ((a.g.fit_reference || []).length > 0) || (b.g.category === g.category) - (a.g.category === g.category) || b.common - a.common
      || (worn.get(b.g.id)?.count || 0) - (worn.get(a.g.id)?.count || 0) || compareIds(a.g.catalogue_id, b.g.catalogue_id));
}

/**
 * The change for "Bought it": on its way (arriving) or already here (owned), with the price paid
 * and where from when given. Returns { fields } or { error }.
 */
export function boughtFields(g, { price_cents = null, extras = {}, bought_from = '', here = false, year }) {
  const fields = { status: here ? 'owned' : 'arriving' };
  if (price_cents != null) fields.price_cents = price_cents;
  for (const [k, v] of Object.entries(extras)) if (Number.isInteger(v)) fields[k] = v;
  if (String(bought_from).trim()) fields.bought_from = String(bought_from).trim().slice(0, 120);
  if (!g.year && year) fields.year = year;
  return { fields };
}
