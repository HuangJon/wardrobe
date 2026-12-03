// Copied from js/core/overview.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * The whole-wardrobe overview: a cheap first pass for ChatGPT before any focused study. The
 * written brief carries the detail for every piece; labelled overview sheets carry the look.
 */
import { GROUPS, groupOf, compareIds, PREFIXES } from './ids.js';
import { DIMENSIONS, METHODS, readings, keyDimsFor, dimsFor } from './measure.js';
import { mainPhoto } from './photos.js';
import { STATUSES, ALTERATION_STATUSES } from '../config/app.js';
import { replyFormat } from './handoff.js';

export const OVERVIEW_PER_SHEET = 20;
export const ATTACHMENT_LIMIT = 10;

/** Pieces in scope, in catalogue order, each with its main photo (or null). */
export function overviewPieces(data, { arriving = false, wishlist = false, groups = null } = {}) {
  const statuses = new Set(['owned', 'to_sell', ...(arriving ? ['arriving'] : []), ...(wishlist ? ['wishlist'] : [])]);
  return data.garments
    .filter(g => !g.deleted && statuses.has(g.status) && (!groups || groups.includes(groupOf(g.category))))
    .sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id))
    .map(g => ({ g, group: groupOf(g.category), photo: mainPhoto(g.id, data.garment_assets, data.assets) }));
}

const KIND_GROUPS = [
  { label: 'Tops', keys: ['tops'] }, { label: 'Bottoms', keys: ['bottoms'] }, { label: 'Outerwear', keys: ['outer'] },
  { label: 'Shoes and bags', keys: ['shoes', 'bags'] }, { label: 'Accessories', keys: ['acc'] },
];
/** Sheets of up to `per` photos, grouped by kind, named SHEET-1…; pieces without photos stay out. */
export function planOverviewSheets(pieces, per = OVERVIEW_PER_SHEET) {
  const sheets = [];
  for (const kind of KIND_GROUPS) {
    const withPhoto = pieces.filter(p => kind.keys.includes(p.group) && p.photo);
    const parts = Math.ceil(withPhoto.length / per);
    for (let i = 0; i < parts; i += 1) {
      sheets.push({ name: `SHEET-${sheets.length + 1}`, title: parts > 1 ? `${kind.label} (${i + 1} of ${parts})` : kind.label, pieces: withPhoto.slice(i * per, (i + 1) * per) });
    }
  }
  return sheets;
}

/** Body photos either go one by one or share one sheet; either way they count toward the limit. */
export const attachments = (sheets, bodyCount, bodyOnSheet) => sheets.length + (bodyCount ? (bodyOnSheet ? 1 : bodyCount) : 0);

const cm = mm => `${Number((mm / 10).toFixed(1))} cm`;
const inch = mm => `${Number((mm / 25.4).toFixed(1))}″`;
/** One measurement in both units, saying who measured it and how. */
export function describeReading(dim, m) {
  return `${DIMENSIONS[dim] || dim} ${cm(m.value_mm)} / ${inch(m.value_mm)} (${m.evidence === 'physical' ? 'measured by me' : 'listed'}${m.method ? `, ${METHODS[m.method].toLowerCase()}` : ', method not recorded'})`;
}

function pieceLines(p, data) {
  const g = p.g;
  const facts = [g.name, g.product_name && g.product_name !== g.name && `“${g.product_name}”`, g.brand, g.size_label && `size ${g.size_label}`, g.colour, STATUSES[g.status].toLowerCase(), g.qty > 1 && `×${g.qty}`, g.season, g.materials && `made of ${g.materials}`, (g.tags || []).length && `vibes: ${g.tags.join(', ')}`].filter(Boolean).join(' · ');
  const r = readings(data.measurements, g.id);
  const dims = [...new Set([...keyDimsFor(g.catalogue_id), ...dimsFor(g.catalogue_id)])].filter(d => r[d]);
  const ms = dims.map(d => describeReading(d, r[d].physical || r[d].listed));
  const alts = data.alterations.filter(a => a.garment_id === g.id && !a.deleted && a.status !== 'validated')
    .map(a => `${a.description} (${ALTERATION_STATUSES[a.status].toLowerCase()}${a.target_mm ? `; target ${cm(a.target_mm)} / ${inch(a.target_mm)}` : ''}${a.status === 'proposed' || a.status === 'scheduled' ? '; not done yet, so photos show it before' : ''})`);
  const out = [`- ${g.catalogue_id} · ${facts}${p.photo ? '' : ' · no photo yet'}`];
  if (ms.length) out.push(`  ${ms.join(' · ')}`);
  else if (g.raw_measurements_text) out.push(`  Notes on measurements (unchecked): ${g.raw_measurements_text}`);
  if (alts.length) out.push(`  Change planned: ${alts.join('; ')}`);
  if (/unconfirm|to confirm|unsure|unknown|\?/i.test(g.verification || '')) out.push(`  Identity not confirmed: ${g.verification}`);
  return out.join('\n');
}

/** The brief to paste into ChatGPT. Plain text; every fact comes from the app. */
export function overviewBrief({ code, date, version, question, pieces, sheets, body, bodyOnSheet, scope, data }) {
  const count = attachments(sheets, body.length, bodyOnSheet);
  const sheetLines = sheets.map(s => `- ${s.name} ${s.title}: ${s.pieces.map(p => p.g.catalogue_id).join(', ')}`);
  const bodyLines = body.length ? (bodyOnSheet
    ? [`- BODY sheet: ${body.map(b => b.ref_id).join(', ')} (body reference, same scale)`]
    : body.map(b => `- BODY_${b.ref_id}.jpg: body reference`)) : [];
  const missing = pieces.filter(p => !p.photo).map(p => p.g.catalogue_id);
  const kinds = GROUPS.map(gr => {
    const ps = pieces.filter(p => p.group === gr.key);
    return ps.length ? `${gr.label}\n${ps.map(p => pieceLines(p, data)).join('\n')}` : '';
  }).filter(Boolean);
  return `FORM · Whole-wardrobe overview · ${code}
Exported ${date} from the FORM app (${version}). ${pieces.length} pieces: ${scope}.

What I'd like
${question}

How to read this
- Every piece has a permanent catalogue ID (like TE-04). Use only these IDs, and never invent a piece. Anything I don't own, write as "NEW: description".
- Status: owned; arriving = ordered, not here yet; wishlist = I don't own it.
- Measurements say who took them ("measured by me" or "listed" by the brand) and how. Lengths taken different ways can't be compared.
- A planned change is a target, not done; photos show the piece before it.
- The sheets are small photos for colour, texture and silhouette. Don't judge fit from them; use the measurements.

Attached (${count} image${count === 1 ? '' : 's'})
${[...sheetLines, ...bodyLines].join('\n') || '- None'}
${missing.length ? `No photo yet: ${missing.join(', ')}` : 'Every piece has a photo.'}

The wardrobe
${kinds.join('\n\n')}

What to send back
${replyFormat(code)}
`;
}

/** Labels for a piece on a sheet: its ID and a short name. */
export const sheetLabel = g => ({ id: g.catalogue_id, name: g.name.length > 26 ? `${g.name.slice(0, 25)}…` : g.name, kind: PREFIXES[g.category] });
