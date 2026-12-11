/*
 * Arrange photos: choose which photo comes first (a piece's main photo and thumbnail, a look's
 * cover) and the order after it. Move buttons rather than dragging, so it works the same with a
 * thumb, a mouse or a keyboard.
 */
import { A, actions, render } from './state.js';
import { esc, svg, openSheet, openChild, sheetHead, closeSheet, toast, send, registerSheet, protect, saveFromSheet } from './dom.js';
import { photoImg, showPhotos } from './images.js';
import { PHOTO_TYPES, piecePhotoOrder, arrangeWrites } from '../core/photos.js';
import { lookPhotos } from '../core/look-match.js';
import { sortables } from './sortable.js';

export const ARRANGE = '<path d="M4 6h10M4 12h10M4 18h10"/><path d="M18 4v16M15 7l3-3 3 3M15 17l3 3 3-3"/>';
const d = () => A.repo.data;
const target = f => (f.kind === 'look' ? d().outfits.find(o => o.id === f.id) : d().garments.find(g => g.id === f.id));
const current = f => (f.kind === 'look' ? lookPhotos(target(f), d()).map(x => x.a) : piecePhotoOrder(f.id, d()).map(x => x.a));

actions['arrange-photos'] = el => {
  const f = { kind: el.dataset.kind, id: el.dataset.id };
  f.order = current(f).map(a => a.id);
  f.start = f.order.join();
  openChild({ kind: 'arrange' }, draw, protect(f, { isDirty: x => x.order.join() !== x.start }));
};
registerSheet('arrange', () => draw());

function draw() {
  const f = A.form, t = target(f);
  if (!t) { closeSheet(); return; }
  const byId = new Map(d().assets.map(a => [a.id, a]));
  const list = f.order.map(id => byId.get(id)).filter(a => a && !a.deleted);
  const name = f.kind === 'look' ? t.look_id : t.catalogue_id, first = f.kind === 'look' ? 'Cover' : 'Main photo';
  const n = list.length;
  openSheet(`<div class="sheet">${sheetHead(`Arrange photos · ${name}`)}
    <div class="sheet-body stack">
      <p class="small muted">Drag a photo, or use the arrows. The first photo is the ${f.kind === 'look' ? 'look’s cover' : 'piece’s main photo'} and its thumbnail everywhere. The rest show in this order.</p>
      <ol class="arrange-list" data-testid="arrange-list" data-sortable="arrange">${list.map((a, i) => `<li class="arrange-row${i === 0 ? ' first' : ''}" data-testid="arrange-row" data-sort-id="${a.id}">
        <span class="arrange-pic">${photoImg(a.thumb_key, `${a.ref_id}`)}</span>
        <span class="grow small"><b>${esc(a.ref_id || 'Photo')}</b><span class="tiny muted block">${i === 0 ? `<b class="accent">${first}</b> · ` : `${i + 1} · `}${esc(PHOTO_TYPES[a.type] || '')}</span></span>
        ${i === 0 ? '' : `<button type="button" class="btn small" data-action="arrange-first" data-i="${i}" aria-label="Make ${esc(a.ref_id)} the ${first.toLowerCase()}">Make ${first.toLowerCase()}</button>`}
        <span class="arrange-moves"><button type="button" class="icon-btn" data-action="arrange-move" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(a.ref_id)} earlier">${svg('<path d="M12 19V5M6 11l6-6 6 6"/>')}</button>
          <button type="button" class="icon-btn" data-action="arrange-move" data-i="${i}" data-d="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Move ${esc(a.ref_id)} later">${svg('<path d="M12 5v14M6 13l6 6 6-6"/>')}</button></span>
      </li>`).join('')}</ol>
    </div>
    <div class="sheet-foot"><p class="why tiny">${f.order.join() === f.start ? 'Move a photo to change the order.' : ''}</p><button type="button" class="btn primary" data-action="arrange-save" data-testid="arrange-save" ${f.order.join() === f.start ? 'disabled' : ''}>Save this order</button></div></div>`);
  showPhotos(document.getElementById('dlg'));
}
actions['arrange-move'] = el => {
  const f = A.form, i = Number(el.dataset.i), j = i + Number(el.dataset.d);
  if (j < 0 || j >= f.order.length) return;
  [f.order[i], f.order[j]] = [f.order[j], f.order[i]];
  draw();
  document.querySelector(`[data-action="arrange-move"][data-i="${j}"][data-d="${el.dataset.d}"]:not([disabled])`)?.focus();
};
actions['arrange-first'] = el => { const f = A.form, [x] = f.order.splice(Number(el.dataset.i), 1); f.order.unshift(x); draw(); };
actions['arrange-save'] = async () => {
  const f = A.form, t = target(f), order = [...f.order];
  if (f.kind === 'look') {
    const before = { photo_order: t.photo_order || [], cover_asset_id: t.cover_asset_id || null };
    if (!(await saveFromSheet(() => A.repo.apply({ update: [{ table: 'outfits', id: t.id, revision: t.revision, fields: { photo_order: order, cover_asset_id: order[0] || null } }] })))) return;
    closeSheet(); render();
    toast('Photo order saved', () => { const now = target(f); send(A.repo.apply({ update: [{ table: 'outfits', id: now.id, revision: now.revision, fields: before }] }).then(render)); });
    return;
  }
  const before = new Map(d().garment_assets.filter(l => l.garment_id === t.id && !l.deleted).map(l => [l.id, l.position ?? null]));
  if (!(await saveFromSheet(() => A.repo.apply(arrangeWrites(t.id, order, d()))))) return;
  closeSheet(); render();
  toast(`${d().assets.find(a => a.id === order[0])?.ref_id || 'That photo'} is the main photo now`, () => {
    const update = d().garment_assets.filter(l => before.has(l.id) && (l.position ?? null) !== before.get(l.id)).map(l => ({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { position: before.get(l.id) } }));
    if (update.length) send(A.repo.apply({ update }).then(render));
  });
};
sortables.arrange = (box, ids) => { if (A.sheet?.kind !== 'arrange') return; A.form.order = ids; draw(); };
