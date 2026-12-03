// Copied from js/core/ids.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Catalogue IDs: a two-letter prefix and a number (TE-04). The prefix is the category. IDs are
 * permanent: never renumbered, never reused, even after an item is sold or deleted.
 */
export const PREFIXES = {
  CT: 'Coats', TL: 'Tailoring', JK: 'Jackets', TX: 'Technical outerwear',
  TE: 'Tees', KN: 'Knits', SW: 'Long-sleeves and sweats', SH: 'Shirts',
  TR: 'Trousers', DN: 'Denim', CG: 'Cargo and technical trousers', SO: 'Shorts',
  FW: 'Footwear', BG: 'Bags', BT: 'Belts', JW: 'Jewellery', HW: 'Headwear and glasses',
};

/** Broader groups for the Closet's filters and for which measurements apply. */
export const GROUPS = [
  { key: 'tops', label: 'Tops', prefixes: ['TE', 'KN', 'SW', 'SH'] },
  { key: 'outer', label: 'Outerwear', prefixes: ['CT', 'TL', 'JK', 'TX'] },
  { key: 'bottoms', label: 'Bottoms', prefixes: ['TR', 'DN', 'CG', 'SO'] },
  { key: 'shoes', label: 'Shoes', prefixes: ['FW'] },
  { key: 'bags', label: 'Bags', prefixes: ['BG'] },
  { key: 'acc', label: 'Accessories', prefixes: ['BT', 'JW', 'HW'] },
];

export const ID_PATTERN = /^([A-Z]{2})-(\d{2,4})$/;
export const REF_PATTERN = /^REF-\d{4,6}$/;

/** { prefix, number } for a valid catalogue ID with a known prefix, otherwise null. */
export function parseId(id) {
  const m = ID_PATTERN.exec(String(id ?? '').trim().toUpperCase());
  if (!m || !PREFIXES[m[1]]) return null;
  return { prefix: m[1], number: Number(m[2]) };
}
/** Tidies an ID as typed or imported ("te-4" → "TE-04"); null when it can't be one. */
export function normalizeId(id) {
  const m = /^([A-Za-z]{2})\s*-?\s*(\d{1,4})$/.exec(String(id ?? '').trim());
  if (!m) return null;
  const prefix = m[1].toUpperCase();
  if (!PREFIXES[prefix]) return null;
  return `${prefix}-${String(Number(m[2])).padStart(2, '0')}`;
}
export const groupOf = prefix => GROUPS.find(g => g.prefixes.includes(prefix))?.key || 'acc';
export const groupOfId = id => groupOf(parseId(id)?.prefix);

/**
 * The next free ID for a prefix. Every ID ever used counts, including deleted and sold items,
 * so a number is never handed out twice.
 */
export function nextId(prefix, usedIds) {
  let max = 0;
  for (const id of usedIds) {
    const p = parseId(id);
    if (p && p.prefix === prefix) max = Math.max(max, p.number);
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

/** Sorts IDs by prefix order, then number (TE-02 before TE-10). */
export function compareIds(a, b) {
  const order = Object.keys(PREFIXES);
  const x = parseId(a), y = parseId(b);
  if (!x || !y) return String(a).localeCompare(String(b));
  return order.indexOf(x.prefix) - order.indexOf(y.prefix) || x.number - y.number;
}

export const uuid = () => crypto.randomUUID();
