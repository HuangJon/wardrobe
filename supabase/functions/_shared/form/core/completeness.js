// Copied from js/core/completeness.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * What each garment still needs before the catalogue counts as complete. Only pieces you own or
 * that are arriving count; wishlist and past pieces never show up as gaps.
 */
import { keyDimsFor, readings } from './measure.js';

export const GAPS = {
  photo: 'Needs a photo',
  measurements: 'Needs measurements',
  method: 'Needs how it was measured',
  confirm: 'To confirm',
};
export const COUNTS_TOWARD = new Set(['owned', 'arriving', 'to_sell']);

const UNSURE = /unconfirm|to confirm|unsure|unknown|\?/i;

/** The gap keys for one garment, in GAPS order. */
export function gapsFor(g, { measurements = [], links = [], assets = [], requirePhoto = true } = {}) {
  if (!COUNTS_TOWARD.has(g.status) || g.deleted) return [];
  const out = [];
  const ready = new Set(assets.filter(a => a.ingestion_state === 'ready' && !a.deleted).map(a => a.id));
  const off = new Set(g.not_needed || []);
  if (requirePhoto && !off.has('photo') && !links.some(l => l.garment_id === g.id && ready.has(l.asset_id))) out.push('photo');
  const r = readings(measurements, g.id);
  const keys = keyDimsFor(g.catalogue_id);
  if (!off.has('measure') && keys.some(d => !r[d])) out.push('measurements');
  if (measurements.some(m => m.garment_id === g.id && !m.deleted && !m.method)) out.push('method');
  if (UNSURE.test(g.verification || '')) out.push('confirm');
  return out;
}

/** { total, complete, photo, measurements, method, confirm } across the catalogue. */
export function summary(garments, data) {
  const out = { total: 0, complete: 0, photo: 0, measurements: 0, method: 0, confirm: 0 };
  for (const g of garments) {
    if (!COUNTS_TOWARD.has(g.status) || g.deleted) continue;
    out.total += 1;
    const gaps = gapsFor(g, data);
    if (!gaps.length) out.complete += 1;
    for (const k of gaps) out[k] += 1;
  }
  return out;
}
