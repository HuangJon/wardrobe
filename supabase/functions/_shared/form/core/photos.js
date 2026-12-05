// Copied from js/core/photos.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * Photo rules that don't need a browser: sizes, reference IDs, storage totals and duplicates.
 * Photos are resized on the device before upload, never cropped, and stored once however many
 * pieces they show.
 */
export const PHOTO = {
  viewEdge: 1600, viewQuality: 0.8,
  thumbEdge: 400, thumbQuality: 0.75,
  /** Uploads stop at the block level; a warning shows from the warn level. */
  warnBytes: 750 * 1024 * 1024, blockBytes: 900 * 1024 * 1024, freeBytes: 1024 * 1024 * 1024,
  maxUploadBytes: 3 * 1024 * 1024,
};
export const PHOTO_TYPES = {
  fit: 'On me', flat_lay: 'My product shot', product: 'Shop product photo', retailer: 'Resale or other-shop photo', model: 'On a model',
  outfit: 'Outfit', body: 'Body reference', inspiration: 'Inspiration', render: 'Render',
};
export const VIEWS = { front: 'Front', back: 'Back', side: 'Side', three_quarter: 'Three-quarter', detail: 'Detail', label: 'Label', fit: 'On me' };

/** The size to draw at: the whole frame, longest edge at most `edge`, never enlarged. */
export function fitWithin(width, height, edge) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The next reference ID: one more than the highest ever used, so none is reused. */
export function nextRefId(assets) {
  let max = 0;
  for (const a of assets) {
    const m = /^REF-(\d+)$/.exec(a.ref_id || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `REF-${String(max + 1).padStart(4, '0')}`;
}

/** Bytes stored, counting every copy and uploads still in progress. */
export function storageUsed(assets) {
  return assets.filter(a => !a.deleted && ['ready', 'uploading', 'pending'].includes(a.ingestion_state))
    .reduce((n, a) => n + (a.viewing_bytes || 0) + (a.thumb_bytes || 0), 0);
}
export function storageLevel(bytes) {
  if (bytes >= PHOTO.blockBytes) return 'full';
  if (bytes >= PHOTO.warnBytes) return 'warn';
  return 'ok';
}
export function fmtBytes(n) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** An existing photo made from the very same file, if there is one. */
export const sameFile = (assets, sha) => assets.find(a => !a.deleted && a.original_sha256 && a.original_sha256 === sha) || null;

/** The photo to show first for a piece: front, then on-me, then any, ready ones only. */
export function mainPhoto(garmentId, links, assets) {
  const ready = new Map(assets.filter(a => a.ingestion_state === 'ready' && !a.deleted).map(a => [a.id, a]));
  const mine = links.filter(l => l.garment_id === garmentId && !l.deleted && ready.has(l.asset_id));
  const order = ['front', 'fit', 'three_quarter', 'side', 'back', 'detail', 'label', null];
  mine.sort((x, y) => order.indexOf(x.view ?? null) - order.indexOf(y.view ?? null) || String(ready.get(x.asset_id).created_at).localeCompare(String(ready.get(y.asset_id).created_at)));
  return mine.length ? ready.get(mine[0].asset_id) : null;
}

/** A capture date from a file's own date, as YYYY-MM-DD in local time; null if it has none. */
export function dateFromFile(lastModified) {
  if (!lastModified) return null;
  const d = new Date(lastModified);
  if (Number.isNaN(+d)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Storage paths: the owner's folder, then the photo's own id. The database's rules check the folder. */
export const photoKeys = (ownerId, assetId) => ({ object_key: `${ownerId}/${assetId}.jpg`, thumb_key: `${ownerId}/${assetId}-thumb.jpg` });

/**
 * The kinds of photo a piece can have, in the order they're shown. Used by the Closet's photo filter
 * and the piece page, so both always agree. Body photos, inspiration and renders are never a piece's photos.
 */
export const PHOTO_GROUPS = {
  on_me: { label: 'On me', types: ['fit'] },
  outfit: { label: 'In an outfit', types: ['outfit'] },
  shop: { label: 'Shop product photos', types: ['product', 'retailer'] },
  model: { label: 'On a model', types: ['model'] },
  my_product: { label: 'My product shots', types: ['flat_lay'] },
};

/**
 * A piece's photos by kind: { on_me: [asset], outfit: [...], shop, model, my_product, waiting }.
 * "In an outfit" also takes today's-outfit photos the piece was tagged in. `waiting` counts links not fetched yet.
 */
export function photoGroups(garmentId, data) {
  const out = Object.fromEntries(Object.keys(PHOTO_GROUPS).map(k => [k, []]));
  const byId = new Map((data.assets || []).filter(a => !a.deleted).map(a => [a.id, a]));
  const seen = new Set();
  let waiting = 0;
  const add = (key, a) => { if (!seen.has(a.id)) { seen.add(a.id); out[key].push(a); } };
  for (const l of data.garment_assets || []) {
    if (l.garment_id !== garmentId || l.deleted) continue;
    const a = byId.get(l.asset_id);
    if (!a) continue;
    if (a.ingestion_state === 'placeholder') { waiting += 1; continue; }
    if (a.ingestion_state !== 'ready') continue;
    const key = Object.keys(PHOTO_GROUPS).find(k => PHOTO_GROUPS[k].types.includes(a.type));
    if (key) add(key, a);
  }
  const tagged = new Set((data.wear_event_garments || []).filter(x => x.garment_id === garmentId && !x.deleted).map(x => x.wear_event_id));
  for (const e of data.wear_events || []) {
    if (!tagged.has(e.id) || e.deleted || !e.asset_id) continue;
    const a = byId.get(e.asset_id);
    if (a && a.ingestion_state === 'ready') add('outfit', a);
  }
  return { ...out, waiting };
}

/** Photos of me wearing a piece: on me, or in an outfit. */
export const OF_ME = ['fit', 'outfit'];

/**
 * Does a piece match a photo filter: a kind above, 'any', 'none' (no photo yet), 'not_on_me'
 * (no photo of me in it yet) or 'waiting' (links not fetched)?
 */
export function hasPhotoKind(groups, kind) {
  const total = Object.keys(PHOTO_GROUPS).reduce((n, k) => n + groups[k].length, 0);
  if (kind === 'any') return total > 0;
  if (kind === 'none') return total === 0;
  if (kind === 'not_on_me') return !groups.on_me.length && !groups.outfit.length;
  if (kind === 'waiting') return groups.waiting > 0;
  return (groups[kind] || []).length > 0;
}

/**
 * Photo links pasted for one piece, as new waiting references. Lines that aren't web links, and
 * links already on this piece, are left out and counted. Returns { writes, ids, skipped }.
 */
export function photoLinkWrites(text, { garmentId, type = 'product', view = null, model_height_mm = null, size_shown = '', data, newId }) {
  // One link per line (several on a line are fine when the line is only links); any other line counts once as not a link.
  const isLink = u => /^https?:\/\/\S+$/i.test(u) && u.length <= 400;
  const lines = String(text || '').split(/\n/).map(l => l.trim()).filter(Boolean);
  const urls = [...new Set(lines.flatMap(l => { const t = l.split(/[\s,]+/).filter(Boolean); return t.every(isLink) ? t : [l]; }))];
  const onPiece = new Set(data.garment_assets.filter(l => l.garment_id === garmentId && !l.deleted)
    .map(l => data.assets.find(a => a.id === l.asset_id)).filter(a => a && !a.deleted).map(a => a.source_url));
  const assets = [], links = [], skipped = { notLink: 0, already: 0 };
  let ref = nextRefId(data.assets);
  for (const url of urls) {
    if (!isLink(url)) { skipped.notLink += 1; continue; }
    if (onPiece.has(url)) { skipped.already += 1; continue; }
    const id = newId();
    let host = 'link'; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* checked above */ }
    assets.push({ id, ref_id: ref, type, ingestion_state: 'placeholder', source: host.slice(0, 120), source_url: url, match: 'exact',
      ...(type === 'model' && model_height_mm ? { model_height_mm } : {}), ...(type === 'model' && size_shown ? { size_shown: String(size_shown).slice(0, 30) } : {}) });
    links.push({ id: newId(), garment_id: garmentId, asset_id: id, view: view || null });
    onPiece.add(url);
    ref = `REF-${String(Number(ref.slice(4)) + 1).padStart(4, '0')}`;
  }
  return { writes: assets.length ? { insert: { assets, garment_assets: links } } : null, ids: assets.map(a => a.id), skipped };
}

/** Takes the "photo to add" mark off pieces that just got a photo of me in them. */
export function photoAddedWrites(garments, ids) {
  const want = new Set(ids);
  return garments.filter(g => want.has(g.id) && g.photo_to_add && !g.deleted)
    .map(g => ({ table: 'garments', id: g.id, revision: g.revision, fields: { photo_to_add: false } }));
}
