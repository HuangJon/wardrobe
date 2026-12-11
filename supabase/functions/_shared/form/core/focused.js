// Copied from js/core/focused.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Focused studies: a few pieces, their real photos at full size, and one clear question. Decides
 * how the photos go out (one by one, on sheets of up to 6, or both) and writes the brief.
 */
import { DIMENSIONS, METHODS, readings, dimsFor } from './measure.js';
import { PHOTO_TYPES, VIEWS } from './photos.js';
import { STATUSES, ALTERATION_STATUSES } from '../config/app.js';
import { replyFormat } from './handoff.js';
import { describeReading } from './overview.js';
import { briefLines as wornLines } from './wear-notes.js';

export const FOCUSED_PER_SHEET = 6;
export const LIMIT = 10;
/** Ready-made questions. Each sets the kind of study and what to ask for back. */
export const QUESTIONS = {
  ways: { type: 'B', label: 'Best way to wear it', text: 'Show 2 or 3 ways to wear this look on me (tucks, layering, proportions) and say which balances best, and why.', want: '2 or 3 variants' },
  ab: { type: 'A', label: 'Change one thing', text: 'Which works better on me, A or B? Change only the one thing below.', want: '2 variants, identical except for the one change' },
  missing: { type: 'C', label: 'What’s missing?', text: 'What would complete this look? Suggest one or two pieces I don’t own, show them labelled NEW, and say what each adds.', want: '2 or 3 variants' },
  own: { type: null, label: 'My own question', text: '', want: '' },
};
const PURPOSE = { fit: 'how it really sits on me (the authority for fit on my body)', flat_lay: 'its true shape laid flat', product: 'construction, colour, fabric appearance and details', retailer: 'construction, colour, fabric appearance and details', model: 'the intended silhouette and how the material behaves; never my fit, anatomy, pose, styling or size', outfit: 'how I’ve worn it', inspiration: 'mood only, not a piece', render: 'an earlier render; never use it as proof of anything' };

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
  if (body.length) {
    if (bodyOnSheet) files.push({ kind: 'sheet', body: true, name: 'BODY_sheet.jpg', title: 'BODY · body reference', refs: body.map(a => ({ asset: a, garmentIds: [], view: null })) });
    else files.push(...body.map(a => ({ kind: 'photo', body: true, name: `BODY_${a.ref_id}.jpg`, refs: [{ asset: a, garmentIds: [], view: null }] })));
  }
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
  // Number every file so the brief can say what each one is for.
  files.forEach((f, i) => { f.n = i + 1; f.name = `${String(i + 1).padStart(2, '0')}_${f.name}`; });
  const count = files.length;
  return { mode, files, count, over: count > LIMIT, total };
}

/** How sure the references let anyone be: high needs fit photos and measurements for every piece. */
export function referenceConfidence(pieces, aspirational) {
  // A piece not bought yet can only be shown from shop photos: the result is a try-out, not a record.
  if (aspirational.length || pieces.some(p => p.g?.status === 'wishlist')) return 'exploratory';
  if (!pieces.length) return 'low';
  if (pieces.every(p => p.refs.some(r => r.asset.type === 'fit') && p.measured)) return 'high';
  if (pieces.every(p => p.refs.length && p.measured)) return 'moderate';
  return 'low';
}

/**
 * The brief. pieces: [{ g, refs, item }] where item is the outfit item (role, styling, simulated
 * length) when the study came from an outfit idea.
 */
export function focusedBrief({ code, date, version, type, question, variable, pieces, aspirational, plan, confidence, data, audience = 'chatgpt', want = '' }) {
  const cm = mm => `${Number((mm / 10).toFixed(1))} cm`;
  const inch = mm => `${Number((mm / 25.4).toFixed(1))}″`;
  const lines = pieces.map(({ g, refs, item }) => {
    const r = readings(data.measurements, g.id);
    const dims = [...new Set([...dimsFor(g.catalogue_id), ...Object.keys(r)])].filter(d => r[d]);
    const ms = dims.flatMap(d => [r[d].physical, r[d].listed].filter(Boolean).map(m => describeReading(d, m)));
    const alts = data.alterations.filter(a => a.garment_id === g.id && !a.deleted && a.status !== 'validated')
      .map(a => `${a.description} (${ALTERATION_STATUSES[a.status].toLowerCase()}${a.target_mm ? `; target ${cm(a.target_mm)} / ${inch(a.target_mm)}${a.method ? `, ${METHODS[a.method].toLowerCase()}` : ''}` : ''})`);
    const out = [`- ${g.catalogue_id} · ${[g.name, g.brand, g.size_label && `size ${g.size_label}`, g.colour, STATUSES[g.status].toLowerCase()].filter(Boolean).join(' · ')}`];
    if (g.status === 'wishlist') out.push('  NOT OWNED YET (on my wishlist): show it from its product and model photos and listed measurements, label it as a try-out, and say so in limitations.');
    if (g.product_name && g.product_name !== g.name) out.push(`  Official product name: ${g.product_name}`);
    if (g.materials) out.push(`  Made of: ${g.materials}`);
    if ((g.tags || []).length || g.product_code) out.push(`  ${[(g.tags || []).length ? `Vibes: ${g.tags.join(', ')}` : '', g.product_code ? `Product code: ${g.product_code}` : ''].filter(Boolean).join(' · ')}`);
    if (item) out.push(`  In this outfit: ${item.role}${item.styling ? `, ${item.styling}` : ''}${item.simulated_length_mm ? `; show it at ${cm(item.simulated_length_mm)} / ${inch(item.simulated_length_mm)}${item.simulated_method ? ` (${METHODS[item.simulated_method].toLowerCase()})` : ''}: SIMULATED, not altered yet` : ''}`);
    out.push(ms.length ? `  ${ms.join('\n  ')}` : `  No measurements recorded${g.raw_measurements_text ? `; unchecked notes: ${g.raw_measurements_text}` : ''}.`);
    if (alts.length) out.push(`  Change planned: ${alts.join('; ')}. Photos show it before.`);
    const worn = wornLines(g, data);
    if (worn.length) out.push(`  How I've seen it worn: ${worn.join(' | ')}`);
    out.push(refs.length ? `  Photos: ${refs.map(x => `${x.asset.ref_id} (${PHOTO_TYPES[x.asset.type] || x.asset.type}${x.view ? `, ${VIEWS[x.view] || x.view}` : ''})`).join(', ')}` : '  Photos: NONE. Work from the description and measurements, mark it approximate, and say so in limitations.');
    return out.join('\n');
  });
  const nameOf = id => data.garments.find(g => g.catalogue_id === id)?.name || '';
  const what = r => (r.garmentIds.length ? `${r.garmentIds.map(id => `${id} ${nameOf(id)}`).join(' + ')}, ${VIEWS[r.view] || PHOTO_TYPES[r.asset.type] || 'photo'}` : 'me');
  // An approved reference is sent as it is: say so, so it isn't remade or changed.
  const approvedNote = refs => { const ap = refs.map(r => r.asset).filter(a => a.approved_label); return ap.length ? ` Approved reference${ap.length === 1 ? '' : 's'}: ${ap.map(a => `${a.ref_id} = ${a.approved_label}${a.approved_role === 'fallback' ? ' (fallback)' : ''}`).join(', ')}. Use as given; don't remake, retouch or replace.` : ''; };
  const fileLines = plan.files.map(f => `${fileLine(f)}${approvedNote(f.refs)}`);
  function fileLine(f) {
    if (f.body && f.kind === 'photo') return f.refs[0].asset.canvas ? `Image ${f.n} (${f.name}): this is me, BODY-01 (${f.refs[0].asset.ref_id}), the only editing canvas. Put the clothes on this body without reshaping it.` : `Image ${f.n} (${f.name}): this is me, body reference ${f.refs[0].asset.ref_id}. Use it for my proportions and build.`;
    if (f.body) return `Image ${f.n} (${f.name}): a sheet of my body reference photos (${f.refs.map(r => r.asset.ref_id).join(', ')}). Use them for my proportions and build.`;
    if (f.kind === 'photo') { const r = f.refs[0], a = r.asset; const model = a.type === 'model' ? ` Model ${a.model_height_mm ? `${a.model_height_mm / 10} cm` : 'height unknown'}, wearing ${a.size_shown ? `size ${a.size_shown}` : 'an unknown size'}${a.match && a.match !== 'exact' ? ` (${a.match.replace('other_', 'other ')}, supporting only)` : ''}.` : ''; return `Image ${f.n} (${f.name}): ${a.ref_id}, ${what(r)}.${model} Use it for ${PURPOSE[a.type] || 'reference'}.`; }
    return `Image ${f.n} (${f.name}): a sheet of ${f.refs.length} photos, labelled under each: ${f.refs.map(r => `${r.asset.ref_id} (${r.garmentIds.join(', ')})`).join(', ')}.`;
  }
  const missingPhotos = pieces.filter(p => !p.refs.length).map(p => p.g.catalogue_id);
  const forClaude = audience === 'claude';
  const asks = forClaude
    ? `What I want back
- Don't make images. Read the photos and measurements: proportions, how the pieces relate on my build, what to try physically, and anything I should measure first.
- Say what's established (my measurements, my fit photos) and what's a hypothesis.`
    : `What I want back
- ${want || '2 or 3 variants'}. Full length, front view, plain light background, the same framing and pose for every variant.
- Use image 1${plan.files[0]?.body ? '' : ' (if it is me)'} as me; take each piece from its own images above and nothing else.${missingPhotos.length ? `\n- No photo for ${missingPhotos.join(', ')}: draw it from the description, mark it approximate.` : ''}

Rules for renders
- Use only the pieces above. Never substitute or invent a piece; if a piece lacks a photo, mark it approximate.
- Label every image "CONCEPT RENDER · ${code}" with the variant label.
- Lengths marked SIMULATED aren't altered yet: show them, but say they're simulated.
- List the pieces under every outfit (headwear, base, mid, outer, trousers, footwear, accessories).
- A render shows a look, never proof of fit.
- Never move a model's anatomy, pose, styling or size onto me. My own fit photos outrank model photos; the measurements for my size constrain both.
- Check in this order: my body first, then the silhouette against my photos and the model photos separately, then dimensions, material, construction and how it sits.
- If a key part of a piece's silhouette can't be judged from these images, say so and hold, rather than guessing.`;
  return `FORM · Focused study · ${code}
Exported ${date} from the FORM app (${version}). Study type ${type}: ${STUDY_TYPES[type]}. Reference confidence: ${confidence}.

Question
${question}
${type === 'A' ? `\nThe one thing to change\n${variable || '(not set)'}\nKeep pose, camera, scale and lighting identical between variants.\n` : ''}
Pieces
${lines.join('\n')}
${aspirational.length ? `\nNot owned (label clearly as NEW / aspirational)\n${aspirational.map(a => `- ${a}`).join('\n')}\n` : ''}
Images, in the order attached (${plan.count})
${plan.count ? fileLines.join('\n') : 'None attached. Work from the descriptions and measurements, and say what that limits.'}
My own fit photos outrank product photos. ${plan.files.some(f => f.body) ? 'Body reference photos are me; use them for proportions, never earlier renders.' : 'There is no body photo of me, so proportions are approximate.'}

${asks}

What to send back
${replyFormat(code, { focused: true, author: audience })}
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
