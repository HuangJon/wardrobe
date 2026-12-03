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
  fit: 'On me', flat_lay: 'Flat lay', product: 'Product photo', retailer: 'Retailer photo', model: 'On a model',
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
