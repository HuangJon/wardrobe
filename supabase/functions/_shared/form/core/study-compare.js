// Copied from js/core/study-compare.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Comparing a study's variants: shortlisted ones first, then by your rank. Ties are allowed (two
 * variants can both be 2nd) and so is no rank at all. Rank, shortlist and the three scores stay
 * separate: none is worked out from another.
 */
const ord = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

/** [{ v, place }] in comparing order. place: "1st", "Tied 2nd" or "No rank". */
export function compareOrder(variants, { shortlistOnly = false } = {}) {
  const live = variants.filter(v => !v.deleted && (!shortlistOnly || v.shortlisted));
  const count = new Map();
  for (const v of live) if (Number.isInteger(v.user_rank)) count.set(v.user_rank, (count.get(v.user_rank) || 0) + 1);
  const rank = v => (Number.isInteger(v.user_rank) ? v.user_rank : Infinity);
  return live
    .sort((a, b) => Boolean(b.shortlisted) - Boolean(a.shortlisted) || rank(a) - rank(b) || String(a.label).localeCompare(String(b.label), 'en', { numeric: true }))
    .map(v => ({ v, place: !Number.isInteger(v.user_rank) ? 'No rank' : `${count.get(v.user_rank) > 1 ? 'Tied ' : ''}${ord(v.user_rank)}` }));
}
