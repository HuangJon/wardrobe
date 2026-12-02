/**
 * Getting photos ready on the device, and showing stored ones. A photo is decoded, drawn whole
 * (never cropped) at two sizes and saved as JPEG, which drops its location and other details.
 * Stored photos are fetched with the signed-in session and kept only in this page's memory.
 */
import { A } from './state.js';
import { esc } from './dom.js';
import { PHOTO, fitWithin, dateFromFile } from '../core/photos.js';

export async function sha256(bytes) {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const looksHeic = file => /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);

/** Plain-words reason a file can't be used, as an Error with .reason. */
const cant = reason => Object.assign(new Error(reason), { reason });

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    if (looksHeic(file)) throw cant('This photo is in Apple’s HEIC format, which this browser can’t open. Add it from your iPhone, or save it as a JPEG first.');
    throw cant('This file isn’t a photo this browser can open.');
  }
}

async function encode(bitmap, edge, quality) {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, edge);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // transparent parts of a PNG become white, as JPEG has no transparency
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  for (let q = quality; q >= 0.5; q -= 0.1) {
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q));
    if (!blob || blob.type !== 'image/jpeg') throw cant('This browser couldn’t make a JPEG copy of the photo.');
    if (blob.size <= PHOTO.maxUploadBytes || q - 0.1 < 0.5) {
      return { blob, width, height, bytes: blob.size, sha: await sha256(await blob.arrayBuffer()) };
    }
  }
  throw cant('The photo is too large to store.');
}

/** A chosen file → its viewing copy, thumbnail and checksums, ready to upload. */
export async function preparePhoto(file) {
  const bitmap = await decode(file);
  try {
    const original = await file.arrayBuffer();
    const view = await encode(bitmap, PHOTO.viewEdge, PHOTO.viewQuality);
    const thumb = await encode(bitmap, PHOTO.thumbEdge, PHOTO.thumbQuality);
    return {
      name: file.name.slice(0, 200), sha: await sha256(original), view, thumb,
      capturedOn: dateFromFile(file.lastModified), previewUrl: URL.createObjectURL(thumb.blob),
    };
  } finally { bitmap.close?.(); }
}

/* ---------- Showing stored photos ---------- */
const urls = new Map(), waiting = new Map();
let running = 0;
const queue = [];

/** Seeds the memory copy right after an upload, so a new photo shows without fetching it back. */
export function rememberPhoto(key, blob) {
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
}
function load(key) {
  if (urls.has(key)) return Promise.resolve(urls.get(key));
  if (waiting.has(key)) return waiting.get(key);
  const p = new Promise((resolve, reject) => queue.push({ key, resolve, reject }));
  waiting.set(key, p);
  pump();
  return p;
}
function pump() {
  while (running < 4 && queue.length) {
    const { key, resolve, reject } = queue.shift();
    running += 1;
    A.repo.getImage(key)
      .then(blob => { const u = URL.createObjectURL(blob); urls.set(key, u); resolve(u); })
      .catch(reject)
      .finally(() => { running -= 1; waiting.delete(key); pump(); });
  }
}

/** An <img> for a stored photo; its picture arrives a moment later (see showPhotos). */
export function photoImg(key, alt, cls = '') {
  const src = urls.get(key);
  return `<img class="${cls}" alt="${esc(alt)}" data-photo="${esc(key)}" ${src ? `src="${src}"` : ''} decoding="async">`;
}
/** Fills in any photo on the page that isn't showing yet. Call after drawing. */
export function showPhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-photo]:not([src]):not([data-failed])')) {
    const key = img.dataset.photo;
    load(key).then(u => {
      for (const el of document.querySelectorAll(`img[data-photo="${CSS.escape(key)}"]:not([src])`)) el.src = u;
    }).catch(() => { img.dataset.failed = '1'; });
  }
}
