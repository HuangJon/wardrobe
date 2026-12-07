// Copied from js/core/catalogue-import.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Importing the catalogue and reference index from CSV. Always a dry run first: this works out
 * what would change and why, and nothing is saved until the person agrees. Running the same file
 * again changes nothing. IDs are kept exactly; nothing is renumbered, guessed or silently created.
 */
import { duplicateCandidates } from './duplicates.js';
import { csvObjects } from './csv.js';
import { normalizeId, parseId, REF_PATTERN, uuid } from './ids.js';
import { parseMoney } from './units.js';
import { LIMITS } from '../config/app.js';
import { cleanTags, sameTags } from './tags.js';

const norm = h => h.toLowerCase().replace(/[_\s]+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim();

/** Header names the importer understands for each garment field. */
export const GARMENT_COLUMNS = {
  catalogue_id: ['id', 'catalogue id', 'catalog id', 'item id'],
  name: ['name', 'item', 'item name', 'description'],
  brand: ['brand', 'maker'],
  size_label: ['size', 'size label'],
  colour: ['colour', 'color'],
  status: ['status'],
  qty: ['quantity', 'qty', 'count'],
  price: ['price paid', 'price', 'paid', 'cost', 'item price', 'listed item price', 'listed item price usd', 'price usd', 'listed price'],
  year: ['year', 'year bought', 'purchase year'],
  raw_measurements_text: ['key measurements', 'measurements'],
  alteration_target: ['alteration target', 'target'],
  alteration_status: ['alteration status'],
  product_url: ['product link', 'link', 'url', 'product url'],
  notes: ['notes', 'note'],
  season: ['season'],
  measurement_source: ['measurement source'],
  verification: ['verification', 'verified'],
  category: ['category'],
  tags: ['tags', 'vibes', 'vibe', 'style tags', 'styles'],
  product_code: ['product code', 'code', 'sku', 'style code', 'product no', 'product number', 'item code'],
  bought_from: ['bought from', 'shop', 'store', 'retailer', 'where bought', 'seller'],
  materials: ['materials', 'material', 'fabric', 'composition', 'made of'],
  product_name: ['product name', 'official name', 'official product name', 'listing title', 'product title'],
};
export const REF_COLUMNS = {
  ref_id: ['reference id', 'ref id', 'ref', 'id', 'reference'],
  garment_ids: ['garment ids', 'garment id', 'garments', 'ids', 'items'],
  type: ['type', 'photo type'],
  source_url: ['path or url', 'path', 'url', 'link', 'location'],
  view: ['view'],
  source: ['source'],
  captured_on: ['date', 'captured on'],
  verification: ['verification'],
  notes: ['notes', 'note'],
};

/** Which CSV header feeds each field, and the headers nobody uses. */
export function mapColumns(headers, columns) {
  const mapped = {}, used = new Set();
  for (const [field, names] of Object.entries(columns)) {
    const h = headers.find(x => !used.has(x) && names.includes(norm(x)));
    if (h) { mapped[field] = h; used.add(h); }
  }
  return { mapped, unmapped: headers.filter(h => !used.has(h)) };
}

const STATUS_WORDS = [
  [/^(owned?|have|in wardrobe|yes)$/i, 'owned'], [/^(arriving|ordered|shipping|in transit|on the way)$/i, 'arriving'],
  [/^wish ?list|^want/i, 'wishlist'], [/^(to sell|selling|sell)$/i, 'to_sell'], [/^sold$/i, 'sold'],
  [/^donat/i, 'donated'], [/^archiv/i, 'archived'],
];
export function statusFrom(text) {
  const t = String(text ?? '').trim();
  for (const [re, s] of STATUS_WORDS) if (re.test(t)) return s;
  return null;
}
const ALT_WORDS = [[/^(done|completed?|altered|hemmed)$/i, 'done'], [/^(scheduled|queued|at (the )?tailor|booked)$/i, 'scheduled'], [/^(validated|checked)/i, 'validated']];
const alterationStatusFrom = text => ALT_WORDS.find(([re]) => re.test(String(text ?? '').trim()))?.[1] || 'proposed';

const TYPE_WORDS = [
  // "Outfit" before "fit": the word contains it.
  [/render|generat/i, 'render'], [/inspir/i, 'inspiration'], [/model/i, 'model'], [/flat/i, 'flat_lay'], [/outfit/i, 'outfit'], [/fit|worn|on me/i, 'fit'],
  [/retailer|store/i, 'retailer'], [/product|official/i, 'product'], [/body/i, 'body'],
];
export const typeFrom = text => TYPE_WORDS.find(([re]) => re.test(String(text ?? '')))?.[1] || null;
const VIEWS = ['front', 'side', 'three_quarter', 'back', 'detail', 'label', 'fit'];
export const viewFrom = text => { const t = norm(String(text ?? '')).replace(/ /g, '_').replace('34', 'three_quarter'); return VIEWS.includes(t) ? t : null; };

const clip = (s, n) => (s ? String(s).slice(0, n) : null);
const FIELDS = ['name', 'brand', 'size_label', 'colour', 'status', 'qty', 'price_cents', 'year', 'season', 'product_url', 'notes', 'raw_measurements_text', 'verification', 'measurement_source', 'tags', 'product_code', 'bought_from', 'materials', 'product_name'];
/** The column each field comes from, so a file without a column never clears what's already in the app. */
const SOURCE = { price_cents: 'price', qty: 'qty' };

/** One CSV row as garment fields, with any problems found. */
function garmentFromRow(row, mapped) {
  const get = f => (mapped[f] ? row[mapped[f]] ?? '' : '');
  const problems = [], warnings = [];
  const rawId = get('catalogue_id');
  const id = normalizeId(rawId);
  if (!id) problems.push(rawId ? `“${rawId}” isn’t a catalogue ID with a known prefix` : 'No ID');
  const name = get('name');
  if (!name) problems.push('No name');
  let status = statusFrom(get('status'));
  // Without a Status column nothing about status changes, so there's nothing to warn about.
  if (!status) { status = 'owned'; if (mapped.status) warnings.push(get('status') ? `Status “${get('status')}” not recognised; kept as Owned` : 'No status; kept as Owned'); }
  const qtyText = get('qty');
  const qty = qtyText ? Number(qtyText) : 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > LIMITS.maxQty) problems.push(`Quantity “${qtyText}” isn’t a whole number`);
  const priceText = get('price');
  const price = priceText ? parseMoney(priceText) : null;
  if (priceText && price == null) warnings.push(`Price “${priceText}” not understood; left blank`);
  const yearText = get('year');
  const year = /^\d{4}$/.test(yearText) ? Number(yearText) : null;
  if (yearText && year == null) warnings.push(`Year “${yearText}” not understood; left blank`);
  const fields = {
    name: clip(name, LIMITS.name), brand: clip(get('brand'), LIMITS.brand), size_label: clip(get('size_label'), LIMITS.size),
    colour: clip(get('colour'), LIMITS.colour), status, qty: Number.isInteger(qty) ? qty : 1, price_cents: price, year,
    season: clip(get('season'), LIMITS.season), product_url: clip(get('product_url'), LIMITS.url), notes: clip(get('notes'), LIMITS.notes),
    raw_measurements_text: clip(get('raw_measurements_text'), LIMITS.raw), verification: clip(get('verification'), LIMITS.source),
    measurement_source: clip(get('measurement_source'), LIMITS.source),
    tags: cleanTags(get('tags')), product_code: clip(get('product_code'), 120), bought_from: clip(get('bought_from'), 120), materials: clip(get('materials'), 500), product_name: clip(get('product_name'), 300),
  };
  for (const k of Object.keys(fields)) if (fields[k] === '') fields[k] = null;
  if (!mapped.tags) delete fields.tags;
  return { id, fields, problems, warnings, alteration: get('alteration_target') ? { description: clip(get('alteration_target'), LIMITS.description), status: alterationStatusFrom(get('alteration_status')) } : null };
}

/**
 * Works out a catalogue import. `existing` is the app's current data. Returns what would happen to
 * every row, and the writes that would do it.
 */
export function planCatalogueImport(text, existing, { fillOnly = false } = {}) {
  const { headers, rows } = csvObjects(text);
  const { mapped, unmapped } = mapColumns(headers, GARMENT_COLUMNS);
  // fillOnly (suggestions from ChatGPT): only fill in what's empty on pieces you already have; never add pieces or overwrite.
  const missing = (fillOnly ? ['catalogue_id'] : ['catalogue_id', 'name']).filter(f => !mapped[f]);
  const byId = new Map(existing.garments.map(g => [g.catalogue_id, g]));
  const seen = new Set();
  const items = [], writes = { insert: { garments: [], alterations: [] }, update: [] };
  if (missing.length) return { headers, mapped, unmapped, missing, items, writes, counts: { new: 0, changed: 0, same: 0, skipped: rows.length } };

  for (const row of rows) {
    const r = garmentFromRow(row, mapped);
    if (fillOnly) { r.problems = r.problems.filter(p => p !== 'No name'); r.warnings = r.warnings.filter(w => !/^No status/.test(w)); }
    if (fillOnly && r.id && (!byId.get(r.id) || byId.get(r.id).deleted)) r.problems.push(`${r.id} isn’t in your closet; suggestions never add pieces`);
    if (r.id && seen.has(r.id)) r.problems.push('This ID appears twice in the file; only the first is used');
    if (r.problems.length) { items.push({ id: r.id || row[mapped.catalogue_id] || '?', kind: 'skipped', problems: r.problems, warnings: r.warnings }); continue; }
    seen.add(r.id);
    const prefix = parseId(r.id).prefix;
    const have = byId.get(r.id);
    if (!have) {
      const candidates = duplicateCandidates({ ...r.fields, category: prefix, catalogue_id: r.id }, [...existing.garments, ...writes.insert.garments]);
      if (candidates.length) r.warnings.push(`Possible duplicate: ${candidates.map(x => x.garment.catalogue_id).join(', ')}. Separate ID will be kept; check before importing.`);
      const id = uuid();
      writes.insert.garments.push({ id, catalogue_id: r.id, category: prefix, ...r.fields });
      if (r.alteration) writes.insert.alterations.push({ id: uuid(), garment_id: id, ...r.alteration });
      items.push({ id: r.id, kind: 'new', name: r.fields.name, warnings: r.warnings });
      continue;
    }
    const changes = {};
    const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
    for (const f of FIELDS) {
      if (!mapped[SOURCE[f] || f]) continue;
      const same = f === 'tags' ? sameTags(r.fields.tags, have.tags) : (r.fields[f] ?? null) === (have[f] ?? null);
      if (same) continue;
      if (fillOnly) {
        if (empty(r.fields[f])) continue;
        if (!empty(have[f])) { r.warnings.push(`Kept your ${f.replace(/_/g, ' ')} “${[].concat(have[f]).join(', ')}”; the reply said “${[].concat(r.fields[f]).join(', ')}”`); continue; }
      }
      changes[f] = r.fields[f] ?? (f === 'tags' ? [] : null);
    }
    if (have.deleted && !fillOnly) changes.deleted = false;
    const alterationKnown = !r.alteration || existing.alterations.some(a => a.garment_id === have.id && a.description === r.alteration.description);
    if (!alterationKnown) writes.insert.alterations.push({ id: uuid(), garment_id: have.id, ...r.alteration });
    if (Object.keys(changes).length) {
      writes.update.push({ table: 'garments', id: have.id, revision: have.revision, fields: changes });
      items.push({ id: r.id, kind: 'changed', name: r.fields.name || have.name, changes: Object.keys(changes), values: changes, warnings: r.warnings });
    } else items.push({ id: r.id, kind: alterationKnown ? 'same' : 'changed', name: r.fields.name, changes: alterationKnown ? [] : ['alteration'], warnings: r.warnings });
  }
  const counts = { new: 0, changed: 0, same: 0, skipped: 0 };
  for (const i of items) counts[i.kind] += 1;
  return { headers, mapped, unmapped, missing, items, writes, counts };
}

/**
 * Works out a reference-index import: each reference becomes a photo record waiting for its file
 * (a placeholder), linked to every garment it shows. Garments must already exist.
 */
export function planReferenceImport(text, existing, pendingGarments = []) {
  const { headers, rows } = csvObjects(text);
  const { mapped, unmapped } = mapColumns(headers, REF_COLUMNS);
  const missing = ['ref_id', 'garment_ids'].filter(f => !mapped[f]);
  const items = [], writes = { insert: { assets: [], garment_assets: [] }, update: [] };
  if (missing.length) return { headers, mapped, unmapped, missing, items, writes, counts: { new: 0, changed: 0, same: 0, skipped: rows.length } };
  const garmentByCat = new Map([...existing.garments, ...pendingGarments].map(g => [g.catalogue_id, g]));
  const assetByRef = new Map(existing.assets.filter(a => a.ref_id).map(a => [a.ref_id, a]));
  const seen = new Set();
  for (const row of rows) {
    const get = f => (mapped[f] ? row[mapped[f]] ?? '' : '');
    const ref = get('ref_id').trim().toUpperCase();
    const problems = [], warnings = [];
    if (!REF_PATTERN.test(ref)) problems.push(`“${get('ref_id')}” isn’t a reference ID like REF-0001`);
    if (seen.has(ref)) problems.push('This reference appears twice in the file');
    const ids = get('garment_ids').split(/[;,]/).map(s => s.trim()).filter(Boolean);
    const garments = [];
    for (const raw of ids) {
      const id = normalizeId(raw);
      const g = id && garmentByCat.get(id);
      if (g) garments.push(g); else warnings.push(`${raw} isn’t in the catalogue; that link was left out`);
    }
    if (!garments.length && !problems.length) problems.push('None of its garments are in the catalogue');
    if (problems.length) { items.push({ id: ref || '?', kind: 'skipped', problems, warnings }); continue; }
    seen.add(ref);
    const type = typeFrom(get('type'));
    if (!type) warnings.push(`Type “${get('type')}” not recognised; recorded as a product photo`);
    const view = viewFrom(get('view'));
    let asset = assetByRef.get(ref), kind = 'same';
    if (!asset) {
      asset = { id: uuid(), ref_id: ref, type: type || 'product', ingestion_state: 'placeholder', source: clip(get('source'), LIMITS.source), source_url: clip(get('source_url'), LIMITS.url), captured_on: /^\d{4}-\d{2}-\d{2}$/.test(get('captured_on')) ? get('captured_on') : null, notes: clip(get('notes'), LIMITS.notes) };
      writes.insert.assets.push(asset);
      kind = 'new';
    }
    const have = new Set(existing.garment_assets.filter(l => l.asset_id === asset.id).map(l => l.garment_id));
    for (const g of garments) {
      if (have.has(g.id)) continue;
      writes.insert.garment_assets.push({ id: uuid(), garment_id: g.id, asset_id: asset.id, view, confirmed: true });
      if (kind === 'same') kind = 'changed';
    }
    items.push({ id: ref, kind, name: garments.map(g => g.catalogue_id).join(' + '), warnings });
  }
  const counts = { new: 0, changed: 0, same: 0, skipped: 0 };
  for (const i of items) counts[i.kind] += 1;
  return { headers, mapped, unmapped, missing, items, writes, counts };
}
