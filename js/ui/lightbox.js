/**
 * Full-screen photo viewer: the photo as large as the screen allows, arrows and swipe to move
 * through the set, tap (or double-tap) to zoom in and drag around, and Details for the photo's
 * information. Escape or × closes it.
 */
import { esc, svg } from './dom.js';
import { photoImg, showPhotos } from './images.js';
import { PHOTO_TYPES } from '../core/photos.js';

let state = null; // { list: [asset], i, zoom, details }
const box = () => document.getElementById('lightbox');

export function openLightbox(list, i = 0, { details = null, title = '' } = {}) {
  if (!list.length) return;
  state = { list, i: Math.min(Math.max(i, 0), list.length - 1), zoom: false, details, title };
  let el = box();
  if (!el) {
    el = document.createElement('div');
    el.id = 'lightbox';
    el.className = 'lightbox';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el);
    wire(el);
  }
  el.hidden = false;
  document.documentElement.classList.add('lightbox-open');
  draw();
  el.querySelector('.lb-close')?.focus();
}
export function closeLightbox() {
  const el = box();
  if (el) { el.hidden = true; el.innerHTML = ''; }
  document.documentElement.classList.remove('lightbox-open');
  state = null;
}
export const lightboxOpen = () => Boolean(state);

function draw() {
  const el = box(), { list, i, zoom, title } = state, a = list[i], n = list.length;
  const near = n > 1 ? [list[(i + 1) % n], list[(i - 1 + n) % n]].filter(x => x !== a) : [];
  el.setAttribute('aria-label', `${title ? `${title}: ` : ''}photo ${i + 1} of ${n}`);
  el.innerHTML = `<div class="lb-top"><span class="lb-title">${esc(title)}${title ? ' · ' : ''}${esc(a.ref_id || '')} · ${esc(PHOTO_TYPES[a.type] || a.type)}</span>
      <button type="button" class="lb-btn lb-close" data-lb="close" aria-label="Close">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
    <div class="lb-stage ${zoom ? 'zoomed' : ''}" data-lb-stage data-testid="lb-stage">${photoImg(a.object_key, `${a.ref_id || 'Photo'} full size`, 'lb-img')}</div>
    ${n > 1 ? `<button type="button" class="lb-btn lb-arrow prev" data-lb="prev" aria-label="Previous photo">${svg('<path d="M15 5l-7 7 7 7"/>')}</button>
      <button type="button" class="lb-btn lb-arrow next" data-lb="next" aria-label="Next photo">${svg('<path d="M9 5l7 7-7 7"/>')}</button>` : ''}
    <div class="lb-bottom"><span data-testid="lb-count">${i + 1} / ${n}</span>
      <span class="lb-hint">${zoom ? 'Tap to zoom out' : 'Tap to zoom in'}</span>
      ${state.details ? '<button type="button" class="lb-btn lb-details" data-lb="details">Details</button>' : '<span></span>'}</div>
    <span hidden>${near.map(x => photoImg(x.object_key, '')).join('')}</span>`;
  showPhotos(el);
}
function step(d) {
  if (!state || state.list.length < 2) return;
  const n = state.list.length;
  state.i = ((state.i + d) % n + n) % n;
  state.zoom = false;
  draw();
}
function toggleZoom(x, y) {
  state.zoom = !state.zoom;
  draw();
  if (!state.zoom) return;
  // Zoom in around where it was tapped.
  const stage = box().querySelector('[data-lb-stage]');
  requestAnimationFrame(() => {
    stage.scrollLeft = Math.max(0, x * 2 - stage.clientWidth / 2);
    stage.scrollTop = Math.max(0, y * 2 - stage.clientHeight / 2);
  });
}

function wire(el) {
  let x0 = null, y0 = null, moved = false;
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-lb]');
    if (!b) return;
    const k = b.dataset.lb;
    if (k === 'close') closeLightbox();
    else if (k === 'prev') step(-1);
    else if (k === 'next') step(1);
    else if (k === 'details') { const a = state.list[state.i], go = state.details; closeLightbox(); go(a.id); }
  });
  el.addEventListener('pointerdown', e => { if (e.target.closest('[data-lb-stage]')) { x0 = e.clientX; y0 = e.clientY; moved = false; } });
  el.addEventListener('pointermove', e => { if (x0 != null && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) moved = true; });
  el.addEventListener('pointerup', e => {
    if (x0 == null || !state) return;
    const dx = e.clientX - x0, dy = e.clientY - y0, stage = el.querySelector('[data-lb-stage]');
    x0 = null;
    if (!state.zoom && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { step(dx < 0 ? 1 : -1); return; }
    if (!state.zoom && dy > 90 && Math.abs(dy) > Math.abs(dx)) { closeLightbox(); return; } // swipe down to close
    if (!moved) { const r = stage.getBoundingClientRect(); toggleZoom(e.clientX - r.left + stage.scrollLeft, e.clientY - r.top + stage.scrollTop); }
  });
  document.addEventListener('keydown', e => {
    if (!state) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLightbox(); }
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  }, true);
}
