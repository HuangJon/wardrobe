/**
 * Full-screen photo viewer. A photo opens whole ("Fit"). Pinch, double-tap, the scroll wheel or the
 * + and − buttons zoom in around where you point; drag to move around a zoomed photo. At Fit, swipe
 * sideways (or use the arrows) for the next photo and swipe down to close. One tap hides the bars.
 * Escape or × closes it; Details opens the photo's information.
 */
import { esc, svg } from './dom.js';
import { photoImg, showPhotos } from './images.js';
import { PHOTO_TYPES } from '../core/photos.js';

const MAX = 6, STEP = 1.6, DOUBLE = 2.5;
let state = null; // { list, i, details, title, s, tx, ty, fit: {w,h}, bare }
const box = () => document.getElementById('lightbox');
const stage = () => box()?.querySelector('[data-lb-stage]');
const img = () => box()?.querySelector('.lb-img');

/** extra: { label: photo => text or '', run: photo => void } — one more button for the photo shown (like Make main photo). */
export function openLightbox(list, i = 0, { details = null, title = '', extra = null } = {}) {
  if (!list.length) return;
  state = { list, i: Math.min(Math.max(i, 0), list.length - 1), details, title, extra, s: 1, tx: 0, ty: 0, fit: null, bare: false, opener: document.activeElement };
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
  if (el) { el.hidden = true; el.innerHTML = ''; el.classList.remove('lb-bare'); }
  document.documentElement.classList.remove('lightbox-open');
  // Back to whatever opened it, so keyboard users carry on where they were.
  const opener = state?.opener;
  state = null;
  if (opener?.isConnected && typeof opener.focus === 'function') opener.focus();
}
export const lightboxOpen = () => Boolean(state);

function draw() {
  const el = box(), { list, i, title } = state, a = list[i], n = list.length;
  const near = n > 1 ? [list[(i + 1) % n], list[(i - 1 + n) % n]].filter(x => x !== a) : [];
  state.s = 1; state.tx = 0; state.ty = 0; state.fit = null;
  el.setAttribute('aria-label', `${title ? `${title}: ` : ''}photo ${i + 1} of ${n}`);
  el.innerHTML = `<div class="lb-top"><span class="lb-title">${esc(title)}${title ? ' · ' : ''}${esc(a.ref_id || '')} · ${esc(PHOTO_TYPES[a.type] || a.type)}</span>
      <button type="button" class="lb-btn lb-close" data-lb="close" aria-label="Close">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>
    <div class="lb-stage" data-lb-stage data-testid="lb-stage">${photoImg(a.object_key, `${a.ref_id || 'Photo'} full size`, 'lb-img')}</div>
    ${n > 1 ? `<button type="button" class="lb-btn lb-arrow prev" data-lb="prev" aria-label="Previous photo">${svg('<path d="M15 5l-7 7 7 7"/>')}</button>
      <button type="button" class="lb-btn lb-arrow next" data-lb="next" aria-label="Next photo">${svg('<path d="M9 5l7 7-7 7"/>')}</button>` : ''}
    <div class="lb-bottom"><span class="lb-count" data-testid="lb-count">${i + 1} / ${n}</span>
      <div class="lb-zoom" role="group" aria-label="Zoom">
        <button type="button" class="lb-btn lb-z" data-lb="out" aria-label="Zoom out" data-testid="lb-out">${svg('<path d="M6 12h12"/>')}</button>
        <button type="button" class="lb-btn lb-fit" data-lb="fit" aria-label="Fit the whole photo" data-testid="lb-fit">Fit</button>
        <button type="button" class="lb-btn lb-z" data-lb="in" aria-label="Zoom in" data-testid="lb-in">${svg('<path d="M6 12h12M12 6v12"/>')}</button>
      </div>
      <span class="row gap6">${(() => { const t = state.extra?.label(state.list[i]); return t ? `<button type="button" class="lb-btn lb-details" data-lb="extra" data-testid="lb-extra">${esc(t)}</button>` : ''; })()}
      ${state.details ? '<button type="button" class="lb-btn lb-details" data-lb="details">Details</button>' : '<span class="lb-spacer"></span>'}</span></div>
    <p class="lb-hint" aria-hidden="true">Pinch or double-tap to zoom</p>
    <span hidden>${near.map(x => photoImg(x.object_key, '')).join('')}</span>`;
  const im = img();
  im.addEventListener('load', () => { measure(); apply(); });
  showPhotos(el);
  measure();
  apply();
}

/** The photo's size when it fits the screen whole. Uses the stored size until the file has loaded. */
function measure() {
  const st = stage(), im = img(), a = state?.list[state.i];
  if (!st || !im || !a) return;
  const nw = im.naturalWidth || a.width || 3, nh = im.naturalHeight || a.height || 4;
  const W = st.clientWidth, H = st.clientHeight;
  const k = Math.min(W / nw, H / nh);
  state.fit = { w: nw * k, h: nh * k, W, H };
}
/** Keeps a zoomed photo covering the screen: no dragging it off into the dark. */
function clamp() {
  const { fit, s } = state;
  if (!fit) return;
  const ox = Math.max(0, (fit.w * s - fit.W) / 2), oy = Math.max(0, (fit.h * s - fit.H) / 2);
  state.tx = Math.min(ox, Math.max(-ox, state.tx));
  state.ty = Math.min(oy, Math.max(-oy, state.ty));
}
function apply(animate = false) {
  const im = img(), st = stage();
  if (!im || !state?.fit) return;
  im.style.width = `${state.fit.w}px`;
  im.style.height = `${state.fit.h}px`;
  im.style.transition = animate ? 'transform .2s ease' : 'none';
  im.style.transform = `translate(-50%, -50%) translate(${state.tx}px, ${state.ty}px) scale(${state.s})`;
  st.classList.toggle('zoomed', state.s > 1.01);
  const fitBtn = box().querySelector('[data-lb=fit]');
  if (fitBtn) fitBtn.textContent = state.s > 1.01 ? `${Math.round(state.s * 100)}%` : 'Fit';
  box().querySelector('[data-lb=out]')?.toggleAttribute('disabled', state.s <= 1.01);
  box().querySelector('[data-lb=in]')?.toggleAttribute('disabled', state.s >= MAX - 0.01);
}
/** Zooms to scale s, keeping the point (px, py), measured from the screen's centre, where it is. */
function zoomTo(s, px = 0, py = 0, animate = false) {
  const s0 = state.s;
  s = Math.min(MAX, Math.max(1, s));
  state.tx = px - (px - state.tx) * (s / s0);
  state.ty = py - (py - state.ty) * (s / s0);
  state.s = s;
  if (s <= 1.01) { state.s = 1; state.tx = 0; state.ty = 0; }
  clamp();
  apply(animate);
}
/** A screen point as an offset from the stage's centre. */
function fromCentre(x, y) {
  const r = stage().getBoundingClientRect();
  return [x - r.left - r.width / 2, y - r.top - r.height / 2];
}
function step(d) {
  if (!state || state.list.length < 2) return;
  const n = state.list.length;
  state.i = ((state.i + d) % n + n) % n;
  draw();
}
const toggleBars = () => { state.bare = !state.bare; box().classList.toggle('lb-bare', state.bare); };

function wire(el) {
  const pts = new Map();
  let g = null;          // the gesture: { kind: 'pan'|'pinch'|'swipe', ... }
  let lastTap = null, tapTimer = null;

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-lb]');
    if (!b || !state) return;
    const k = b.dataset.lb;
    if (k === 'close') closeLightbox();
    else if (k === 'prev') step(-1);
    else if (k === 'next') step(1);
    else if (k === 'in') zoomTo(state.s * STEP, 0, 0, true);
    else if (k === 'out') zoomTo(state.s / STEP, 0, 0, true);
    else if (k === 'fit') zoomTo(1, 0, 0, true);
    else if (k === 'extra') { state.extra?.run(state.list[state.i]); draw(); }
    else if (k === 'details') { const a = state.list[state.i], go = state.details; closeLightbox(); go(a.id); }
  });

  el.addEventListener('pointerdown', e => {
    if (!state || !e.target.closest('[data-lb-stage]')) return;
    e.preventDefault();
    stage().setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [p1, p2] = [...pts.values()];
      g = { kind: 'pinch', d0: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, s0: state.s, tx0: state.tx, ty0: state.ty, mid0: fromCentre((p1.x + p2.x) / 2, (p1.y + p2.y) / 2) };
    } else if (pts.size === 1) {
      g = { kind: state.s > 1.01 ? 'pan' : 'swipe', x0: e.clientX, y0: e.clientY, tx0: state.tx, ty0: state.ty, moved: false, t0: Date.now() };
    }
  });
  el.addEventListener('pointermove', e => {
    if (!state || !pts.has(e.pointerId) || !g) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.kind === 'pinch' && pts.size >= 2) {
      const [p1, p2] = [...pts.values()];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y), mid = fromCentre((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      const s = Math.min(MAX, Math.max(1, g.s0 * d / g.d0));
      // The point that was under the fingers stays under them, and moves with them.
      state.tx = mid[0] - (g.mid0[0] - g.tx0) * (s / g.s0);
      state.ty = mid[1] - (g.mid0[1] - g.ty0) * (s / g.s0);
      state.s = s;
      clamp();
      apply();
      return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (Math.hypot(dx, dy) > 8) g.moved = true;
    if (g.kind === 'pan') { state.tx = g.tx0 + dx; state.ty = g.ty0 + dy; clamp(); apply(); }
    else if (g.kind === 'swipe' && g.moved) {
      // Follow the finger a little, so the swipe feels connected.
      if (Math.abs(dx) > Math.abs(dy)) { state.tx = state.list.length > 1 ? dx : dx / 4; state.ty = 0; }
      else { state.tx = 0; state.ty = Math.max(0, dy); }
      apply();
    }
  });
  const end = e => {
    if (!state || !pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (!g) return;
    if (g.kind === 'pinch') {
      if (pts.size === 1) { const [q] = [...pts.values()]; g = { kind: state.s > 1.01 ? 'pan' : 'swipe', x0: q.x, y0: q.y, tx0: state.tx, ty0: state.ty, moved: true }; }
      else { g = null; if (state.s <= 1.05) zoomTo(1, 0, 0, true); }
      return;
    }
    const dx = p.x - g.x0, dy = p.y - g.y0, kind = g.kind, moved = g.moved;
    g = null;
    if (e.type === 'pointercancel') { if (kind === 'swipe') { state.tx = 0; state.ty = 0; apply(true); } return; }
    if (kind === 'swipe' && moved) {
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) && state.list.length > 1) { step(dx < 0 ? 1 : -1); return; }
      if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { closeLightbox(); return; }
      state.tx = 0; state.ty = 0; apply(true);
      return;
    }
    if (moved) return;
    // A tap: two quick taps zoom in where tapped (or back to Fit); one tap hides or shows the bars.
    const now = Date.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
      clearTimeout(tapTimer);
      lastTap = null;
      const [px, py] = fromCentre(p.x, p.y);
      if (state.s > 1.01) zoomTo(1, 0, 0, true); else zoomTo(DOUBLE, px, py, true);
      return;
    }
    lastTap = { t: now, x: p.x, y: p.y };
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { lastTap = null; if (state) toggleBars(); }, 320);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);

  el.addEventListener('wheel', e => {
    if (!state || !e.target.closest('[data-lb-stage]')) return;
    e.preventDefault();
    const [px, py] = fromCentre(e.clientX, e.clientY);
    // Trackpad pinches arrive as wheel events with ctrlKey; both zoom.
    zoomTo(state.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), px, py);
  }, { passive: false });

  window.addEventListener('resize', () => { if (state) { measure(); clamp(); apply(); } });

  document.addEventListener('keydown', e => {
    if (!state) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLightbox(); }
    else if (e.key === '+' || e.key === '=') zoomTo(state.s * STEP, 0, 0, true);
    else if (e.key === '-' || e.key === '_') zoomTo(state.s / STEP, 0, 0, true);
    else if (e.key === '0') zoomTo(1, 0, 0, true);
    else if (state.s > 1.01 && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const d = 60;
      if (e.key === 'ArrowLeft') state.tx += d; else if (e.key === 'ArrowRight') state.tx -= d;
      else if (e.key === 'ArrowUp') state.ty += d; else if (e.key === 'ArrowDown') state.ty -= d;
      clamp(); apply(true);
    } else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  }, true);
}
/** Redraws the open viewer's buttons after something about the shown photo changed. */
export function refreshLightbox() { if (state) draw(); }
