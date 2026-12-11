// Copied from js/core/fit-reference.js by tools/sync-functions.mjs. Edit the original, then run it again.
/*
 * Fit references: a piece you know fits well, chosen as your reference for particular
 * measurements ("TR-02 for length", "the denim jacket for shoulders"). One reference per
 * measurement in each kind of piece (tops, outerwear, bottoms…). Any other piece of that kind is
 * then shown against it: both readings and the difference, only when measured the same way.
 * A reference is about that one measurement, never a rating of the whole piece.
 */
import { GROUPS } from './ids.js';
import { readings, best, DIMENSIONS } from './measure.js';

export const groupKeyOf = catalogueId => GROUPS.find(x => x.prefixes.includes(String(catalogueId).slice(0, 2)))?.key || 'acc';

/** { dim: garment } — your reference piece for each measurement in this kind of piece. */
export function referencesFor(data, groupKey) {
  const out = {};
  for (const g of data.garments || []) {
    if (g.deleted || groupKeyOf(g.catalogue_id) !== groupKey) continue;
    for (const dim of g.fit_reference || []) if (DIMENSIONS[dim] && !out[dim]) out[dim] = g;
  }
  return out;
}

/**
 * How a piece compares with your references: one row per measurement that has a reference
 * (other than this piece itself), with both readings, and the difference when comparable.
 */
export function againstReferences(data, g) {
  const refs = referencesFor(data, groupKeyOf(g.catalogue_id));
  const mine = readings(data.measurements || [], g.id);
  return Object.entries(refs).filter(([, r]) => r.id !== g.id).map(([dim, r]) => {
    const a = best(mine[dim]), b = best(readings(data.measurements || [], r.id)[dim]);
    if (!a) return { dim, ref: r, a, b, comparable: false, why: 'Not measured on this piece' };
    if (!b) return { dim, ref: r, a, b, comparable: false, why: 'The reference has no reading' };
    if (!a.method || a.method !== b.method) return { dim, ref: r, a, b, comparable: false, why: 'Measured differently' };
    return { dim, ref: r, a, b, comparable: true, delta: a.value_mm - b.value_mm };
  });
}

/**
 * Writes that make piece g your reference for exactly these measurements. A measurement that
 * another piece of the same kind was the reference for moves to g (that piece is told in `moved`).
 */
export function referenceWrites(data, g, dims) {
  const want = [...new Set(dims.filter(d => DIMENSIONS[d]))];
  const update = [], moved = [];
  const group = groupKeyOf(g.catalogue_id);
  for (const x of data.garments || []) {
    if (x.deleted || x.id === g.id || groupKeyOf(x.catalogue_id) !== group) continue;
    const taken = (x.fit_reference || []).filter(d => want.includes(d));
    if (!taken.length) continue;
    moved.push({ from: x, dims: taken });
    update.push({ table: 'garments', id: x.id, revision: x.revision, fields: { fit_reference: (x.fit_reference || []).filter(d => !want.includes(d)) } });
  }
  const now = g.fit_reference || [];
  if (now.length !== want.length || now.some(d => !want.includes(d))) update.push({ table: 'garments', id: g.id, revision: g.revision, fields: { fit_reference: want } });
  return { update, moved };
}
