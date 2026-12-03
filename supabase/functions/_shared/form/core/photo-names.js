// Copied from js/core/photo-names.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Reading a photo's file name to know where it goes: "TR-05_front.jpg", "CG-05+SH-04 on me.png",
 * "REF-0011.jpg" (fills that reference), "TE-01 label 2.heic". Words for the view and kind are
 * optional; anything not understood is left for you to set.
 */
import { normalizeId } from './ids.js';

const VIEW_WORDS = [
  [/\b(on ?me|fit|worn|wearing|mirror)\b/, 'fit'], [/\bfront\b/, 'front'], [/\bback\b/, 'back'], [/\bside\b/, 'side'],
  [/\b(three ?quarter|3 ?4|34)\b/, 'three_quarter'], [/\b(detail|close ?up|closeup|fabric)\b/, 'detail'], [/\b(label|tag|care)\b/, 'label'],
];
const TYPE_WORDS = [
  [/\b(product|shop|store|official|retail(er)?|listing)\b/, 'product'], [/\b(flat ?lay|flat)\b/, 'flat_lay'],
  [/\b(on ?me|fit|worn|wearing|mirror)\b/, 'fit'], [/\boutfit\b/, 'outfit'], [/\binspo|inspiration\b/, 'inspiration'],
];

/** { garmentIds: ['TR-05'], refId: 'REF-0011'|null, view, type } with nulls for what the name doesn't say. */
export function parsePhotoName(filename) {
  const base = String(filename || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  const spaced = ` ${base.replace(/[_+.,()[\]]+/g, ' ')} `;
  const garmentIds = [];
  for (const m of spaced.matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z]{2})[ -]?(\d{2,4})(?=[^0-9]|$)/g)) {
    const id = normalizeId(`${m[1]}-${m[2]}`);
    if (id && !garmentIds.includes(id) && m[1].toUpperCase() !== 'RE') garmentIds.push(id);
  }
  const ref = /\bREF[ -]?(\d{4,6})\b/i.exec(spaced);
  const words = spaced.toLowerCase().replace(/-/g, ' ');
  const view = VIEW_WORDS.find(([re]) => re.test(words))?.[1] || null;
  const type = TYPE_WORDS.find(([re]) => re.test(words))?.[1] || null;
  return { garmentIds, refId: ref ? `REF-${ref[1]}` : null, view, type };
}
