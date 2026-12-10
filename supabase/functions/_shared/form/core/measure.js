// Copied from js/core/measure.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Measurements: what can be measured on each kind of garment, how it was measured, and how two
 * garments compare. A length always travels with its method: "from the high point of the
 * shoulder" and "from the back collar" are different numbers, so they are never compared.
 */
import { groupOfId } from './ids.js';
import { LIMITS } from '../config/app.js';

export const DIMENSIONS = {
  shoulder: 'Shoulder', chest_flat: 'Pit to pit', length: 'Body length', sleeve: 'Sleeve', hem_width: 'Hem width',
  waist: 'Waist', rise: 'Front rise', thigh: 'Thigh', knee: 'Knee', leg_opening: 'Leg opening', inseam: 'Inseam',
  insole_length: 'Insole length', outsole_width: 'Outsole width', width: 'Width', height: 'Height', depth: 'Depth', strap_drop: 'Strap drop',
  front_length: 'Front length', armhole: 'Armhole', upper_arm: 'Upper arm', high_hip: 'High hip', seat: 'Seat', back_rise: 'Back rise', outseam: 'Outseam',
};

export const METHODS = {
  high_point_shoulder: 'From the high point of the shoulder',
  back_collar: 'From the back collar',
  shoulder_seam: 'From the shoulder seam',
  centre_back: 'From the centre back',
  seam_to_seam: 'Seam to seam',
  flat: 'Laid flat, one side',
  around: 'All the way around',
  crotch_seam: 'From the crotch seam',
  inside: 'Inside',
  outside: 'Outside',
  side_seam: 'Down the side, from the top of the waistband',
  other: 'Other (say how in the note)',
};

/** Which methods make sense for each dimension, most common first. */
const METHODS_FOR = {
  length: ['high_point_shoulder', 'back_collar', 'other'], front_length: ['high_point_shoulder', 'other'],
  sleeve: ['shoulder_seam', 'centre_back', 'other'],
  shoulder: ['seam_to_seam', 'other'],
  rise: ['crotch_seam', 'other'], back_rise: ['crotch_seam', 'other'], inseam: ['crotch_seam', 'other'], outseam: ['side_seam', 'other'],
  insole_length: ['inside', 'other'], outsole_width: ['outside', 'other'],
};
export const methodsFor = dim => METHODS_FOR[dim] || ['flat', 'around', 'other'];

export const DIMS_BY_GROUP = {
  tops: ['shoulder', 'chest_flat', 'length', 'front_length', 'sleeve', 'armhole', 'upper_arm', 'hem_width'],
  outer: ['shoulder', 'chest_flat', 'length', 'front_length', 'sleeve', 'armhole', 'upper_arm', 'hem_width'],
  bottoms: ['waist', 'high_hip', 'seat', 'rise', 'back_rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'outseam'],
  shoes: ['insole_length', 'outsole_width'],
  bags: ['width', 'height', 'depth', 'strap_drop'],
  acc: ['width', 'length'],
};
/** Finer measurements: offered when measuring and kept when given, but not shown as empty rows on a piece. */
export const DETAIL_DIMS = new Set(['front_length', 'armhole', 'upper_arm', 'high_hip', 'seat', 'back_rise', 'outseam']);
/** The ones a garment needs before it counts as measured (none for bags and accessories). */
export const KEY_DIMS = {
  tops: ['chest_flat', 'length'],
  outer: ['shoulder', 'chest_flat', 'length', 'sleeve'],
  bottoms: ['waist', 'rise', 'thigh', 'leg_opening', 'inseam'],
  shoes: [], bags: [], acc: [],
};
export const dimsFor = catalogueId => DIMS_BY_GROUP[groupOfId(catalogueId)] || [];
export const keyDimsFor = catalogueId => KEY_DIMS[groupOfId(catalogueId)] || [];

export const EVIDENCE = { listed: 'Listed', physical: 'Measured by me' };

/** Problems that stop a measurement being saved, in plain words. Empty when it's fine. */
export function measurementProblems(m, { draft = false } = {}) {
  const out = [];
  if (!DIMENSIONS[m.dimension]) out.push('Pick what was measured.');
  if (!Number.isInteger(m.value_mm) || m.value_mm <= 0 || m.value_mm > LIMITS.maxMm) out.push('Enter a length.');
  if (!draft && !METHODS[m.method]) out.push('Say how it was measured.');
  if (m.method && !METHODS[m.method]) out.push('That way of measuring isn’t on the list.');
  if (!EVIDENCE[m.evidence]) out.push('Say whether it was listed or measured by you.');
  return out;
}

const newer = (a, b) => ((a.measured_on || '') > (b.measured_on || '') || ((a.measured_on || '') === (b.measured_on || '') && (a.created_at || '') > (b.created_at || '')));
/**
 * The latest listed and physical reading of each dimension for one garment:
 * { length: { listed, physical }, ... }. Deleted readings are ignored.
 */
/** How the piece was worn or set up for a reading. Empty means as it is now, the only kind that counts as the main reading. */
export const CONFIGS = { relaxed: 'Relaxed or let out', cinched: 'Cinched or tightened', before_alteration: 'Before an alteration', planned: 'Planned, not real yet' };

export function readings(measurements, garmentId) {
  const out = {};
  for (const m of measurements) {
    if (m.garment_id !== garmentId || m.deleted || m.config) continue;
    const slot = (out[m.dimension] ||= { listed: null, physical: null });
    if (!slot[m.evidence] || newer(m, slot[m.evidence])) slot[m.evidence] = m;
  }
  return out;
}
/** Readings taken another way (cinched, before an alteration, planned): the newest of each kind per measurement, { dim: [m] }. Never compared with the main reading. */
export function otherReadings(measurements, garmentId) {
  const latest = {};
  for (const m of measurements) {
    if (m.garment_id !== garmentId || m.deleted || !m.config) continue;
    const k = `${m.dimension}|${m.config}|${m.evidence}`;
    if (!latest[k] || newer(m, latest[k])) latest[k] = m;
  }
  const out = {};
  for (const m of Object.values(latest)) (out[m.dimension] ||= []).push(m);
  for (const list of Object.values(out)) list.sort((a, b) => Object.keys(CONFIGS).indexOf(a.config) - Object.keys(CONFIGS).indexOf(b.config));
  return out;
}
/** The reading to trust most: measured by you over listed. */
export const best = slot => slot?.physical || slot?.listed || null;

/**
 * How one garment compares with another, dimension by dimension. Only readings taken the same
 * way are compared; otherwise the row says why not.
 */
export function compare(measurements, aId, bId) {
  const a = readings(measurements, aId), b = readings(measurements, bId);
  const dims = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return dims.map(dim => {
    const x = best(a[dim]), y = best(b[dim]);
    if (!x || !y) return { dim, a: x, b: y, comparable: false, why: x ? 'Not measured on the other piece' : 'Not measured on this piece' };
    if (!x.method || x.method !== y.method) return { dim, a: x, b: y, comparable: false, why: 'Measured differently' };
    return { dim, a: x, b: y, comparable: true, delta: x.value_mm - y.value_mm };
  });
}
