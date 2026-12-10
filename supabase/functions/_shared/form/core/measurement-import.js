// Copied from js/core/measurement-import.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Importing measurements from CSV, one reading per row: which piece, what, how much, how it was
 * measured, and whether it was listed or measured by you. Same dry run as the catalogue: nothing
 * is saved until agreed, and the same file twice adds nothing.
 */
import { csvObjects } from './csv.js';
import { normalizeId, uuid } from './ids.js';
import { DIMENSIONS, METHODS, measurementProblems } from './measure.js';
import { toMm } from './units.js';
import { mapColumns } from './catalogue-import.js';

export const MEASUREMENT_COLUMNS = {
  catalogue_id: ['id', 'catalogue id', 'garment id', 'item id', 'piece'],
  dimension: ['measurement', 'dimension', 'what'],
  value: ['value', 'amount', 'number'],
  unit: ['unit', 'units'],
  method: ['method', 'how', 'how measured', 'measured from'],
  evidence: ['source type', 'listed or mine', 'evidence', 'kind'],
  source: ['from', 'where from', 'source'],
  measured_on: ['date', 'measured on'],
  note: ['note', 'notes'],
  config: ['worn how', 'configuration', 'config', 'state'],
};

const key = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const CONFIG_WORDS = { relaxed: ['relaxed', 'let out', 'loose'], cinched: ['cinched', 'tightened', 'belted', 'adjusted'], before_alteration: ['before alteration', 'before an alteration', 'original', 'unaltered'], planned: ['planned', 'simulated', 'not real yet', 'target'] };
/** "Cinched" → 'cinched'; empty or "as it is now" → ''; anything else → null (not understood). */
export function configFrom(text) {
  const k = key(text);
  if (!k || ['as it is now', 'as is', 'normal', 'current', 'now'].includes(k)) return '';
  return Object.entries(CONFIG_WORDS).find(([, words]) => words.includes(k))?.[0] ?? null;
}
const DIM_WORDS = {
  shoulder: ['shoulder', 'shoulders', 'shoulder width'], chest_flat: ['pit to pit', 'chest flat', 'chest', 'ptp', 'body width', 'width at chest'],
  length: ['length', 'body length', 'back length', 'total length'], sleeve: ['sleeve', 'sleeve length'],
  hem_width: ['hem width', 'hem flat'], waist: ['waist'], rise: ['rise', 'front rise'], thigh: ['thigh'], knee: ['knee'],
  leg_opening: ['leg opening', 'hem opening', 'leg hem', 'hem'], inseam: ['inseam', 'inside leg'],
  insole_length: ['insole length', 'insole'], outsole_width: ['outsole width', 'sole width'],
  width: ['width'], height: ['height'], depth: ['depth'], strap_drop: ['strap drop', 'drop'],
  front_length: ['front length', 'length front', 'front body length'], armhole: ['armhole', 'arm hole', 'armhole depth'], upper_arm: ['upper arm', 'bicep', 'biceps', 'upper arm width', 'sleeve width'],
  high_hip: ['high hip', 'upper hip'], seat: ['seat', 'hip', 'hips'], back_rise: ['back rise', 'rear rise'], outseam: ['outseam', 'outside leg'],
};
const METHOD_WORDS = {
  high_point_shoulder: ['high point shoulder', 'high point of the shoulder', 'hps', 'from hps'], back_collar: ['back collar', 'from the back collar', 'collar'],
  shoulder_seam: ['shoulder seam', 'from the shoulder seam'], centre_back: ['centre back', 'center back', 'cb'], seam_to_seam: ['seam to seam'],
  flat: ['flat', 'laid flat', 'laid flat one side', 'one side'], around: ['around', 'all the way around', 'circumference', 'round'],
  crotch_seam: ['crotch seam', 'from the crotch seam', 'crotch'], inside: ['inside'], outside: ['outside'], side_seam: ['side seam', 'down the side', 'from the top of the waistband'], other: ['other', 'unknown', 'not recorded'],
};
const lookup = (table, text) => {
  const k = key(text);
  if (!k) return null;
  if (table[k.replace(/ /g, '_')]) return k.replace(/ /g, '_');
  return Object.entries(table).find(([, words]) => words.includes(k))?.[0] || null;
};
export const dimensionFrom = text => lookup(DIM_WORDS, text);
export const methodFrom = text => lookup(METHOD_WORDS, text);
const unitFrom = text => ({ cm: 'cm', centimetres: 'cm', centimeters: 'cm', in: 'in', inch: 'in', inches: 'in', '"': 'in', '″': 'in', mm: 'mm' }[String(text ?? '').trim().toLowerCase()] || null);
const evidenceFrom = text => {
  const k = key(text);
  if (/^(listed|list|published|brand|retailer|shop|size chart|chart|official)/.test(k)) return 'listed';
  if (/^(mine|me|physical|measured|measured by me|my own|own|tape)/.test(k)) return 'physical';
  return null;
};

/** Works out a measurement import against the current data. */
export function planMeasurementImport(text, existing) {
  const { headers, rows } = csvObjects(text);
  const { mapped, unmapped } = mapColumns(headers, MEASUREMENT_COLUMNS);
  const missing = ['catalogue_id', 'dimension', 'value', 'unit', 'evidence'].filter(f => !mapped[f]);
  const items = [], writes = { insert: { measurements: [] }, update: [] };
  const counts = { new: 0, changed: 0, same: 0, skipped: 0 };
  if (missing.length) return { headers, mapped, unmapped, missing, items, writes, counts: { ...counts, skipped: rows.length } };
  const byId = new Map(existing.garments.filter(g => !g.deleted).map(g => [g.catalogue_id, g]));
  const have = existing.measurements.filter(m => !m.deleted);
  const seen = new Set();

  rows.forEach((row, i) => {
    const get = f => (mapped[f] ? String(row[mapped[f]] ?? '').trim() : '');
    const rawId = get('catalogue_id'), id = normalizeId(rawId), g = id && byId.get(id);
    const dimension = dimensionFrom(get('dimension')), unit = unitFrom(get('unit')), evidence = evidenceFrom(get('evidence'));
    const methodText = get('method'), method = methodFrom(methodText);
    const value = Number(get('value').replace(',', '.'));
    const value_mm = unit ? toMm(value, unit) : null;
    const label = `${id || rawId || `Row ${i + 2}`} ${dimension ? DIMENSIONS[dimension].toLowerCase() : get('dimension')}`.trim();
    const problems = [], warnings = [];
    if (!g) problems.push(id ? `${id} isn’t in your closet` : `“${rawId}” isn’t a catalogue ID`);
    if (!dimension) problems.push(`“${get('dimension')}” isn’t a measurement the app knows`);
    if (!unit) problems.push(`Unit “${get('unit')}” should be cm, in or mm`);
    if (!evidence) problems.push(`Say listed or mine (got “${get('evidence')}”)`);
    if (methodText && !method) problems.push(`“${methodText}” isn’t a way of measuring the app knows`);
    if (!methodText) problems.push('Say how it was measured (use “other” and a note if unknown)');
    const config = configFrom(get('config'));
    if (config === null) problems.push(`Worn how “${get('config')}” isn’t understood: leave it empty for as it is now, or use relaxed, cinched, before alteration or planned`);
    if (!problems.length) problems.push(...measurementProblems({ dimension, value_mm, method, evidence }));
    const date = /^\d{4}-\d{2}-\d{2}$/.test(get('measured_on')) ? get('measured_on') : null;
    if (get('measured_on') && !date) warnings.push(`Date “${get('measured_on')}” not understood; left blank`);
    if (problems.length) { counts.skipped += 1; items.push({ id: label, kind: 'skipped', problems, warnings }); return; }
    const sig = `${g.id}|${dimension}|${method}|${evidence}|${value_mm}|${config}`;
    if (seen.has(sig) || have.some(m => `${m.garment_id}|${m.dimension}|${m.method}|${m.evidence}|${m.value_mm}|${m.config || ''}` === sig)) {
      counts.same += 1; items.push({ id: label, kind: 'same' }); return;
    }
    seen.add(sig);
    const older = have.find(m => m.garment_id === g.id && m.dimension === dimension && m.evidence === evidence && m.method === method && (m.config || '') === config);
    if (older) warnings.push(`Replaces the ${evidence === 'listed' ? 'listed' : 'measured'} reading ${(older.value_mm / 10).toFixed(1)} cm as the latest; the old one is kept`);
    if (method === 'other' && !get('note')) warnings.push('Measured “other” way with no note saying how');
    writes.insert.measurements.push({
      id: uuid(), garment_id: g.id, dimension, value_mm, original_value: Number(value.toFixed(2)), original_unit: unit, method, evidence,
      source: get('source').slice(0, 120) || null, measured_on: date, note: get('note').slice(0, 120) || null, config: config || null,
    });
    counts.new += 1;
    items.push({ id: label, kind: 'new', name: `${value} ${unit}${METHODS[method] ? ` · ${METHODS[method].toLowerCase()}` : ''} · ${evidence === 'listed' ? 'listed' : 'mine'}${config ? ` · ${config.replace('_', ' ')}` : ''}`, warnings });
  });
  return { headers, mapped, unmapped, missing, items, writes, counts };
}

export const MEASUREMENT_TEMPLATE = 'ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note,Worn how\nTE-01,Pit to pit,52,cm,Laid flat,Listed,Brand size chart,,,\nTE-01,Body length,70,cm,High point shoulder,Mine,,2026-12-01,,\nTR-01,Waist,38,cm,Laid flat,Mine,,2026-12-01,Side straps pulled in,Cinched\n';
