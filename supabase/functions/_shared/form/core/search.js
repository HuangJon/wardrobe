// Copied from js/core/search.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Search that understands everyday words: "pants" finds trousers, "hat" finds headwear, "jacket"
 * finds coats too. Every word typed must match something about the piece.
 */
import { PREFIXES, GROUPS } from './ids.js';

/** Extra words people use for each kind of piece. */
const WORDS = {
  CT: 'coat overcoat jacket outerwear', TL: 'tailoring blazer suit jacket sport coat outerwear', JK: 'jacket outerwear', TX: 'technical shell rain jacket outerwear',
  TE: 'tee t-shirt tshirt top shirt', KN: 'knit knitwear sweater jumper cardigan top', SW: 'sweat sweatshirt hoodie long-sleeve longsleeve top', SH: 'shirt button-up button-down overshirt top',
  TR: 'trousers pants slacks bottoms', DN: 'denim jeans pants bottoms', CG: 'cargo cargos technical pants trousers bottoms', SO: 'shorts bottoms',
  FW: 'shoes footwear sneakers trainers boots loafers derbies', BG: 'bag bags tote backpack',
  BT: 'belt belts accessory accessories', JW: 'jewellery jewelry ring necklace bracelet accessory accessories', HW: 'hat hats cap beanie headwear glasses sunglasses accessory accessories',
};

/** Everything a piece can be found by, lower case. */
export function searchText(g) {
  const prefix = String(g.category || g.catalogue_id || '').slice(0, 2).toUpperCase();
  const group = GROUPS.find(x => x.prefixes.includes(prefix));
  return [g.catalogue_id, g.name, g.brand, g.colour, g.size_label, g.season, g.product_code, g.product_name, g.bought_from, g.materials, ...(g.tags || []), PREFIXES[prefix], group?.label, WORDS[prefix]]
    .filter(Boolean).join(' ').toLowerCase();
}

/** True when every word typed matches. Plurals match singulars ("hats" finds "hat"). */
export function matchesQuery(g, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = searchText(g);
  return words.every(w => hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, -1))));
}
