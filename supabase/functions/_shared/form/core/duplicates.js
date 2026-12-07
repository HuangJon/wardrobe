// Copied from js/core/duplicates.js by tools/sync-functions.mjs. Edit the original, then run it again.
const norm = h => String(h || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim();
// Plain stems, so "beaded" meets "bead" and "rings" meets "ring".
const stem = w => (w.length > 5 && w.endsWith('ed') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = s => new Set(norm(s).split(' ').filter(w => w.length > 1 && !['the', 'and', 'by', 'of', 'with'].includes(w)).map(stem));
const overlap = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n += 1; return n / Math.min(A.size, B.size); };
const brandOf = s => norm(s).replace(/\s+/g, '');
const sameBrand = (a, b) => { const x = brandOf(a), y = brandOf(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };
const cleanUrl = u => String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/(en|en-us|en-eu|en-gb)\//, '/');
export const UNKNOWN_BRAND = /unknown|unbranded|seller/i;

/** How alike an incoming row and a piece are: 0 (nothing in common) and up. */
export function likeness(row, g) {
  let s = 0;
  if (row.product_code && g.product_code && norm(row.product_code) === norm(g.product_code)) s += 5;
  if (row.product_url && g.product_url && cleanUrl(row.product_url) === cleanUrl(g.product_url)) s += 5;
  const brandKnown = row.brand && !UNKNOWN_BRAND.test(row.brand) && g.brand;
  if (brandKnown && sameBrand(row.brand, g.brand)) s += 2;
  if (brandKnown && !sameBrand(row.brand, g.brand)) s -= 3;
  s += Math.round(nameLikeness(row, g) * 4);
  return s;
}
export const nameLikeness = (row, g) => Math.max(overlap(row.name, g.name), overlap(row.name, g.product_name), overlap(row.product_name, g.product_name), overlap(row.product_name, g.name));
export const sameThing = (row, g) => (row.product_code && g.product_code && norm(row.product_code) === norm(g.product_code)) || (row.product_url && g.product_url && cleanUrl(row.product_url) === cleanUrl(g.product_url));


/** Known size or colour differences are evidence of a separate variant, not proof of identity. */
export function variantConflict(row, g) {
  return [[row.size_label || row.size, g.size_label], [row.colour, g.colour]].some(([a,b]) => norm(a) && norm(b) && norm(a) !== norm(b));
}
/** Advisory only. Never changes quantities, IDs or relationships. */
export function duplicateCandidates(row, garments) {
  return garments.filter(g => !g.deleted && (!row.id || row.id !== g.id) && (!row.catalogue_id || row.catalogue_id !== g.catalogue_id))
    .filter(g => !variantConflict(row,g) && (!row.category || !g.category || row.category === g.category || sameThing(row,g)))
    .map(g => ({ garment: g, score: likeness(row,g) }))
    .filter(x => x.score >= 4)
    .sort((a,b) => b.score-a.score || String(a.garment.catalogue_id).localeCompare(String(b.garment.catalogue_id)));
}
