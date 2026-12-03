// Copied from js/core/evidence.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * The evidence standard: what each piece's photo library and measurements should hold before it
 * is rendered, and what's missing. Aims, not rigid minimums.
 *  - On me (personal fit): 1–2, the authority for fit on this body.
 *  - Product: 2–3 of the exact item, the authority for construction, colour, fabric and details.
 *  - On a model: 1–2 of the exact item, the authority for intended silhouette and drape, never
 *    for personal fit or anatomy.
 *  - Measurements of the exact size, with how each was taken and where it came from.
 * About 5–7 photos in all.
 */
import { readings } from './measure.js';

export const AIMS = { fit: [1, 2], product: [2, 3], model: [1, 2], total: [5, 7] };
export const ROLE_OF = t => (t === 'fit' ? 'fit' : t === 'product' || t === 'retailer' || t === 'flat_lay' ? 'product' : t === 'model' ? 'model' : null);
export const ROLE_PURPOSE = {
  fit: 'how it really fits me: the authority for fit on my body',
  product: 'construction, colour, fabric appearance and details',
  model: 'the intended silhouette and how the material behaves; never my fit, anatomy, pose or size',
};

/** Counts and plain-words gaps for one piece. */
export function evidenceFor(g, data) {
  const ids = new Set((data.garment_assets || []).filter(l => l.garment_id === g.id && !l.deleted).map(l => l.asset_id));
  const assets = (data.assets || []).filter(a => ids.has(a.id) && !a.deleted);
  const ready = assets.filter(a => a.ingestion_state === 'ready');
  const count = role => ready.filter(a => ROLE_OF(a.type) === role).length;
  const r = readings(data.measurements || [], g.id);
  const listed = Object.values(r).filter(x => x.listed).length, mine = Object.values(r).filter(x => x.physical).length;
  const out = {
    fit: count('fit'), product: count('product'), model: count('model'), total: ready.length,
    links_waiting: assets.filter(a => a.ingestion_state !== 'ready' && a.source_url).length,
    measurements: { listed, mine }, gaps: [],
  };
  if (out.fit < AIMS.fit[0]) out.gaps.push('No photo of it on you');
  if (out.product < AIMS.product[0]) out.gaps.push(`Product photos: ${out.product} of ${AIMS.product[0]}–${AIMS.product[1]}`);
  if (out.model < AIMS.model[0]) out.gaps.push('No photo of the exact item on a model');
  if (!listed && !mine) out.gaps.push('No measurements');
  out.ready = out.fit >= AIMS.fit[0] && out.product >= AIMS.product[0] && (listed + mine) > 0;
  return out;
}
