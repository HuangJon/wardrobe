// Copied from js/core/handoff.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * What assistants send back: the "handoff". The brief tells them this exact format; this checks a
 * pasted one, explains any problem in plain words, and works out what importing it would add.
 * Garments are never created from a handoff, unknown IDs are flagged, claims start unreviewed,
 * suggested changes become a to-do list, and the same handoff never imports twice.
 */
import { normalizeId, groupOf, parseId, uuid } from './ids.js';
import { METHODS } from './measure.js';

export const SCHEMA_VERSION = 1;
/** How each kind of finding reads in the app. */
export const EVIDENCE_LABELS = { user_confirmed: 'you said so', physical_measurement: 'measured', physical_fitting: 'tried on', published_spec: 'from a size chart', assistant_unverified: 'not checked', concept_visualisation: 'from a render', hypothesis: 'a guess', aspirational: 'an aim', pending_alteration: 'after a planned alteration' };
export const EVIDENCE = ['user_confirmed', 'physical_measurement', 'physical_fitting', 'published_spec', 'assistant_unverified', 'concept_visualisation', 'hypothesis', 'aspirational', 'pending_alteration'];
export const ROLES = ['headwear', 'base', 'mid', 'outer', 'trousers', 'footwear', 'accessory', 'bag'];
const ROLE_FOR_GROUP = { tops: 'base', outer: 'outer', bottoms: 'trousers', shoes: 'footwear', bags: 'bag', acc: 'accessory' };

/** The reply format, as written into every brief. */
export function replyFormat(studyCode, { focused = false, author = 'chatgpt' } = {}) {
  const example = {
    schema_version: SCHEMA_VERSION, handoff_id: 'HO-YYYYMMDD-01', author, study_id: studyCode,
    observations: [{ text: 'One finding in a sentence or two.', evidence_type: 'hypothesis', garment_ids: ['TE-01'] }],
    outfit_drafts: [{ client_id: 'draft-1', name: 'Short name', why: 'Why it works', items: [{ id: 'TE-01', role: 'base' }, { new: 'NEW: black leather loafer', role: 'footwear' }] }],
    ...(focused ? {
      variants: [{ client_id: 'draft-1', label: 'A', user_rank: null, user_comment: null, limitations: 'What the render can’t show' }],
      proposals: [{ target: 'TE-01', operation: 'set_alteration_target', value: { dimension: 'length', length_mm: 610, method: 'high_point_shoulder' }, evidence: 'Why' }],
      ...(author === 'claude' ? {} : { pending_assets: [{ filename: 'variant-a.png', type: 'render', variant: 'draft-1' }] }),
    } : {}),
    limitations: ['Anything you couldn’t judge from these photos.'],
  };
  return `Reply with your analysis in words first. Then, at the very end, one JSON block exactly in this shape, so it can be pasted into the app:

${JSON.stringify(example, null, 2)}

Rules for the JSON:
- Use today’s date in handoff_id (HO-YYYYMMDD-01; -02 for a second reply the same day).
- garment_ids and items[].id are catalogue IDs from this brief only. Never invent an ID. Anything I don't own is { "new": "NEW: description" }.
- evidence_type is one of: hypothesis, concept_visualisation, assistant_unverified, published_spec, user_confirmed (only for something I said in this chat).
- role is one of: ${ROLES.join(', ')}.${focused ? `
- Lengths are whole millimetres, with method one of: ${Object.keys(METHODS).join(', ')}.
- proposals are suggestions only; I decide. Use operation "set_alteration_target", "add_measurement", "update_note" or "other".` : ''}`;
}

/** Pulls the JSON object out of a pasted reply (with or without ```json fences or words around it). */
export function extractJson(text) {
  const s = String(text ?? '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const body = fenced ? fenced[1] : s;
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0) return { error: 'There’s no JSON block in what was pasted. Copy the whole reply, including the part in { }.' };
  if (end <= start) return { error: 'The JSON block is cut off or has a typo, so it can’t be read. Ask the assistant to send just the JSON block again.' };
  try { return { value: JSON.parse(body.slice(start, end + 1)) }; } catch {
    return { error: 'The JSON block is cut off or has a typo, so it can’t be read. Ask the assistant to send just the JSON block again.' };
  }
}

/** Keys sorted, so the same content always gives the same checksum whatever the order. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}

const str = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const nextCode = (prefix, codes, date) => {
  const day = date.replace(/-/g, '');
  let max = 0;
  for (const c of codes) { const m = new RegExp(`^${prefix}-${day}-(\\d{2})$`).exec(c || ''); if (m) max = Math.max(max, Number(m[1])); }
  return `${prefix}-${day}-${String(max + 1).padStart(2, '0')}`;
};
export const nextStudyCode = (studies, date) => nextCode('ST', studies.map(s => s.study_code), date);
export const nextHandoffCode = (handoffs, date) => nextCode('HO', handoffs.map(h => h.handoff_code), date);
export function nextLookId(outfits) {
  let max = 0;
  for (const o of outfits) { const m = /^LOOK-(\d+)$/.exec(o.look_id || ''); if (m) max = Math.max(max, Number(m[1])); }
  return `LOOK-${String(max + 1).padStart(3, '0')}`;
}

/**
 * Checks a parsed handoff against the app's data and works out the import.
 * Returns { errors, warnings, already, summary, writes, pending }. Nothing is saved here.
 */
export function planHandoff(h, data, { sha, today }) {
  const errors = [], warnings = [], kept = [];
  const empty = { errors, warnings, already: null, summary: {}, writes: { insert: {} }, pending: [] };
  if (!h || typeof h !== 'object' || Array.isArray(h)) { errors.push('That isn’t a handoff.'); return empty; }
  if (h.schema_version !== SCHEMA_VERSION) { errors.push(`This handoff says schema_version ${JSON.stringify(h.schema_version ?? null)}; the app reads version ${SCHEMA_VERSION}. Ask for it in the format from the brief.`); return empty; }
  const byCode = data.handoffs.find(x => (h.handoff_id && x.handoff_code === h.handoff_id) || x.content_sha256 === sha);
  if (byCode) return { ...empty, already: byCode.handoff_code };

  const garmentsById = new Map(data.garments.filter(g => !g.deleted).map(g => [g.catalogue_id, g]));
  const known = raw => { const id = normalizeId(raw); return id && garmentsById.get(id) ? id : null; };
  const study = h.study_id ? data.studies.find(s => s.study_code === String(h.study_id).trim()) : null;
  if (h.study_id && !study) warnings.push(`Study ${h.study_id} isn’t in the app, so this is imported on its own.`);
  if (!h.study_id) warnings.push('No study named; imported on its own.');
  let code = str(h.handoff_id, 20);
  if (!code || !/^HO-\d{8}-\d{2}$/.test(code)) {
    code = nextHandoffCode(data.handoffs, today);
    warnings.push(`No usable handoff ID; this one is ${code}.`);
  }
  const author = ['chatgpt', 'claude', 'me'].includes(h.author) ? h.author : 'chatgpt';
  const handoffId = uuid(), studyId = study?.id || null;
  const writes = { insert: { handoffs: [{ id: handoffId, handoff_code: code, study_id: studyId, author, schema_version: SCHEMA_VERSION, raw: h, content_sha256: sha }], observations: [], outfits: [], outfit_items: [], study_variants: [], suggestions: [] } };

  // Observations: kept as claims to review, never as facts.
  for (const [i, o] of (Array.isArray(h.observations) ? h.observations : []).entries()) {
    const text = str(o?.text, 2000);
    if (!text) { warnings.push(`Observation ${i + 1} has no text; left out.`); continue; }
    let ev = EVIDENCE.includes(o.evidence_type) ? o.evidence_type : 'assistant_unverified';
    if (!EVIDENCE.includes(o.evidence_type)) warnings.push(`Observation ${i + 1}: evidence “${o.evidence_type ?? 'none'}” isn’t a known kind; marked unverified.`);
    if (ev === 'physical_measurement' || ev === 'physical_fitting') { ev = 'assistant_unverified'; warnings.push(`Observation ${i + 1} claims physical evidence; only you can record that, so it’s marked unverified.`); }
    const ids = (Array.isArray(o.garment_ids) ? o.garment_ids : []).map(String);
    const bad = ids.filter(x => !known(x));
    if (bad.length) warnings.push(`Observation ${i + 1} mentions ${bad.join(', ')}, not in your catalogue.`);
    writes.insert.observations.push({ id: uuid(), handoff_id: handoffId, study_id: studyId, author, attributed_to: o.attributed_to === 'user' ? 'user' : 'assistant', text, evidence_type: ev, garment_refs: ids.map(known).filter(Boolean).slice(0, 40), review_state: 'unreviewed' });
  }

  // Outfit drafts become concept looks. Unknown IDs are flagged and kept as a note to check.
  const lookIds = [...data.outfits];
  const draftOutfit = new Map();
  // A study of a look often sends that same look back as a styling variant: keep it with the look, don't copy it.
  const studied = study?.snapshot?.outfit_id ? data.outfits.find(o => o.id === study.snapshot.outfit_id && !o.deleted) : null;
  const pieceSet = list => [...new Set(list)].sort().join('|');
  const studiedSet = studied ? pieceSet(data.outfit_items.filter(x => x.outfit_id === studied.id && !x.deleted).map(x => x.garment_id || `?${x.aspirational}`)) : null;
  for (const [i, d] of (Array.isArray(h.outfit_drafts) ? h.outfit_drafts : []).entries()) {
    const items = Array.isArray(d?.items) ? d.items : [];
    if (!items.length) { warnings.push(`Outfit idea ${i + 1} has no pieces; left out.`); continue; }
    if (studied && items.every(it => it?.id != null && known(it.id)) && pieceSet(items.map(it => garmentsById.get(known(it.id)).id)) === studiedSet) {
      draftOutfit.set(str(d.client_id, 60) || `draft-${i + 1}`, studied.id);
      kept.push(`${str(d.name, 80) || `Idea ${i + 1}`} uses the same pieces as ${studied.look_id}, so it stays with that look.`);
      continue;
    }
    const look_id = nextLookId(lookIds);
    const outfitId = uuid();
    lookIds.push({ look_id });
    const name = str(d.name, 80) || `Idea ${i + 1}`;
    writes.insert.outfits.push({ id: outfitId, look_id, name, status: 'concept', notes: str(d.why, 2000), handoff_id: handoffId });
    draftOutfit.set(str(d.client_id, 60) || `draft-${i + 1}`, outfitId);
    for (const [j, it] of items.entries()) {
      const id = it?.id != null ? known(it.id) : null;
      let role = ROLES.includes(it?.role) ? it.role : null;
      if (it?.id != null && !id) {
        warnings.push(`${name}: ${it.id} isn’t in your catalogue; kept as a note to check, not added as a piece.`);
        writes.insert.outfit_items.push({ id: uuid(), outfit_id: outfitId, aspirational: `CHECK: ${String(it.id).slice(0, 60)}`, role: role || 'accessory', layer_order: j });
        continue;
      }
      if (id) {
        role ||= ROLE_FOR_GROUP[groupOf(parseId(id).prefix)];
        writes.insert.outfit_items.push({ id: uuid(), outfit_id: outfitId, garment_id: garmentsById.get(id).id, role, layer_order: j, styling: str(it.styling, 60) });
      } else {
        const label = str(it?.new, 116);
        if (!label) { warnings.push(`${name}: piece ${j + 1} has no ID and no description; left out.`); continue; }
        writes.insert.outfit_items.push({ id: uuid(), outfit_id: outfitId, aspirational: /^NEW:/i.test(label) ? label : `NEW: ${label}`, role: role || 'accessory', layer_order: j });
      }
    }
  }

  // Variants belong to a study.
  for (const [i, v] of (Array.isArray(h.variants) ? h.variants : []).entries()) {
    if (!studyId) { warnings.push('Variants need a study in the app; they were left out.'); break; }
    const client = str(v?.client_id, 60) || `variant-${i + 1}`;
    if (data.study_variants.some(x => x.study_id === studyId && x.client_id === client)) { warnings.push(`Variant ${client} is already in this study.`); continue; }
    const rank = Number.isInteger(v.user_rank) && v.user_rank > 0 && v.user_rank < 100 ? v.user_rank : null;
    writes.insert.study_variants.push({ id: uuid(), study_id: studyId, client_id: client, label: str(v.label, 40) || client, outfit_id: draftOutfit.get(client) || null, user_rank: rank, user_comment: str(v.user_comment, 2000), limitations: str(v.limitations, 2000) });
  }

  // Suggested changes: a to-do list, never applied by themselves.
  for (const [i, p] of (Array.isArray(h.proposals) ? h.proposals : []).entries()) {
    const target = p?.target != null ? known(p.target) : null;
    if (!target) { warnings.push(`Suggestion ${i + 1} is for ${p?.target ?? 'nothing'}, not in your catalogue; left out.`); continue; }
    const key = str(p.idempotency_key, 120) || `${code}-${i + 1}`;
    if (data.suggestions.some(s => s.idempotency_key === key)) { warnings.push(`Suggestion ${key} was imported before.`); continue; }
    writes.insert.suggestions.push({ id: uuid(), handoff_id: handoffId, study_id: studyId, target, operation: str(p.operation, 60) || 'other', value: p.value ?? null, evidence: str(typeof p.evidence === 'string' ? p.evidence : JSON.stringify(p.evidence_refs ?? ''), 500), idempotency_key: key, state: 'open' });
  }

  const pending = (Array.isArray(h.pending_assets) ? h.pending_assets : []).map(a => ({ filename: str(a?.filename, 200), type: a?.type === 'render' ? 'render' : 'render', variant: str(a?.variant, 60) })).filter(a => a.filename);
  const limitations = (Array.isArray(h.limitations) ? h.limitations : []).map(x => str(x, 300)).filter(Boolean);
  const summary = {
    code, study: study?.study_code || null, author,
    observations: writes.insert.observations.length, outfits: writes.insert.outfits.length,
    variants: writes.insert.study_variants.length, suggestions: writes.insert.suggestions.length,
    limitations, pending: pending.length, kept,
  };
  if (!summary.observations && !summary.outfits && !summary.variants && !summary.suggestions) errors.push('This handoff has nothing the app can import.');
  return { errors, warnings, already: null, summary, writes, pending };
}
