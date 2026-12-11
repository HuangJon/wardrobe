// Copied from js/core/wear-notes.js by tools/sync-functions.mjs. Edit the original, then run it again.
/*
 * How you wore it: notes on a photo of you, about particular pieces ("the waist sat at my hips",
 * "the hem pooled on the shoe"). They are what you saw while wearing it, kept apart from
 * measurements: a study may use them as observations, never as a size or a fixed rule.
 */
export const ABOUT = {
  waist: 'Where the waist sat', rise: 'Rise', length: 'Length', hem: 'Hem and break', shoulder: 'Shoulders', sleeve: 'Sleeves',
  chest: 'Chest and body', drape: 'Drape', layering: 'Layering', comfort: 'Comfort', other: 'Other',
};

/** Notes on one photo, oldest first. */
export const notesOnPhoto = (assetId, data) => (data.observations || []).filter(o => !o.deleted && o.asset_id === assetId)
  .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

/** Notes about one piece across all photos, newest photo first, each with its photo. */
export function notesOnPiece(g, data) {
  const assets = new Map((data.assets || []).filter(a => !a.deleted).map(a => [a.id, a]));
  return (data.observations || []).filter(o => !o.deleted && o.asset_id && assets.has(o.asset_id) && (o.garment_refs || []).includes(g.catalogue_id))
    .map(o => ({ o, a: assets.get(o.asset_id) }))
    .sort((x, y) => String(y.a.captured_on || y.a.created_at).localeCompare(String(x.a.captured_on || x.a.created_at)));
}

/** The writes for a new note. Pieces by catalogue ID; at least the text is needed. */
export function wearNoteWrites({ id, assetId, about = 'other', text, pieces = [] }) {
  const t = String(text || '').trim();
  if (!t) return { error: 'Write what you noticed first.' };
  if (!ABOUT[about]) return { error: 'Choose what it’s about.' };
  return { insert: { observations: [{ id, asset_id: assetId, about, text: t.slice(0, 2000), garment_refs: [...new Set(pieces)].slice(0, 40), author: 'me', attributed_to: 'user', evidence_type: 'physical_fitting', review_state: 'endorsed' }] } };
}

/** One line per note for a study brief: what was seen when worn, labelled as such. */
export const briefLines = (g, data) => notesOnPiece(g, data).slice(0, 6)
  .map(({ o, a }) => `${ABOUT[o.about] || 'Note'}: ${o.text} (worn${a.captured_on ? ` ${a.captured_on}` : ''}, ${a.ref_id}; an observation, not a measurement)`);
