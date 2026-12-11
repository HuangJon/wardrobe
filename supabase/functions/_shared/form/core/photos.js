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
/** A photo's kind in words, saying plainly when it is a photo of you. */
export const kindWords = t => (t === 'fit' ? 'On me' : t === 'outfit' ? 'Outfit, on me' : PHOTO_TYPES[t] || 'Shop product photo');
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
/**
 * The same image at another link: shops serve one picture at many sizes ("?width=1920", "_700x",
 * "_compact_cropped"), so two links can be one photo. Returns a key that's equal for those.
 */
export function linkKey(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return String(url || '').trim().toLowerCase(); }
  const SIZE = /^(v|w|h|width|height|size|crop|format|fit|quality|q|dpr|auto|fm|s|imwidth|imheight|resize)$/i;
  const keep = [...u.searchParams].filter(([k]) => !SIZE.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const path = decodeURIComponent(u.pathname).toLowerCase()
    .replace(/_(\d+x\d*|x\d+|\d+x|pico|icon|thumb|small|compact|medium|large|grande|original|master)(_crop_[a-z]+|_cropped)?(@\dx)?(?=\.[a-z0-9]+$)/i, '')
    .replace(/_compact_cropped(?=\.[a-z0-9]+$)/i, '')
    .replace(/_cropped(?=\.[a-z0-9]+$)/i, '');
  return `${u.hostname.replace(/^www\./, '').toLowerCase()}${path}${keep.length ? `?${keep.map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`;
}
/** A photo already in the app at this link (or the same image at another size), if any. */
export const sameLink = (assets, url) => { const k = linkKey(url); return assets.find(a => !a.deleted && a.source_url && linkKey(a.source_url) === k) || null; };

export const sameFile = (assets, sha) => assets.find(a => !a.deleted && a.original_sha256 && a.original_sha256 === sha) || null;

/** The photo to show first for a piece: front, then on-me, then any, ready ones only. */
export function mainPhoto(garmentId, links, assets) {
  const ready = new Map(assets.filter(a => a.ingestion_state === 'ready' && !a.deleted).map(a => [a.id, a]));
  const mine = links.filter(l => l.garment_id === garmentId && !l.deleted && ready.has(l.asset_id));
  const order = ['front', 'fit', 'three_quarter', 'side', 'back', 'detail', 'label', null];
  // Photos you put in order come first, in your order; the rest by view, then oldest first.
  const pos = l => (Number.isInteger(l.position) ? l.position : Infinity);
  mine.sort((x, y) => pos(x) - pos(y) || order.indexOf(x.view ?? null) - order.indexOf(y.view ?? null) || String(ready.get(x.asset_id).created_at).localeCompare(String(ready.get(y.asset_id).created_at)));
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
  const pos = l => (Number.isInteger(l.position) ? l.position : Infinity);
  for (const l of [...(data.garment_assets || [])].sort((x, y) => pos(x) - pos(y))) {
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
    .map(l => data.assets.find(a => a.id === l.asset_id)).filter(a => a && !a.deleted && a.source_url).map(a => linkKey(a.source_url)));
  const assets = [], links = [], skipped = { notLink: 0, already: 0, shared: 0 };
  let ref = nextRefId(data.assets);
  for (const url of urls) {
    if (!isLink(url)) { skipped.notLink += 1; continue; }
    if (onPiece.has(linkKey(url))) { skipped.already += 1; continue; }
    // Already in the app for another piece: link that photo here instead of a second copy.
    const elsewhere = sameLink(data.assets, url);
    if (elsewhere) { links.push({ id: newId(), garment_id: garmentId, asset_id: elsewhere.id, view: view || null }); onPiece.add(linkKey(url)); skipped.shared += 1; continue; }
    const id = newId();
    let host = 'link'; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* checked above */ }
    assets.push({ id, ref_id: ref, type, ingestion_state: 'placeholder', source: host.slice(0, 120), source_url: url, match: 'exact',
      ...(type === 'model' && model_height_mm ? { model_height_mm } : {}), ...(type === 'model' && size_shown ? { size_shown: String(size_shown).slice(0, 30) } : {}) });
    links.push({ id: newId(), garment_id: garmentId, asset_id: id, view: view || null });
    onPiece.add(linkKey(url));
    ref = `REF-${String(Number(ref.slice(4)) + 1).padStart(4, '0')}`;
  }
  return { writes: assets.length || links.length ? { insert: { assets, garment_assets: links } } : null, ids: assets.map(a => a.id), skipped };
}

/** Takes the "photo to add" mark off pieces that just got a photo of me in them. */
export function photoAddedWrites(garments, ids) {
  const want = new Set(ids);
  return garments.filter(g => want.has(g.id) && g.photo_to_add && !g.deleted)
    .map(g => ({ table: 'garments', id: g.id, revision: g.revision, fields: { photo_to_add: false } }));
}

/**
 * Everything that uses a photo, so deleting it can say what it takes away: the pieces it shows,
 * the looks it is on (as their cover or added to them), the days it records, the studies that sent
 * it, and whether it is the body used for renders.
 */
export function photoUses(assetId, data) {
  const live = rows => (rows || []).filter(r => !r.deleted);
  const pieceIds = new Set(live(data.garment_assets).filter(l => l.asset_id === assetId).map(l => l.garment_id));
  const pieces = live(data.garments).filter(g => pieceIds.has(g.id));
  const lookIds = new Set(live(data.asset_links).filter(l => l.asset_id === assetId && l.outfit_id).map(l => l.outfit_id));
  const looks = live(data.outfits).filter(o => lookIds.has(o.id) || o.cover_asset_id === assetId);
  const days = live(data.wear_events).filter(e => e.asset_id === assetId);
  const studies = new Set(live(data.study_references).filter(r => r.asset_id === assetId).map(r => r.study_id)).size;
  const canvas = Boolean((data.assets || []).find(a => a.id === assetId)?.canvas);
  return { pieces, looks, days, studies, canvas };
}
/** "3 pieces, LOOK-002's photos, 1 worn day": what deleting a photo would take it off, or '' when nothing. */
export function usesWords(u) {
  const n = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : '');
  return [n(u.pieces.length, 'piece', 'pieces'), u.looks.length ? `${u.looks.map(o => o.look_id).join(', ')}` : '', n(u.days.length, 'worn day', 'worn days'),
    n(u.studies, 'study', 'studies'), u.canvas ? 'the body used for renders' : ''].filter(Boolean).join(', ');
}

/** A piece's photos in the order they show: yours first if you've arranged them, then the usual order. */
export function piecePhotoOrder(garmentId, data) {
  const ready = new Map((data.assets || []).filter(a => a.ingestion_state === 'ready' && !a.deleted).map(a => [a.id, a]));
  const order = ['front', 'fit', 'three_quarter', 'side', 'back', 'detail', 'label', null];
  const pos = l => (Number.isInteger(l.position) ? l.position : Infinity);
  return (data.garment_assets || []).filter(l => l.garment_id === garmentId && !l.deleted && ready.has(l.asset_id))
    .sort((x, y) => pos(x) - pos(y) || order.indexOf(x.view ?? null) - order.indexOf(y.view ?? null) || String(ready.get(x.asset_id).created_at).localeCompare(String(ready.get(y.asset_id).created_at)))
    .map(l => ({ l, a: ready.get(l.asset_id) }));
}
/** Writes that put a piece's photos in this order (asset ids, first = main photo and thumbnail). */
export function arrangeWrites(garmentId, assetIds, data) {
  const update = [];
  assetIds.forEach((assetId, i) => {
    const l = (data.garment_assets || []).find(x => x.garment_id === garmentId && x.asset_id === assetId && !x.deleted);
    if (l && l.position !== i) update.push({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { position: i } });
  });
  return { update };
}
