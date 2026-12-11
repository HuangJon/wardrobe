/*
 * Drag to reorder. A container marked data-sortable="name" holds items marked data-sort-id.
 * With a mouse, drag an item; on a phone, press and hold it for a moment, then drag. When it's
 * dropped, sortables[name](container, ids in the new order) saves the order. Taps still work as
 * taps, and a short swipe still scrolls. For keyboards, Arrange photos has move buttons.
 */
export const sortables = {};
let drag = null, swallowClick = false;
const HOLD_MS = 320;

const items = box => [...box.querySelectorAll(':scope > [data-sort-id], :scope > * > [data-sort-id]')].filter(el => el.closest('[data-sortable]') === box);
const unit = el => (el.parentElement?.matches('[data-sortable]') ? el : el.parentElement);

function activate() {
  if (!drag || drag.active) return;
  drag.active = true;
  const r = drag.item.getBoundingClientRect();
  drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
  const ghost = drag.item.cloneNode(true);
  ghost.classList.add('sort-ghost');
  Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
  ghost.removeAttribute('data-sort-id');
  document.body.appendChild(ghost);
  drag.ghost = ghost;
  drag.item.classList.add('sort-placeholder');
  drag.box.classList.add('is-sorting');
  try { navigator.vibrate?.(8); } catch { /* not on every device */ }
}
function end(commit) {
  if (!drag) return;
  clearTimeout(drag.timer);
  const { active, box, item, ghost, before } = drag;
  drag = null;
  if (!active) return;
  ghost?.remove();
  item.classList.remove('sort-placeholder');
  box.classList.remove('is-sorting');
  swallowClick = true;
  setTimeout(() => { swallowClick = false; }, 0);
  const ids = items(box).map(el => el.dataset.sortId);
  if (commit && ids.join() !== before) sortables[box.dataset.sortable]?.(box, ids);
}

document.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  const item = e.target.closest?.('[data-sort-id]'), box = item?.closest('[data-sortable]');
  if (!item || !box || box.dataset.sortOff != null) return;
  drag = { item, box, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', active: false, before: items(box).map(el => el.dataset.sortId).join() };
  if (drag.touch) drag.timer = setTimeout(activate, HOLD_MS);
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  drag.x = e.clientX; drag.y = e.clientY;
  const far = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
  if (!drag.active) {
    if (drag.touch) { if (far > 10) { clearTimeout(drag.timer); drag = null; } return; } // moved before the hold: it's a scroll
    if (far < 6) return;
    activate();
  }
  e.preventDefault();
  drag.ghost.style.left = `${e.clientX - drag.dx}px`;
  drag.ghost.style.top = `${e.clientY - drag.dy}px`;
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sort-id]');
  if (!over || over === drag.item || over.closest('[data-sortable]') !== drag.box) return;
  const list = items(drag.box), from = list.indexOf(drag.item), to = list.indexOf(over);
  const a = unit(drag.item), b = unit(over);
  b.parentElement.insertBefore(a, to > from ? b.nextSibling : b);
});
document.addEventListener('pointerup', () => end(true));
document.addEventListener('pointercancel', () => end(false));
// Once dragging on a phone, the page mustn't scroll underneath.
document.addEventListener('touchmove', e => { if (drag?.active) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
// The tap that ends a drag isn't also a tap on the photo.
document.addEventListener('click', e => { if (swallowClick) { e.preventDefault(); e.stopPropagation(); swallowClick = false; } }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag?.active) end(false); });
