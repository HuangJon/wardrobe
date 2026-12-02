/**
 * Focused studies: a few pieces, their real photos at full size, and one clear question. Decides
 * how the photos go out (one by one, on sheets of up to 6, or both) and writes the brief.
 */
import { DIMENSIONS, METHODS, readings, dimsFor } from './measure.js';
import { PHOTO_TYPES, VIEWS } from './photos.js';
import { STATUSES, ALTERATION_STATUSES } from '../config/app.js';
import { replyFormat } from './handoff.js';
import { describeReading } from './overview.js';

export const FOCUSED_PER_SHEET = 6;
export const LIMIT = 10;
export const STUDY_TYPES = {
  A: 'Controlled: change one thing, keep everything else the same',
  B: 'Only pieces I own',
  C: 'Creative: pieces I don’t own are allowed, labelled NEW',
};

/**
 * refs: [{ asset, garmentIds: ['TE-01'], view }] chosen for the study; body: [asset].
 * sendAs: 'individual' | 'sheets' | 'both' | 'auto'. bodyOnSheet: put body photos on their own sheet.
 * Returns { mode, files: [{ kind: 'photo'|'sheet', name, title?, refs }], count, over }.
 */
export function planFocusedFiles(refs, body, { sendAs = 'auto', bodyOnSheet = false } = {}) {
  const total = refs.length + (bodyOnSheet ? (body.length ? 1 : 0) : body.length);
  const mode = sendAs === 'auto' ? (refs.length + body.length > LIMIT ? 'sheets' : 'individual') : sendAs;
  const files = [];
  const single = r => ({ kind: 'photo', name: `${r.asset.ref_id}_${r.garmentIds.join('-') || 'photo'}${r.view ? `_${r.view}` : ''}.jpg`, refs: [r] });
  if (mode === 'individual' || mode === 'both') files.push(...refs.map(single));
  if (mode === 'sheets' || mode === 'both') {
    // Keep each piece's photos together, and fill sheets in order.
    const sorted = [...refs].sort((a, b) => String(a.garmentIds[0]).localeCompare(String(b.garmentIds[0])));
    for (let i = 0; i < sorted.length; i += FOCUSED_PER_SHEET) {
      const part = sorted.slice(i, i + FOCUSED_PER_SHEET);
      const ids = [...new Set(part.flatMap(r => r.garmentIds))];
      const n = files.filter(f => f.kind === 'sheet').length + 1;
      files.push({ kind: 'sheet', name: `SHEET-${n}_${ids.join('-').slice(0, 60)}.jpg`, title: `SHEET-${n} · ${ids.join(', ')}`, refs: part });
    }
  }
  if (body.length) {
    if (bodyOnSheet) files.push({ kind: 'sheet', body: true, name: 'BODY_sheet.jpg', title: 'BODY · body reference', refs: body.map(a => ({ asset: a, garmentIds: [], view: null })) });
    else files.push(...body.map(a => ({ kind: 'photo', body: true, name: `BODY_${a.ref_id}.jpg`, refs: [{ asset: a, garmentIds: [], view: null }] })));
  }
  const count = files.length;
  return { mode, files, count, over: count > LIMIT, total };
}

/** How sure the references let anyone be: high needs fit photos and measurements for every piece. */
export function referenceConfidence(pieces, aspirational) {
  if (aspirational.length) return 'exploratory';
  if (!pieces.length) return 'low';
  if (pieces.every(p => p.refs.some(r => r.asset.type === 'fit') && p.measured)) return 'high';
  if (pieces.every(p => p.refs.length && p.measured)) return 'moderate';
  return 'low';
}

/**
 * The brief. pieces: [{ g, refs, item }] where item is the outfit item (role, styling, simulated
 * length) when the study came from an outfit idea.
 */
export function focusedBrief({ code, date, version, type, question, variable, pieces, aspirational, plan, confidence, data }) {
  const cm = mm => `${Number((mm / 10).toFixed(1))} cm`;
  const inch = mm => `${Number((mm / 25.4).toFixed(1))}″`;
  const lines = pieces.map(({ g, refs, item }) => {
    const r = readings(data.measurements, g.id);
    const dims = [...new Set([...dimsFor(g.catalogue_id), ...Object.keys(r)])].filter(d => r[d]);
    const ms = dims.flatMap(d => [r[d].physical, r[d].listed].filter(Boolean).map(m => describeReading(d, m)));
    const alts = data.alterations.filter(a => a.garment_id === g.id && !a.deleted && a.status !== 'validated')
      .map(a => `${a.description} (${ALTERATION_STATUSES[a.status].toLowerCase()}${a.target_mm ? `; target ${cm(a.target_mm)} / ${inch(a.target_mm)}${a.method ? `, ${METHODS[a.method].toLowerCase()}` : ''}` : ''})`);
    const out = [`- ${g.catalogue_id} · ${[g.name, g.brand, g.size_label && `size ${g.size_label}`, g.colour, STATUSES[g.status].toLowerCase()].filter(Boolean).join(' · ')}`];
    if (item) out.push(`  In this outfit: ${item.role}${item.styling ? `, ${item.styling}` : ''}${item.simulated_length_mm ? `; show it at ${cm(item.simulated_length_mm)} / ${inch(item.simulated_length_mm)}${item.simulated_method ? ` (${METHODS[item.simulated_method].toLowerCase()})` : ''}: SIMULATED, not altered yet` : ''}`);
    out.push(ms.length ? `  ${ms.join('\n  ')}` : `  No measurements recorded${g.raw_measurements_text ? `; unchecked notes: ${g.raw_measurements_text}` : ''}.`);
    if (alts.length) out.push(`  Change planned: ${alts.join('; ')}. Photos show it before.`);
    out.push(refs.length ? `  Photos: ${refs.map(x => `${x.asset.ref_id} (${PHOTO_TYPES[x.asset.type] || x.asset.type}${x.view ? `, ${VIEWS[x.view] || x.view}` : ''})`).join(', ')}` : '  Photos: NONE. Work from the description and measurements, mark it approximate, and say so in limitations.');
    return out.join('\n');
  });
  const fileLines = plan.files.map(f => `- ${f.name}${f.kind === 'sheet' ? `: ${f.refs.map(r => `${r.asset.ref_id}${r.garmentIds.length ? ` (${r.garmentIds.join(', ')})` : ''}`).join(', ')}` : ''}`);
  return `FORM · Focused study · ${code}
Exported ${date} from the FORM app (${version}). Study type ${type}: ${STUDY_TYPES[type]}. Reference confidence: ${confidence}.

Question
${question}
${type === 'A' ? `\nThe one thing to change\n${variable || '(not set)'}\nKeep pose, camera, scale and lighting identical between variants.\n` : ''}
Pieces
${lines.join('\n')}
${aspirational.length ? `\nNot owned (label clearly as NEW / aspirational)\n${aspirational.map(a => `- ${a}`).join('\n')}\n` : ''}
Attached (${plan.count} image${plan.count === 1 ? '' : 's'})
${fileLines.join('\n')}
Each photo is named by its reference ID${plan.files.some(f => f.kind === 'sheet') ? '; on sheets the label under each photo gives it' : ''}. My own fit photos show how a piece really sits on me and outrank product photos. Body reference photos are me; use them for proportions, never earlier renders.

Rules for renders
- Use only the pieces above. Never substitute or invent a piece; if a piece lacks a photo, mark it approximate.
- Label every image "CONCEPT RENDER · ${code}" with the variant label.
- Lengths marked SIMULATED aren't altered yet: show them, but say they're simulated.
- List the pieces under every outfit (headwear, base, mid, outer, trousers, footwear, accessories).
- A render shows a look, never proof of fit.

What to send back
${replyFormat(code, { focused: true })}
`;
}

/**
 * What to draw for each file, in a form that can be saved with the study and redrawn later:
 * photos by reference ID, sheets as labelled cells.
 */
export function fileSpecs(plan, garmentName) {
  return plan.files.map(f => (f.kind === 'photo'
    ? { kind: 'photo', name: f.name, ref: f.refs[0].asset.ref_id }
    : {
      kind: 'sheet', name: f.name, title: f.title, layout: f.body ? 'body' : 'focused',
      cells: f.refs.map(r => ({ ref: r.asset.ref_id, id: f.body ? r.asset.ref_id : `${r.garmentIds.join(' + ')}`, name: f.body ? 'Body reference' : `${r.asset.ref_id}${r.view ? ` · ${VIEWS[r.view] || r.view}` : ''}`, note: '' })),
    }));
}
