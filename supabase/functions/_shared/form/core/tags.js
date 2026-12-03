// Copied from js/core/tags.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** Vibe tags ("rockstar", "quiet tailoring"): lower case, trimmed, no repeats, at most 20 of 30 letters. */
export const MAX_TAGS = 20, MAX_TAG = 30;

export function cleanTags(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]/);
  const out = [];
  for (const raw of list) {
    const t = String(raw ?? '').trim().replace(/^#/, '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MAX_TAG).trim();
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** Every tag in use on pieces and looks, most used first: [{ tag, count }]. */
export function allTags(data) {
  const counts = new Map();
  for (const row of [...(data.garments || []), ...(data.outfits || [])]) {
    if (row.deleted) continue;
    for (const t of row.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
export const sameTags = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
