/**
 * Adding photos and managing them. One photo is stored once and can show several pieces. Each
 * gets a permanent reference ID (REF-0012) that studies and briefs can cite.
 */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, finishSheet, closeSheet, toast, send, failed, registerSheet, protect } from './dom.js';
import { preparePhoto, photoImg, showPhotos, rememberPhoto } from './images.js';
import { PHOTO, PHOTO_TYPES, VIEWS, nextRefId, sameFile, storageUsed, storageLevel, photoKeys, fmtBytes, photoLinkWrites, OF_ME, photoAddedWrites, photoUses, usesWords, piecePhotoOrder, arrangeWrites } from '../core/photos.js';
import { compareIds, uuid } from '../core/ids.js';
import { lastPhotoType, rememberPhotoType } from './prefs.js';
import { parsePhotoName } from '../core/photo-names.js';
import { openPicker, chosenRow } from './picker.js';
import { openLightbox } from './lightbox.js';
import { chooseFiles } from './drop.js';
import { APPROVED_ROLES, lockedWhy } from '../core/attempts.js';
import { ABOUT, notesOnPhoto, wearNoteWrites } from '../core/wear-notes.js';

const garments = () => A.repo.data.garments.filter(g => !g.deleted).sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id));
const gById = id => A.repo.data.garments.find(g => g.id === id);
const liveLinks = () => A.repo.data.garment_assets.filter(l => !l.deleted);
const NEEDS_PIECE = t => t !== 'body' && t !== 'inspiration';
/** Photos from a shop, as opposed to photos you took. */
export const PRODUCT = t => t === 'product' || t === 'retailer';

/**
 * A button that opens the photo picker. The picker itself is one file input outside the page's
 * redrawn area (index.html), so new data arriving while the picker is open can't lose the choice.
 * It never lists image/heic: that makes Safari turn JPEGs into HEIC.
 */
export const pickPhotos = ({ garmentId = '', assetId = '', multiple = true, label = 'Add photos', cls = 'btn', view = '', icon = ICON.photo, byName = false, type = '', testid = '' } = {}) =>
  `<button type="button" class="${cls}" data-action="pick-photos" data-garment="${esc(garmentId)}" data-asset="${esc(assetId)}" data-view="${esc(view)}" data-type="${esc(type)}" data-byname="${byName ? 1 : 0}" data-multiple="${multiple ? 1 : 0}"${testid ? ` data-testid="${esc(testid)}"` : ''}>${svg(icon)}<span>${esc(label)}</span></button>`;
actions['pick-photos'] = el => {
  const input = document.getElementById('photoInput');
  A.pick = { garmentId: el.dataset.garment || null, assetId: el.dataset.asset || null, view: el.dataset.view || null, type: PHOTO_TYPES[el.dataset.type] ? el.dataset.type : null, look: el.dataset.look || null, byName: el.dataset.byname === '1' };
  input.multiple = el.dataset.multiple === '1';
  input.value = '';
  chooseFiles(input);
};

/* ---------- Choosing and describing new photos ---------- */
changes['photos-picked'] = async el => {
  const files = [...(el.files || [])];
  el.value = '';
  if (!files.length || !A.pick) return;
  const { garmentId, assetId, view: wantView, type: wantType, look: lookId, byName } = A.pick;
  A.pick = null;
  if (storageLevel(storageUsed(A.repo.data.assets)) === 'full') { failed('Photo storage is nearly full (900 MB). Archive older photos in Settings before adding more.'); return; }
  if (A.sheet?.kind === 'add-menu' || A.sheet?.kind === 'photo') closeSheet();
  const target = assetId ? A.repo.data.assets.find(a => a.id === assetId) : null;
  // Open on top first, so the popup underneath (a study, say) keeps its own state for Back.
  openChild({ kind: 'add-photos' }, drawAdd, protect({ busy: true, items: [], garmentId, assetId, lookId, problems: [], byName, kind: 'mine' }, { isDirty: f => f.items.length > 0 }));
  // A photo added to a look starts out showing that look's pieces.
  const lookIds = lookId ? A.repo.data.outfit_items.filter(i => i.outfit_id === lookId && !i.deleted && i.garment_id).map(i => i.garment_id) : [];
  for (const file of files) {
    try {
      const prep = await preparePhoto(file);
      const dup = target ? null : sameFile(A.repo.data.assets, prep.sha);
      const remembered = lastPhotoType() || 'fit';
      const type = target?.type || wantType || (wantView === 'fit' ? 'fit' : wantView && remembered === 'fit' ? 'flat_lay' : remembered);
      if (byName) { A.form.items.push(fromName(file.name, prep, dup)); continue; }
      A.form.items.push({
        prep, dup, type, view: wantView && !A.form.items.length ? wantView : type === 'outfit' ? '' : A.form.items.length ? 'detail' : (type === 'fit' ? 'fit' : 'front'), captured_on: prep.capturedOn || '',
        shows: target ? liveLinks().filter(l => l.asset_id === target.id).map(l => l.garment_id) : garmentId ? [garmentId] : [...lookIds],
      });
    } catch (e) { A.form.problems.push(`${file.name}: ${e.reason || 'couldn’t be read.'}`); }
  }
  A.form.busy = false;
  if (A.sheet?.kind === 'add-photos') drawAdd();
};

/** A photo whose file name says where it goes: "TR-05_front.jpg", or "REF-0011.jpg" to fill that reference. */
function fromName(name, prep, dup) {
  const n = parsePhotoName(name);
  const byCat = new Map(A.repo.data.garments.filter(g => !g.deleted).map(g => [g.catalogue_id, g]));
  const fill = n.refId ? A.repo.data.assets.find(a => a.ref_id === n.refId && !a.deleted && a.ingestion_state !== 'ready') : null;
  const shows = fill ? liveLinks().filter(l => l.asset_id === fill.id).map(l => l.garment_id) : n.garmentIds.map(id => byCat.get(id)?.id).filter(Boolean);
  const unknown = n.garmentIds.filter(id => !byCat.has(id));
  return { prep, dup, fill: fill?.id || null, named: Boolean(n.type), type: fill?.type || n.type || kindType('mine', n.view), view: n.view, captured_on: prep.capturedOn || '', shows, fromName: { ...n, unknown } };
}
/** My photos are on me or laid flat; product photos come from the shop. */
const kindType = (kind, view) => (kind === 'product' ? 'product' : view === 'fit' || !view ? 'fit' : 'flat_lay');
actions['np-kind'] = el => {
  A.form.kind = el.dataset.v;
  for (const it of A.form.items) if (!it.named && !it.fill && !it.dup) { it.type = kindType(A.form.kind, it.view); if (it.type !== 'fit' && it.view === 'fit') it.view = 'front'; }
  drawAdd();
};

function addProblems() {
  const f = A.form;
  if (f.busy) return ['Getting the photos ready…'];
  if (!f.items.length) return ['No photos to add.'];
  const out = [];
  if (f.items.some(i => !i.dup && !i.fill && NEEDS_PIECE(i.type) && !i.shows.length)) out.push('Say which piece each photo shows.');
  return out;
}
function addLabel() {
  const f = A.form, n = f.items.length;
  if (f.lookId) { const o = A.repo.data.outfits.find(x => x.id === f.lookId); if (o) return `Add ${n === 1 ? 'photo' : `${n} photos`} to ${o.look_id}`; }
  if (f.assetId) return `Add the file for ${A.repo.data.assets.find(a => a.id === f.assetId)?.ref_id || 'this reference'}`;
  const g = f.garmentId && gById(f.garmentId);
  const word = n === 1 ? 'photo' : `${n} photos`;
  return g && f.items.every(i => i.shows.includes(g.id)) ? `Add ${word} to ${g.catalogue_id}` : `Add ${word}`;
}

function drawAdd() {
  const f = A.form;
  const p = addProblems();
  const options = garments();
  const target = f.assetId && A.repo.data.assets.find(a => a.id === f.assetId);
  const row = (it, i) => {
    const shows = it.shows.map(id => gById(id)).filter(Boolean);
    return `<div class="panel pad stack new-photo" data-testid="new-photo">
      <div class="row new-photo-top"><img class="new-photo-pic" src="${it.prep.previewUrl}" alt="New photo ${i + 1}">
        <div class="stack tight grow"><b class="small">${esc(it.prep.name)}</b><span class="tiny muted">${esc(fmtBytes(it.prep.view.bytes))} · ${it.prep.view.width}×${it.prep.view.height}</span>
          ${it.dup ? `<span class="tiny nudge">Already stored as ${esc(it.dup.ref_id)}. Saving links that photo instead of storing it twice.</span>` : ''}
          ${it.fromName ? `<span class="tiny ${it.shows.length || it.fill ? 'muted' : 'nudge'}" data-testid="from-name">${it.fill ? `Fills ${esc(A.repo.data.assets.find(a => a.id === it.fill)?.ref_id || '')}` : it.shows.length ? `From the name: ${esc(it.shows.map(id => gById(id)?.catalogue_id).join(' + '))}${it.view ? ` · ${esc(VIEWS[it.view])}` : ''}` : 'No ID in the name: choose the piece below'}${it.fromName.unknown.length ? ` · ${esc(it.fromName.unknown.join(', '))} not in your closet` : ''}</span>` : ''}</div></div>
      ${it.dup || target || it.fill ? '' : `<div class="grid2">
        <label class="f"><span>Kind of photo</span><select id="np-type-${i}" data-change="np-type" data-i="${i}">${Object.entries(PHOTO_TYPES).map(([k, v]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label class="f"><span>View</span><select id="np-view-${i}" data-change="np-view" data-i="${i}"><option value="">None</option>${Object.entries(VIEWS).map(([k, v]) => `<option value="${k}" ${k === it.view ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      </div>
      <label class="f"><span>Taken on</span><input id="np-date-${i}" type="date" value="${esc(it.captured_on)}" data-input="np-date" data-i="${i}"></label>`}
      ${target || it.fill ? '' : `<div class="stack tight" data-testid="np-shows"><span class="flabel">Shows ${NEEDS_PIECE(it.type) && !it.dup ? '' : '<span class="optional">(optional)</span>'}</span>
        ${shows.length ? chosenRow(shows, g => `data-action="np-unshow" data-i="${i}" data-id="${g.id}"`) : '<span class="tiny muted">No piece yet</span>'}
        <button type="button" class="btn" data-action="np-choose" data-i="${i}" data-testid="np-choose">${svg(ICON.search)}${shows.length ? 'Change pieces' : 'Choose the pieces in it'}</button></div>`}
    </div>`;
  };
  openSheet(`<div class="sheet">${sheetHead(target ? `File for ${target.ref_id}` : 'New photos')}
    <div class="sheet-body">
      ${f.busy ? '<p class="small" role="status">Getting the photos ready on this device…</p>' : ''}
      ${f.byName ? `<div class="stack tight"><span class="flabel">These are</span><div class="seg" role="group"><button type="button" data-action="np-kind" data-v="mine" aria-pressed="${f.kind === 'mine'}">My photos</button><button type="button" data-action="np-kind" data-v="product" aria-pressed="${f.kind === 'product'}">Product photos</button></div>
        <span class="tiny muted">Each file is matched to its piece by the ID in its name, like TR-05_front.jpg or REF-0011.jpg. A word in the name (product, on me, flat, front, back, label) sets the kind or view.</span></div>` : ''}
      ${f.problems.length ? `<div class="notice">${f.problems.map(esc).join('<br>')}</div>` : ''}
      ${f.items.length > 1 && !target ? (() => { const free = f.items.filter(it => !it.dup && !it.fill); const same = k => (free.length && free.every(it => String(it[k]) === String(free[0][k])) ? free[0][k] : '');
        return `<div class="panel pad stack tight" data-testid="np-all"><b class="small">For all ${f.items.length} photos</b>
        <div class="grid2"><label class="f"><span>Kind</span><select id="np-all-type" data-change="np-all-type"><option value="" ${same('type') ? '' : 'selected'}>Mixed</option>${Object.entries(PHOTO_TYPES).map(([k, v]) => `<option value="${k}" ${k === same('type') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label class="f"><span>Taken on</span><input id="np-all-date" type="date" value="${esc(same('captured_on'))}" data-change="np-all-date"></label></div>
        <button type="button" class="btn" data-action="np-all-choose" data-testid="np-all-choose">${svg(ICON.search)}Pieces in all of them</button>
        <span class="tiny muted">Sets every photo at once; change any one below.</span></div>`; })() : ''}
      ${f.items.map(row).join('')}
      <p class="tiny muted">Each photo is resized on this device to about ${esc(fmtBytes(250 * 1024))}, whole, with its location removed. Your original stays where it is.</p>
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(p.join(' '))}</p><button type="button" class="btn primary" data-action="np-save" ${p.length ? 'disabled' : ''}>${esc(addLabel())}</button></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}

// Registered so the piece picker can step back to it.
registerSheet('add-photos', () => drawAdd());
const item = el => A.form.items[Number(el.dataset.i)];
changes['np-type'] = el => {
  const it = item(el);
  it.type = el.value;
  if (it.type !== 'fit' && it.view === 'fit') it.view = 'front';
  if (it.type === 'fit' && it.view === 'front') it.view = 'fit';
  rememberPhotoType(el.value);
  drawAdd();
};
changes['np-view'] = el => { item(el).view = el.value; };
inputs['np-date'] = el => { item(el).captured_on = el.value; };
changes['np-show'] = el => { if (el.value) item(el).shows.push(el.value); drawAdd(); };
/** Which pieces a photo shows: the searchable picker, starting on pieces marked "photo of me to add" when it's a photo of me. */
actions['np-choose'] = el => {
  const it = item(el);
  const marked = OF_ME.includes(it.type) && A.repo.data.garments.some(g => g.photo_to_add && !g.deleted && !it.shows.includes(g.id));
  openPicker({ title: 'Which pieces are in this photo?', selected: it.shows, wishlist: true, quick: marked && !it.shows.length ? 'to_add' : '', done: ids => { it.shows = ids; drawAdd(); } });
};
/* The same kind, date or pieces for every new photo at once. */
const freeItems = () => A.form.items.filter(it => !it.dup && !it.fill);
changes['np-all-type'] = el => { if (!el.value) return; for (const it of freeItems()) { it.type = el.value; if (it.type !== 'fit' && it.view === 'fit') it.view = 'front'; } drawAdd(); };
changes['np-all-date'] = el => { for (const it of freeItems()) it.captured_on = el.value; drawAdd(); };
actions['np-all-choose'] = () => {
  const all = A.form.items, common = all[0].shows.filter(id => all.every(it => it.shows.includes(id)));
  openPicker({ title: `Which pieces are in all ${all.length} photos?`, selected: common, wishlist: true, done: ids => { for (const it of all) it.shows = [...new Set([...it.shows.filter(id => !common.includes(id)), ...ids])]; drawAdd(); } });
};
actions['np-unshow'] = el => { const it = item(el); it.shows = it.shows.filter(id => id !== el.dataset.id); drawAdd(); };

/** Links an existing photo to a piece, bringing back an old link rather than adding a second. */
function linkWrites(assetId, garmentIds, view = null) {
  const insert = [], update = [];
  for (const gid of garmentIds) {
    const old = A.repo.data.garment_assets.find(l => l.asset_id === assetId && l.garment_id === gid);
    if (!old) insert.push({ id: uuid(), garment_id: gid, asset_id: assetId, view, confirmed: true });
    else if (old.deleted) update.push({ table: 'garment_assets', id: old.id, revision: old.revision, fields: { deleted: false } });
  }
  return { insert, update };
}

actions['np-save'] = async () => {
  if (addProblems().length) return;
  const f = A.form, items = f.items, assetId = f.assetId;
  finishSheet();
  const uid = A.repo.uid();
  let done = 0, broke = 0;
  const ofMe = new Set();
  for (const it of items) {
    try {
      // Recheck after earlier files in this batch have finished uploading.
      // Explicitly filling a reference retains that reference's identity.
      const dup = !(it.fill || assetId) && sameFile(A.repo.data.assets.filter(a => a.ingestion_state === 'ready'), it.prep.sha);
      if (dup) {
        const w = linkWrites(dup.id, it.shows, it.view || null);
        const toLook = f.lookId && !A.repo.data.asset_links.some(l => l.asset_id === dup.id && l.outfit_id === f.lookId && !l.deleted) ? [{ id: uuid(), asset_id: dup.id, outfit_id: f.lookId }] : [];
        if (w.insert.length || w.update.length || toLook.length) await A.repo.apply({ insert: { garment_assets: w.insert, asset_links: toLook }, update: w.update });
        if (OF_ME.includes(dup.type)) it.shows.forEach(id => ofMe.add(id));
        done += 1;
        continue;
      }
      const existing = (it.fill || assetId) && A.repo.data.assets.find(a => a.id === (it.fill || assetId));
      const id = existing ? existing.id : uuid();
      const keys = photoKeys(uid, id);
      const facts = {
        ...keys, ingestion_state: 'uploading', original_filename: it.prep.name, original_sha256: it.prep.sha,
        viewing_sha256: it.prep.view.sha, thumb_sha256: it.prep.thumb.sha, mime: 'image/jpeg',
        viewing_bytes: it.prep.view.bytes, thumb_bytes: it.prep.thumb.bytes, width: it.prep.view.width, height: it.prep.view.height,
        captured_on: existing?.captured_on || it.captured_on || null,
      };
      if (existing) await A.repo.apply({ update: [{ table: 'assets', id, revision: existing.revision, fields: facts }] });
      else {
        const w = linkWrites(id, it.shows, it.view || null);
        await A.repo.apply({ insert: { assets: [{ id, ref_id: nextRefId(A.repo.data.assets), type: it.type, source: PRODUCT(it.type) ? 'Product photo' : 'My photo', ...facts }], garment_assets: w.insert, asset_links: f.lookId ? [{ id: uuid(), asset_id: id, outfit_id: f.lookId }] : [] } });
      }
      toast(`Uploading ${done + broke + 1} of ${items.length}…`);
      await A.repo.uploadImage(keys.object_key, it.prep.view.blob);
      await A.repo.uploadImage(keys.thumb_key, it.prep.thumb.blob);
      rememberPhoto(keys.object_key, it.prep.view.blob);
      rememberPhoto(keys.thumb_key, it.prep.thumb.blob);
      const now = A.repo.data.assets.find(a => a.id === id);
      await A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields: { ingestion_state: 'ready' } }] });
      if (OF_ME.includes(now.type)) (existing ? liveLinks().filter(l => l.asset_id === id).map(l => l.garment_id) : it.shows).forEach(g => ofMe.add(g));
      done += 1;
    } catch {
      broke += 1;
      const now = A.repo.data.assets.find(a => a.object_key && a.original_sha256 === it.prep.sha && a.ingestion_state === 'uploading');
      if (now) send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'failed' } }] }));
    }
  }
  await clearPhotoToAdd([...ofMe]);
  render();
  if (broke) failed(`${broke === 1 ? 'A photo' : `${broke} photos`} didn’t upload. Check your connection, then use “Add the file” on it.`);
  else toast(done === 1 ? 'Photo added' : `${done} photos added`);
};

/* ---------- One photo ---------- */
const TYPE_LABEL = PHOTO_TYPES;
export function openPhoto(assetId) {
  A.form = null;
  openChild({ kind: 'photo', id: assetId }, drawPhoto);
}
function drawPhoto() {
  const a = A.repo.data.assets.find(x => x.id === A.sheet.id);
  if (!a) { closeSheet(); return; }
  const links = liveLinks().filter(l => l.asset_id === a.id);
  const shows = links.map(l => ({ l, g: gById(l.garment_id) })).filter(x => x.g);
  openSheet(`<div class="sheet">${sheetHead(a.ref_id || 'Photo')}
    <div class="sheet-body">
      ${a.ingestion_state === 'ready' ? `<button type="button" class="photo-full" data-action="ph-view" data-testid="ph-view" aria-label="View ${esc(a.ref_id || 'the photo')} full screen">${photoImg(a.object_key, `${a.ref_id}: ${TYPE_LABEL[a.type] || a.type}`)}</button>` : `<div class="notice">${a.ingestion_state === 'failed' ? 'This upload didn’t finish.' : 'No file yet.'}</div>${pickPhotos({ assetId: a.id, multiple: false, label: 'Add the file' })}`}
      <dl class="facts">
        <div><dt>Reference</dt><dd>${esc(a.ref_id || '–')}</dd></div>
        <div><dt>Kind</dt><dd><select id="phType" data-change="ph-type" aria-label="Kind of photo" ${a.approved_label ? 'disabled' : ''}>${Object.entries(PHOTO_TYPES).map(([k, v]) => `<option value="${k}" ${k === a.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></dd></div>
        ${a.captured_on ? `<div><dt>Taken on</dt><dd>${esc(a.captured_on)}</dd></div>` : ''}
        ${a.type === 'model' ? `<div><dt>Model height</dt><dd><input id="phModelH" class="mini-input" inputmode="numeric" value="${a.model_height_mm ? a.model_height_mm / 10 : ''}" placeholder="cm" data-change="ph-model-h" aria-label="Model height in cm"></dd></div>
          <div><dt>Size shown</dt><dd><input id="phSize" class="mini-input" maxlength="30" value="${esc(a.size_shown || '')}" placeholder="IT48" data-change="ph-size" aria-label="Size the model wears"></dd></div>
          <div><dt>Same item?</dt><dd><select id="phMatch" data-change="ph-match" aria-label="Is it the exact item"><option value="">Not sure</option>${Object.entries(MATCH).map(([k, v]) => `<option value="${k}" ${a.match === k ? 'selected' : ''}>${v}</option>`).join('')}</select></dd></div>` : ''}
        ${a.type === 'body' ? `<div><dt>Editing canvas</dt><dd><label class="check"><input type="checkbox" id="phCanvas" data-change="ph-canvas" ${a.canvas ? 'checked' : ''}><span>Use as the body for renders</span></label></dd></div>` : ''}
        ${a.viewing_bytes ? `<div><dt>Stored</dt><dd>${esc(fmtBytes((a.viewing_bytes || 0) + (a.thumb_bytes || 0)))} · ${a.width}×${a.height}</dd></div>` : ''}
        ${a.source_url ? `<div><dt>From</dt><dd class="wrap-any">${/^https?:\/\//i.test(a.source_url) ? `<a href="${esc(a.source_url)}" target="_blank" rel="noopener noreferrer" data-testid="photo-source">Open on ${esc(hostOf(a.source_url))}</a>` : esc(a.source_url)}</dd></div>` : ''}
      </dl>
      <div class="stack tight"><span class="flabel">Shows</span>
        ${shows.length ? chosenRow(shows.map(x => x.g), g => `data-action="ph-unlink" data-id="${shows.find(x => x.g.id === g.id).l.id}"`, g => { const l = shows.find(x => x.g.id === g.id).l;
          return `<select class="mini-select" data-change="ph-link-view" data-id="${l.id}" aria-label="What this photo shows of ${esc(g.catalogue_id)}" data-testid="ph-link-view"><option value="">View: none</option>${Object.entries(VIEWS).map(([k, v]) => `<option value="${k}" ${l.view === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>${mainButton(a, g)}`; }) : '<span class="tiny muted">No piece</span>'}
        <button type="button" class="btn" data-action="ph-choose" data-testid="ph-choose">${svg(ICON.search)}${shows.length ? 'Change pieces' : 'Choose the pieces in it'}</button>
        <span class="tiny muted">One photo, stored once, can show several pieces. × takes it off that piece only; the photo stays.</span></div>
      ${OF_ME.includes(a.type) && a.type !== 'body' ? wearNotesBlock(a, shows.map(x => x.g)) : ''}
      ${a.ingestion_state === 'ready' && ['render', 'body', 'fit', 'outfit', 'model', 'product', 'flat_lay'].includes(a.type) ? approvedBlock(a) : ''}
      ${(() => { const used = usesWords(photoUses(a.id, A.repo.data)), locked = lockedWhy(a); return `<div class="stack tight" data-testid="ph-delete-box">
        <button type="button" class="btn danger" data-action="ph-delete" data-testid="ph-delete" ${locked ? 'disabled' : ''}>Delete ${esc(a.ref_id || 'this photo')} everywhere</button>
        <span class="tiny muted" data-testid="ph-uses">${locked ? esc(locked) : used ? `It’s used on ${esc(used)}. Deleting takes it off all of them (you can undo).` : 'Nothing else uses it.'}</span></div>`; })()}
    </div></div>`);
  showPhotos(document.getElementById('dlg'));
}
registerSheet('photo', drawPhoto);
const current = () => A.repo.data.assets.find(x => x.id === A.sheet.id);
const redrawPhoto = p => p.then(() => { if (A.sheet?.kind === 'photo') drawPhoto(); });
const MATCH = { exact: 'Exact item', other_size: 'Same item, other size', other_colour: 'Same item, other colour', other_season: 'Same item, other season' };
const setPhoto = fields => { const a = current(); send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields }] }))); };
actions['ph-view'] = () => { const a = current(); if (a) openLightbox([a], 0, { title: a.ref_id || '' }); };
changes['ph-model-h'] = el => { const cm = Number(el.value); setPhoto({ model_height_mm: el.value && cm >= 100 && cm <= 250 ? Math.round(cm * 10) : null }); };
changes['ph-size'] = el => setPhoto({ size_shown: el.value.trim().slice(0, 30) || null });
changes['ph-match'] = el => setPhoto({ match: el.value || null });
/** One body photo is the editing canvas (BODY-01); choosing another moves it. */
changes['ph-canvas'] = el => {
  const a = current();
  const others = A.repo.data.assets.filter(x => x.canvas && x.id !== a.id && !x.deleted).map(x => ({ table: 'assets', id: x.id, revision: x.revision, fields: { canvas: false } }));
  const was = A.repo.data.assets.filter(x => x.canvas && !x.deleted).map(x => x.id);
  send(redrawPhoto(A.repo.apply({ update: [...others, { table: 'assets', id: a.id, revision: a.revision, fields: { canvas: el.checked } }] })));
  // The body used for renders is an accepted reference: changing it says so and can be undone.
  const before = was.filter(id => id !== a.id).map(id => A.repo.data.assets.find(x => x.id === id)?.ref_id).filter(Boolean);
  toast(el.checked ? (before.length ? `${a.ref_id} is now the body for renders, instead of ${before.join(', ')}` : `${a.ref_id} is now the body for renders`) : `${a.ref_id} is no longer the body for renders`, () => {
    const back = A.repo.data.assets.filter(x => !x.deleted && (x.canvas || was.includes(x.id))).filter(x => Boolean(x.canvas) !== was.includes(x.id))
      .map(x => ({ table: 'assets', id: x.id, revision: x.revision, fields: { canvas: was.includes(x.id) } }));
    if (back.length) send(redrawPhoto(A.repo.apply({ update: back })));
  });
};
/* The piece's main photo (first, and its thumbnail everywhere): set from the photo itself. */
function mainButton(a, g) {
  if (a.ingestion_state !== 'ready') return '';
  const order = piecePhotoOrder(g.id, A.repo.data);
  if (order.length < 2) return '';
  return order[0].a.id === a.id ? `<span class="pill good tiny" data-testid="ph-is-main">Main photo of ${esc(g.catalogue_id)}</span>`
    : `<button type="button" class="btn small" data-action="ph-make-main" data-g="${g.id}" data-testid="ph-make-main">Make it ${esc(g.catalogue_id)}’s main photo</button>`;
}
/** Puts a photo first on a piece: its main photo and thumbnail everywhere. With Undo. */
export function makeMainPhoto(g, a, after = () => {}) {
  const ids = piecePhotoOrder(g.id, A.repo.data).map(x => x.a.id);
  const before = new Map(A.repo.data.garment_assets.filter(l => l.garment_id === g.id && !l.deleted).map(l => [l.id, l.position ?? null]));
  send(A.repo.apply(arrangeWrites(g.id, [a.id, ...ids.filter(id => id !== a.id)], A.repo.data)).then(after));
  toast(`${a.ref_id} is ${g.catalogue_id}’s main photo now`, () => {
    const update = A.repo.data.garment_assets.filter(l => before.has(l.id) && (l.position ?? null) !== before.get(l.id)).map(l => ({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { position: before.get(l.id) } }));
    if (update.length) send(A.repo.apply({ update }).then(after));
  });
}
/** Whether this photo is the piece's main photo now. */
export const isMainPhoto = (g, a) => piecePhotoOrder(g.id, A.repo.data)[0]?.a.id === a.id;
actions['ph-make-main'] = el => makeMainPhoto(A.repo.data.garments.find(x => x.id === el.dataset.g), current(), () => { if (A.sheet?.kind === 'photo') drawPhoto(); });

/* ---------- How you wore it: notes on a photo of you ---------- */
function wearNotesBlock(a, pieces) {
  const notes = notesOnPhoto(a.id, A.repo.data), f = A.noting?.id === a.id ? A.noting : null;
  return `<div class="stack tight" data-testid="wear-notes"><span class="flabel">How you wore it</span>
    ${notes.map(o => `<div class="wear-note" data-testid="wear-note"><span class="pill">${esc(ABOUT[o.about] || 'Note')}</span><span class="small grow">${esc(o.text)}${(o.garment_refs || []).length ? ` <span class="tiny muted">${esc(o.garment_refs.join(', '))}</span>` : ''}</span>
      <button type="button" class="icon-btn" data-action="wn-remove" data-id="${o.id}" aria-label="Remove this note">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button></div>`).join('')}
    ${f ? `<div class="panel pad stack tight" data-testid="wn-form">
        <label class="f"><span>About</span><select id="wnAbout" data-change="wn-about">${Object.entries(ABOUT).map(([k, v]) => `<option value="${k}" ${f.about === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        ${pieces.length ? `<div class="row wrap gap6" role="group" aria-label="Which pieces">${pieces.map(g => `<button type="button" class="chip${f.pieces.includes(g.catalogue_id) ? ' on' : ''}" aria-pressed="${f.pieces.includes(g.catalogue_id)}" data-action="wn-piece" data-id="${esc(g.catalogue_id)}">${esc(g.catalogue_id)}</button>`).join('')}</div>` : ''}
        <label class="f"><span>What you noticed</span><textarea id="wnText" rows="2" maxlength="2000" data-input="wn-text" placeholder="The waist sat at my hips with the belt">${esc(f.text)}</textarea></label>
        <span class="tiny muted">Kept as something you saw while wearing it, not a measurement.</span>
        <div class="row gap8"><button type="button" class="btn primary small" data-action="wn-save" data-testid="wn-save">Add the note</button><button type="button" class="btn small" data-action="wn-cancel">Cancel</button></div></div>`
      : `<button type="button" class="btn" data-action="wn-open" data-testid="wn-open">Add a note on how it wore</button>`}
  </div>`;
}
actions['wn-open'] = () => { const a = current(); const pieces = A.repo.data.garment_assets.filter(l => l.asset_id === a.id && !l.deleted).map(l => A.repo.data.garments.find(g => g.id === l.garment_id)).filter(Boolean); A.noting = { id: a.id, about: 'waist', text: '', pieces: pieces.length === 1 ? [pieces[0].catalogue_id] : [] }; drawPhoto(); document.getElementById('wnText')?.focus(); };
actions['wn-cancel'] = () => { A.noting = null; drawPhoto(); };
changes['wn-about'] = el => { if (A.noting) A.noting.about = el.value; };
inputs['wn-text'] = el => { if (A.noting) A.noting.text = el.value; };
actions['wn-piece'] = el => { const f = A.noting; if (!f) return; f.pieces = f.pieces.includes(el.dataset.id) ? f.pieces.filter(x => x !== el.dataset.id) : [...f.pieces, el.dataset.id]; f.text = document.getElementById('wnText')?.value ?? f.text; drawPhoto(); };
actions['wn-save'] = () => {
  const a = current(), f = A.noting;
  if (!f) return;
  f.text = document.getElementById('wnText')?.value ?? f.text;
  const w = wearNoteWrites({ id: uuid(), assetId: a.id, about: f.about, text: f.text, pieces: f.pieces });
  if (w.error) { failed(w.error); return; }
  A.noting = null;
  send(redrawPhoto(A.repo.apply(w)));
  toast('Note added');
};
actions['wn-remove'] = el => {
  const o = A.repo.data.observations.find(x => x.id === el.dataset.id);
  if (!o) return;
  send(redrawPhoto(A.repo.apply({ update: [{ table: 'observations', id: o.id, revision: o.revision, fields: { deleted: true } }] })));
  toast('Note removed', () => { const x = A.repo.data.observations.find(y => y.id === o.id); if (x) send(redrawPhoto(A.repo.apply({ update: [{ table: 'observations', id: x.id, revision: x.revision, fields: { deleted: false } }] }))); });
};

/* ---------- Approved references: accepted, locked until unapproved ---------- */
function approvedBlock(a) {
  if (a.approved_label) return `<div class="notice stack tight" data-testid="ph-approved"><span class="small"><b>Approved reference</b> · ${esc(a.approved_label)} · ${esc(APPROVED_ROLES[a.approved_role] || 'Primary')}</span>
    <span class="tiny">Locked: it can’t be deleted, replaced or changed in kind, and studies send it as it is instead of making it again.</span>
    <button type="button" class="btn small" data-action="ph-unapprove" data-testid="ph-unapprove">Unapprove</button></div>`;
  const f = A.approving?.id === a.id ? A.approving : null;
  if (!f) return `<button type="button" class="btn" data-action="ph-approve-open" data-testid="ph-approve-open">Approve as a reference</button>`;
  return `<div class="panel pad stack tight" data-testid="ph-approve"><b class="small">Approve ${esc(a.ref_id)} as a reference</b>
    <div class="grid2"><label class="f"><span>Name it</span><input id="phApLabel" maxlength="60" value="${esc(f.label)}" placeholder="BODY-01 V3" data-input="ph-ap-label"></label>
      <label class="f"><span>Use</span><select id="phApRole" data-change="ph-ap-role">${Object.entries(APPROVED_ROLES).map(([k, v]) => `<option value="${k}" ${f.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <span class="tiny muted">Primary is the one to use; fallback if it can’t be. Once approved it’s locked.</span>
    <div class="row gap8"><button type="button" class="btn primary small" data-action="ph-approve" data-testid="ph-approve-save">Approve</button><button type="button" class="btn small" data-action="ph-approve-cancel">Cancel</button></div></div>`;
}
actions['ph-approve-open'] = () => { const a = current(); A.approving = { id: a.id, label: a.type === 'body' ? 'BODY-01' : '', role: 'primary' }; drawPhoto(); document.getElementById('phApLabel')?.focus(); };
actions['ph-approve-cancel'] = () => { A.approving = null; drawPhoto(); };
inputs['ph-ap-label'] = el => { if (A.approving) A.approving.label = el.value; };
changes['ph-ap-role'] = el => { if (A.approving) A.approving.role = el.value; };
actions['ph-approve'] = () => {
  const a = current(), f = A.approving, label = (document.getElementById('phApLabel')?.value || f?.label || '').trim().slice(0, 60);
  if (!label) { failed('Give it a name first, like BODY-01 V3.'); return; }
  A.approving = null;
  send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { approved_label: label, approved_role: f.role || 'primary' } }] })));
  toast(`${a.ref_id} approved as ${label}`, () => { const now = current(); if (now) send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { approved_label: null, approved_role: null } }] }))); });
};
actions['ph-unapprove'] = () => {
  const a = current(), was = { approved_label: a.approved_label, approved_role: a.approved_role };
  send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { approved_label: null, approved_role: null } }] })));
  toast(`${a.ref_id} is no longer approved`, () => { const now = current(); if (now) send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: was }] }))); });
};
changes['ph-type'] = el => { const a = current(); send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { type: el.value } }] }))); };
actions['ph-choose'] = () => {
  const id = A.sheet.id, had = liveLinks().filter(l => l.asset_id === id);
  openPicker({ title: 'Which pieces are in this photo?', selected: had.map(l => l.garment_id), wishlist: true, done: ids => {
    const keep = new Set(ids);
    const w = linkWrites(id, ids.filter(g => !had.some(l => l.garment_id === g)));
    const update = [...w.update, ...had.filter(l => !keep.has(l.garment_id)).map(l => ({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { deleted: true } }))];
    const a = current();
    if (!w.insert.length && !update.length) return;
    send(redrawPhoto(A.repo.apply({ insert: { garment_assets: w.insert }, update }).then(() => (OF_ME.includes(a?.type) ? clearPhotoToAdd(ids) : null))));
    toast('Pieces in this photo changed', () => {
      const now = l => A.repo.data.garment_assets.find(x => x.id === l.id);
      const back = [...w.insert.map(l => [now(l), true]), ...update.map(u => [now(u), !u.fields.deleted])].filter(([l]) => l)
        .map(([l, deleted]) => ({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { deleted } }));
      send(redrawPhoto(A.repo.apply({ update: back })));
    });
  } });
};
changes['ph-link'] = el => {
  if (!el.value) return;
  const w = linkWrites(A.sheet.id, [el.value]);
  send(redrawPhoto(A.repo.apply({ insert: { garment_assets: w.insert }, update: w.update })));
  drawPhoto();
};
/** Which view a photo shows of one piece (front, back, label…), changed in place. */
changes['ph-link-view'] = el => {
  const l = A.repo.data.garment_assets.find(x => x.id === el.dataset.id);
  if (!l) return;
  const was = l.view || null, now = el.value || null;
  send(redrawPhoto(A.repo.apply({ update: [{ table: 'garment_assets', id: l.id, revision: l.revision, fields: { view: now } }] })));
  toast(`View set to ${now ? VIEWS[now] : 'none'}`, () => { const x = A.repo.data.garment_assets.find(y => y.id === l.id); if (x) send(redrawPhoto(A.repo.apply({ update: [{ table: 'garment_assets', id: x.id, revision: x.revision, fields: { view: was } }] }))); });
};
actions['ph-unlink'] = el => {
  const l = A.repo.data.garment_assets.find(x => x.id === el.dataset.id);
  const g = gById(l.garment_id);
  send(redrawPhoto(A.repo.apply({ update: [{ table: 'garment_assets', id: l.id, revision: l.revision, fields: { deleted: true } }] })));
  drawPhoto();
  toast(`Removed ${g.catalogue_id} from this photo`, () => {
    const now = A.repo.data.garment_assets.find(x => x.id === l.id);
    send(redrawPhoto(A.repo.apply({ update: [{ table: 'garment_assets', id: now.id, revision: now.revision, fields: { deleted: false } }] })));
  });
};
actions['ph-delete'] = () => {
  const a = current();
  if (lockedWhy(a)) { failed(lockedWhy(a)); return; }
  const used = usesWords(photoUses(a.id, A.repo.data));
  send(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { deleted: true } }] }));
  finishSheet();
  toast(`Deleted ${a.ref_id || 'the photo'}${used ? ` from ${used}` : ''}`, () => {
    const now = A.repo.data.assets.find(x => x.id === a.id);
    send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { deleted: false } }] }));
  });
};
actions['open-photo'] = el => openPhoto(el.dataset.id);

/* ---------- The + button: photos or a new piece ---------- */
export function openAddMenu() {
  openChild({ kind: 'add-menu' }, () => openSheet(`<div class="sheet">${sheetHead('Add')}
    <div class="sheet-body">
      <div class="stack tight"><button type="button" class="btn big-choice primary-choice" data-action="outfit-photo">${svg(ICON.camera)}<span>Today’s outfit</span></button>
        <p class="tiny muted">One photo of what you’re wearing, then tap the pieces. That’s your wear log. <button type="button" class="linkish" data-action="worn-today">No photo today</button></p></div>
      <div class="stack tight">${pickPhotos({ cls: 'btn big-choice', label: 'Photos of pieces' })}
        <p class="tiny muted">Pick one or several, then say which pieces each shows. Body photos need no piece.</p></div>
      <div class="stack tight">${pickPhotos({ cls: 'btn big-choice', label: 'Photos named by ID', byName: true })}
        <p class="tiny muted">A batch saved from shops or your computer, each named with its ID (TR-05_front.jpg), finds its pieces.</p></div>
      <div class="stack tight"><button type="button" class="btn big-choice" data-action="bring-in" data-testid="add-menu-bring-in">${svg(ICON.upload)}<span>Bring things in</span></button>
        <p class="tiny muted">From ChatGPT or Claude: a .zip, tables, photos named by ID, or a pasted reply. You check where everything goes first.</p></div>
      ${(() => { const n = A.repo.data.assets.filter(fetchable).length; return n ? `<button type="button" class="btn big-choice" data-action="fetch-all-photos" data-testid="add-menu-review">${svg(ICON.camera)}<span>Review ${n} photo${n === 1 ? '' : 's'} from links</span></button>` : ''; })()}
      <button type="button" class="btn big-choice" data-action="add-garment-form">${svg(ICON.plus)}<span>New piece</span></button>
    </div></div>`));
}

/* ---------- Photo links pasted on one piece ---------- */
export function openLinkAdd(garmentId) {
  openChild({ kind: 'link-add' }, drawLinkAdd, protect({ garmentId, text: '', type: 'product', view: '', height: '', size: '' }, { keys: ['text'] }));
}
const leftOut = k => `${k.notLink ? `${k.notLink} line${k.notLink === 1 ? ' isn’t a web link' : 's aren’t web links'}. ` : ''}${k.already ? `${k.already} already on this piece. ` : ''}${k.shared ? `${k.shared} already in the app for another piece: linked here, not added twice.` : ''}`;
function drawLinkAdd() {
  const f = A.form, g = A.repo.data.garments.find(x => x.id === f.garmentId);
  const plan = photoLinkWrites(f.text, { garmentId: g.id, type: f.type, view: f.view, data: A.repo.data, newId: () => 'x' });
  const n = plan.ids.length + plan.skipped.shared;
  openSheet(`<div class="sheet">${sheetHead(`Photo links · ${g.catalogue_id}`)}
    <div class="sheet-body stack" data-testid="link-add">
      <p class="small muted">Paste links to photos of this exact piece, one per line. Links straight to the image work best: in most browsers, long-press or right-click the photo and copy its address. You’ll see each one before it’s saved.</p>
      <label class="field"><span>Links</span><textarea id="plText" rows="5" data-input="pl-field" data-key="text" placeholder="https://shop.example/images/front.jpg" autocapitalize="off" autocomplete="off" spellcheck="false" data-testid="link-text">${esc(f.text)}</textarea></label>
      <label class="field"><span>They show</span><select id="plType" data-change="pl-field" data-key="type">
        ${[['product', 'The piece alone (shop photos)'], ['model', 'The piece on a model'], ['retailer', 'Resale or other-shop photos']].map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      ${f.type === 'model' ? `<div class="row gap8"><label class="field grow"><span>Model height, cm</span><input id="plHeight" inputmode="numeric" value="${esc(f.height)}" data-input="pl-field" data-key="height" placeholder="e.g. 180"></label>
        <label class="field grow"><span>Size worn</span><input id="plSize" value="${esc(f.size)}" data-input="pl-field" data-key="size" maxlength="30" placeholder="e.g. 2"></label></div>` : ''}
      <label class="field"><span>View <span class="optional">(optional)</span></span><select id="plView" data-change="pl-field" data-key="view">
        <option value="">Mixed or not sure</option>${Object.entries(VIEWS).filter(([k]) => k !== 'fit').map(([k, v]) => `<option value="${k}" ${f.view === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <p class="tiny muted" id="plWhy">${esc(leftOut(plan.skipped))}</p>
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="pl-save" data-testid="link-save" ${n ? '' : 'disabled'}>${n ? linkLabel(plan) : 'Paste a link first'}</button></div>
  </div>`);
}
registerSheet('link-add', drawLinkAdd);
/** "Add 2 links and preview", or "Link 1 photo already in the app" when there's nothing new. */
const linkLabel = plan => (plan.ids.length ? `Add ${plan.ids.length} link${plan.ids.length === 1 ? '' : 's'} and preview` : `Link ${plan.skipped.shared} photo${plan.skipped.shared === 1 ? '' : 's'} already in the app`);
changes['pl-field'] = el => { A.form[el.dataset.key] = el.value; drawLinkAdd(); };
// Typing doesn't redraw (the cursor would jump); the button and note catch up as you go.
inputs['pl-field'] = el => {
  const f = A.form; f[el.dataset.key] = el.value;
  const plan = photoLinkWrites(f.text, { garmentId: f.garmentId, type: f.type, data: A.repo.data, newId: () => 'x' }), n = plan.ids.length + plan.skipped.shared;
  const b = document.querySelector('[data-action=pl-save]');
  if (b) { b.disabled = !n; b.textContent = n ? linkLabel(plan) : 'Paste a link first'; }
  const why = document.getElementById('plWhy');
  if (why) why.textContent = leftOut(plan.skipped);
};
actions['pl-save'] = async () => {
  const f = A.form;
  const h = Math.round(Number(f.height) * 10);
  const plan = photoLinkWrites(f.text, { garmentId: f.garmentId, type: f.type, view: f.view, model_height_mm: h >= 1000 && h <= 2500 ? h : null, size_shown: f.size.trim(), data: A.repo.data, newId: uuid });
  if (!plan.writes) return;
  try { await A.repo.apply(plan.writes); } catch { failed('Those links didn’t save. Check your connection and try again.'); return; }
  closeSheet();
  const can = plan.ids.filter(id => fetchable(A.repo.data.assets.find(a => a.id === id)));
  if (can.length) openFetchReview(can);
  else if (plan.ids.length) toast(`Added ${plan.ids.length} link${plan.ids.length === 1 ? '' : 's'}. Open each, save the photo, then add the file.`);
  else toast(`Linked ${plan.skipped.shared} photo${plan.skipped.shared === 1 ? '' : 's'} already in the app`);
};
export { PHOTO };

/**
 * Stores one prepared photo as a new record with its own REF ID, links it, uploads both copies and
 * marks it ready. links: garment IDs it shows; other: asset_links rows (e.g. { variant_id }).
 * Returns the new photo's record, or throws (the record is then marked failed).
 */
export async function storeNewPhoto(prep, { type, source = 'My photo', captured_on = null, garmentIds = [], view = null, other = [], extra = {} }) {
  const id = uuid(), keys = photoKeys(A.repo.uid(), id);
  const facts = {
    ...keys, ingestion_state: 'uploading', original_filename: prep.name, original_sha256: prep.sha, viewing_sha256: prep.view.sha,
    thumb_sha256: prep.thumb.sha, mime: 'image/jpeg', viewing_bytes: prep.view.bytes, thumb_bytes: prep.thumb.bytes,
    width: prep.view.width, height: prep.view.height, captured_on,
  };
  await A.repo.apply({ insert: {
    assets: [{ id, ref_id: nextRefId(A.repo.data.assets), type, source, ...facts, ...extra }],
    garment_assets: garmentIds.map(gid => ({ id: uuid(), garment_id: gid, asset_id: id, view, confirmed: true })),
    asset_links: other.map(o => ({ id: uuid(), asset_id: id, ...o })),
  } });
  try {
    await A.repo.uploadImage(keys.object_key, prep.view.blob);
    await A.repo.uploadImage(keys.thumb_key, prep.thumb.blob);
  } catch (e) {
    const now = A.repo.data.assets.find(a => a.id === id);
    send(A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields: { ingestion_state: 'failed' } }] }));
    throw e;
  }
  rememberPhoto(keys.object_key, prep.view.blob);
  rememberPhoto(keys.thumb_key, prep.thumb.blob);
  const now = A.repo.data.assets.find(a => a.id === id);
  await A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields: { ingestion_state: 'ready' } }] });
  if (OF_ME.includes(type)) await clearPhotoToAdd(garmentIds);
  return A.repo.data.assets.find(a => a.id === id);
}

/** A photo of me in these pieces is in: their "photo of me to add" mark comes off. Never blocks the save. */
export async function clearPhotoToAdd(garmentIds) {
  const update = photoAddedWrites(A.repo.data.garments, garmentIds || []);
  if (update.length) { try { await A.repo.apply({ update }); } catch { /* the mark stays; it can be taken off by hand */ } }
}

/** Stores a prepared photo as the file of a reference that was waiting for one. */
export async function fillPhoto(asset, prep) {
  const keys = photoKeys(A.repo.uid(), asset.id);
  const facts = {
    ...keys, ingestion_state: 'uploading', original_filename: prep.name, original_sha256: prep.sha, viewing_sha256: prep.view.sha,
    thumb_sha256: prep.thumb.sha, mime: 'image/jpeg', viewing_bytes: prep.view.bytes, thumb_bytes: prep.thumb.bytes, width: prep.view.width, height: prep.view.height,
  };
  await A.repo.apply({ update: [{ table: 'assets', id: asset.id, revision: asset.revision, fields: facts }] });
  try {
    await A.repo.uploadImage(keys.object_key, prep.view.blob);
    await A.repo.uploadImage(keys.thumb_key, prep.thumb.blob);
  } catch (e) {
    const now = A.repo.data.assets.find(a => a.id === asset.id);
    send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'failed' } }] }));
    throw e;
  }
  rememberPhoto(keys.object_key, prep.view.blob);
  rememberPhoto(keys.thumb_key, prep.thumb.blob);
  const now = A.repo.data.assets.find(a => a.id === asset.id);
  await A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'ready' } }] });
}

/* ---------- Product photos from their links ---------- */
const FETCH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(shopify\.com|shopifycdn\.com)\//i;
/** A waiting reference whose link the app can fetch by itself. */
const canFetch = link => (A.repo?.fetchPhoto ? /^https:\/\//i.test(link || '') : FETCH_HOSTS.test(link || ''));
export const fetchable = a => !a.deleted && a.ingestion_state !== 'ready' && a.ingestion_state !== 'uploading' && canFetch(a.source_url);
/** A waiting reference with a link the app can't fetch: open it and save it by hand. */
export const byHand = a => !a.deleted && a.ingestion_state === 'placeholder' && /^https?:\/\//i.test(a.source_url || '') && !canFetch(a.source_url);
/** Downloads a link's image into memory (nothing stored yet). Throws with a plain `reason`. */
async function downloadLink(asset) {
  if (!canFetch(asset.source_url)) throw Object.assign(new Error('host'), { reason: 'This shop’s photos can’t be fetched by the app. Open the link, save the photo, then add the file.' });
  let blob;
  if (A.repo.fetchPhoto) blob = await A.repo.fetchPhoto(asset.source_url).catch(() => { throw Object.assign(new Error('fetch'), { reason: 'The shop didn’t send the photo. Open the link to check it.' }); });
  else try {
    const res = await fetch(asset.source_url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch { throw Object.assign(new Error('fetch'), { reason: 'The shop didn’t send the photo. Open the link to check it.' }); }
  if (!/^image\//.test(blob.type)) throw Object.assign(new Error('type'), { reason: 'That link isn’t a photo (it may be a product page).' });
  if (blob.size > 25 * 1024 * 1024) throw Object.assign(new Error('size'), { reason: 'That photo is too large.' });
  return blob;
}
/** Stores a downloaded image as the reference's photo (resized like any other photo). */
/**
 * Saves a waiting link's photo. If that exact file is already stored (the same image added twice),
 * its pieces are linked to the stored photo and this reference is set aside: returns the stored one.
 */
export async function fetchFromLink(asset, blob = null) {
  const b = blob || await downloadLink(asset);
  const ext = (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const prep = await preparePhoto(new File([b], `${asset.ref_id || 'photo'}.${ext}`, { type: b.type }));
  const dup = A.repo.data.assets.find(a => a.id !== asset.id && !a.deleted && a.ingestion_state === 'ready' && a.original_sha256 === prep.sha);
  if (dup) {
    const pieces = liveLinks().filter(l => l.asset_id === asset.id).map(l => l.garment_id);
    const w = linkWrites(dup.id, pieces);
    const now = A.repo.data.assets.find(a => a.id === asset.id);
    await A.repo.apply({ insert: { garment_assets: w.insert }, update: [...w.update, { table: 'assets', id: now.id, revision: now.revision, fields: { deleted: true } }] });
    return dup;
  }
  await fillPhoto(A.repo.data.assets.find(a => a.id === asset.id), prep);
  return null;
}

/* Review before saving: what each photo is, which piece, where from, a preview, keep or not. */
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'the link'; } };
function piecesOf(asset) {
  return A.repo.data.garment_assets.filter(l => l.asset_id === asset.id && !l.deleted)
    .map(l => ({ g: A.repo.data.garments.find(g => g.id === l.garment_id), view: l.view })).filter(x => x.g && !x.g.deleted);
}
/*
 * Previews of waiting links, kept in memory for this visit only (never stored or cached on disk):
 * the piece page's strip and the review grid share them, so nothing downloads twice.
 */
const previews = new Map(); // asset id → { state: 'loading'|'ok'|'fail', blob, url, reason }
const listeners = new Set();
let running = 0;
const queue = [];
function pump() {
  while (running < 3 && queue.length) {
    const id = queue.shift(), a = A.repo.data.assets.find(x => x.id === id);
    if (!a) continue;
    running += 1;
    downloadLink(a).then(blob => previews.set(id, { state: 'ok', blob, url: URL.createObjectURL(blob) }))
      .catch(e => previews.set(id, { state: 'fail', reason: e.reason || 'Couldn’t load it.' }))
      .finally(() => { running -= 1; listeners.forEach(fn => fn(id)); pump(); });
  }
}
/** Starts loading previews for these waiting photos (a few at a time, so a shop isn't flooded). */
export function loadPreviews(ids) {
  for (const id of ids) if (!previews.has(id)) { previews.set(id, { state: 'loading' }); queue.push(id); }
  pump();
}
export const previewOf = id => previews.get(id) || { state: 'loading' };
/** Called when one preview finishes, so a screen can show it without redrawing everything. */
export const onPreview = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const forget = id => { const p = previews.get(id); if (p?.url) URL.revokeObjectURL(p.url); previews.delete(id); };

/* ---------- Review: a grid, like picking photos on a phone ---------- */
/**
 * Opens the review for these waiting photos (all the app can fetch, when ids is empty). Tap to
 * pick; the bar saves what's picked as shop or model photos, or takes them away. Anything not
 * touched stays waiting. big: open straight onto one photo.
 */
export function openFetchReview(ids = [], { big = null } = {}) {
  const want = new Set(ids);
  const list = A.repo.data.assets.filter(a => fetchable(a) && (!want.size || want.has(a.id))).map(a => a.id);
  if (!list.length) { toast('No photos waiting to review'); return; }
  openChild({ kind: 'fetch-review' }, drawFetchReview, { ids: list, picked: new Set(), done: {}, big: big && list.includes(big) ? big : null, ask: null, height: '', size: '', busy: '' });
  loadPreviews(list);
}
const live = () => A.sheet?.kind === 'fetch-review';
// As previews arrive, redraw (once per frame); the popup keeps its scroll, and picks live in the form.
let redrawSoon = 0;
onPreview(id => {
  if (!live() || !A.form?.ids?.includes(id) || redrawSoon) return;
  redrawSoon = requestAnimationFrame(() => { redrawSoon = 0; if (live()) drawFetchReview(); });
});
export function tilePic(a) {
  const p = previewOf(a.id);
  return p.state === 'ok' ? `<img src="${p.url}" alt="${esc(a.ref_id || 'Photo')} preview">`
    : p.state === 'fail' ? `<span class="tiny muted">No preview</span>` : '<span class="tiny muted">Loading…</span>';
}
/** Waiting photos grouped by piece, in ID order: [{ g, ids }]. */
function byPiece(ids) {
  const out = new Map();
  for (const id of ids) {
    const a = A.repo.data.assets.find(x => x.id === id);
    const g = a && piecesOf(a)[0]?.g;
    const k = g?.id || '';
    if (!out.has(k)) out.set(k, { g, ids: [] });
    out.get(k).ids.push(id);
  }
  return [...out.values()].sort((x, y) => compareIds(x.g?.catalogue_id || 'ZZ-99', y.g?.catalogue_id || 'ZZ-99'));
}
function drawFetchReview() {
  const f = A.form;
  const rows = f.ids.map(id => A.repo.data.assets.find(a => a.id === id)).filter(Boolean);
  const open = rows.filter(a => !f.done[a.id]);
  const saved = rows.filter(a => f.done[a.id] === 'saved').length;
  const pickable = open.filter(a => previewOf(a.id).state === 'ok').map(a => a.id);
  for (const id of [...f.picked]) if (f.done[id]) f.picked.delete(id);
  const n = f.picked.size;
  const title = `Photos to review · ${open.length}${saved ? ` (${saved} saved)` : ''}`;
  if (f.big) return drawBig(title);
  const groups = byPiece(open.map(a => a.id));
  openSheet(`<div class="sheet">${sheetHead(title)}
    <div class="sheet-body stack" data-testid="fetch-review">
      ${open.length ? `<p class="small muted">Tap the ones that show this exact piece. Anything you don’t touch stays waiting. Hold a photo, or tap <span class="inline-icon">${svg(ZOOM)}</span>, to see it big.</p>` : '<p class="small">All done here.</p>'}
      ${groups.map(({ g, ids }) => `<div class="stack tight">
        ${groups.length > 1 || !g ? `<div class="row between"><b class="small">${g ? `${esc(g.catalogue_id)} ${esc(g.name)}` : 'No piece'}</b><span class="tiny muted">${ids.length}</span></div>` : `<span class="small muted">${esc(g.catalogue_id)} ${esc(g.name)}</span>`}
        <div class="fr-grid">${ids.map(id => { const a = A.repo.data.assets.find(x => x.id === id), on = f.picked.has(id), p = previewOf(id);
          return `<div class="fr-tile ${on ? 'on' : ''}" data-tile="${id}" data-testid="fr-tile">
            <button type="button" class="fr-tile-pic" data-action="fr-pick" data-id="${id}" aria-pressed="${on}" aria-label="${on ? 'Picked' : 'Pick'} ${esc(a.ref_id || 'photo')}" ${p.state === 'ok' ? '' : 'data-nopick="1"'}>${tilePic(a)}</button>
            ${on ? `<span class="fr-check" aria-hidden="true">${svg('<path d="M5 12l5 5 9-10"/>')}</span>` : ''}
            <button type="button" class="fr-zoom" data-action="fr-big" data-id="${id}" aria-label="See ${esc(a.ref_id || 'photo')} big">${svg(ZOOM)}</button>
            ${a.type === 'model' ? '<span class="fr-kind">Model</span>' : ''}
          </div>`; }).join('')}</div></div>`).join('')}
    </div>
    ${footBar(n, pickable)}
  </div>`);
  attachHold();
}
const ZOOM = '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>';
function footBar(n, pickable) {
  const f = A.form;
  if (f.busy) return `<div class="sheet-foot"><p class="small" role="status">${esc(f.busy)}</p></div>`;
  if (f.ask === 'model') {
    return `<div class="sheet-foot stack tight" data-testid="fr-model-ask"><p class="small">${n} on a model. Who’s wearing it? <span class="tiny muted">(optional)</span></p>
      <div class="row gap8"><input id="frHeight" inputmode="numeric" placeholder="Height, cm" value="${esc(f.height)}" data-input="fr-field" data-key="height" aria-label="Model height in cm">
        <input id="frSize" maxlength="30" placeholder="Size worn" value="${esc(f.size)}" data-input="fr-field" data-key="size" aria-label="Size the model wears"></div>
      <div class="row gap8"><button type="button" class="btn grow" data-action="fr-ask-cancel">Back</button><button type="button" class="btn primary grow" data-action="fr-save-as" data-kind="model" data-testid="fr-save-model">Save ${n} on a model</button></div></div>`;
  }
  if (!n) return `<div class="sheet-foot"><div class="row gap8"><span class="small grow muted">Tap photos to pick them</span>${pickable.length ? `<button type="button" class="btn small" data-action="fr-pick-all">Pick all ${pickable.length}</button>` : ''}</div></div>`;
  return `<div class="sheet-foot stack tight" data-testid="fr-bar"><div class="row between"><b class="small">${n} picked</b><button type="button" class="linkish small" data-action="fr-clear">Clear</button></div>
    <div class="row gap6 fr-actions"><button type="button" class="btn primary grow" data-action="fr-save-as" data-kind="product" data-testid="fr-save-shop">Shop photos</button>
      <button type="button" class="btn grow" data-action="fr-ask-model" data-testid="fr-ask-model">On a model</button>
      <button type="button" class="btn grow" data-action="fr-not" data-testid="fr-not">Not these</button></div></div>`;
}
function drawBig(title) {
  const f = A.form, open = f.ids.filter(id => !f.done[id]), i = open.indexOf(f.big);
  const a = A.repo.data.assets.find(x => x.id === f.big), p = previewOf(f.big), on = f.picked.has(f.big), first = piecesOf(a)[0];
  openSheet(`<div class="sheet">${sheetHead(title)}
    <div class="sheet-body stack" data-testid="fr-big">
      <div class="fr-big-pic" data-swipe="1">${p.state === 'ok' ? `<img src="${p.url}" alt="${esc(a.ref_id || 'Photo')} large">` : `<span class="small muted">${esc(p.reason || 'Loading…')}</span>`}</div>
      <div class="row between gap8"><button type="button" class="btn small" data-action="fr-step" data-d="-1" ${i > 0 ? '' : 'disabled'} aria-label="Previous photo">${svg('<path d="M15 5l-7 7 7 7"/>')}</button>
        <span class="small">${i + 1} of ${open.length}</span>
        <button type="button" class="btn small" data-action="fr-step" data-d="1" ${i < open.length - 1 ? '' : 'disabled'} aria-label="Next photo">${svg('<path d="M9 5l7 7-7 7"/>')}</button></div>
      <p class="small">${first ? `<b>${esc(first.g.catalogue_id)}</b> ${esc(first.g.name)}` : 'No piece'} · <span class="muted">${esc(a.ref_id || '')} · ${esc(PHOTO_TYPES[a.type] || a.type)} · from ${esc(hostOf(a.source_url))}</span></p>
      <div class="row wrap gap8">${p.state === 'ok' ? `<button type="button" class="btn ${on ? '' : 'primary'}" data-action="fr-pick" data-id="${a.id}" data-testid="fr-big-pick">${on ? 'Unpick' : 'Pick'}</button>` : ''}
        <a class="btn" href="${esc(a.source_url)}" target="_blank" rel="noopener noreferrer">Open link</a>
        <button type="button" class="btn" data-action="fr-grid">Back to all</button></div>
    </div>
    ${footBar(f.picked.size, [])}
  </div>`);
  attachSwipe();
}
/* Hold a tile to see it big; swipe the big photo to move through them. */
let holdTimer = null, held = false;
function attachHold() {
  document.querySelectorAll('#dlg .fr-tile-pic').forEach(el => {
    el.addEventListener('pointerdown', () => { held = false; clearTimeout(holdTimer); holdTimer = setTimeout(() => { held = true; const id = el.closest('[data-tile]').dataset.tile; A.form.big = id; drawFetchReview(); }, 450); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => clearTimeout(holdTimer));
    el.addEventListener('contextmenu', e => e.preventDefault());
  });
}
function attachSwipe() {
  const el = document.querySelector('#dlg [data-swipe]');
  if (!el) return;
  let x0 = null;
  el.addEventListener('pointerdown', e => { x0 = e.clientX; });
  el.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); });
}
function step(d) {
  const f = A.form, open = f.ids.filter(id => !f.done[id]), i = open.indexOf(f.big);
  const next = open[i + d];
  if (next) { f.big = next; drawFetchReview(); }
}
registerSheet('fetch-review', drawFetchReview);
actions['fr-pick'] = el => {
  if (held) { held = false; return; } // the hold opened it big; don't also pick
  const f = A.form, id = el.dataset.id;
  if (el.dataset.nopick) { f.big = id; drawFetchReview(); return; }
  if (f.picked.has(id)) f.picked.delete(id); else f.picked.add(id);
  drawFetchReview();
};
actions['fr-big'] = el => { A.form.big = el.dataset.id; drawFetchReview(); };
actions['fr-grid'] = () => { A.form.big = null; drawFetchReview(); };
actions['fr-step'] = el => step(Number(el.dataset.d));
actions['fr-pick-all'] = () => { const f = A.form; f.ids.filter(id => !f.done[id] && previewOf(id).state === 'ok').forEach(id => f.picked.add(id)); drawFetchReview(); };
actions['fr-clear'] = () => { A.form.picked.clear(); drawFetchReview(); };
actions['fr-ask-model'] = () => {
  const f = A.form, a = A.repo.data.assets.find(x => f.picked.has(x.id) && (x.model_height_mm || x.size_shown));
  if (a && !f.height && !f.size) { f.height = a.model_height_mm ? String(a.model_height_mm / 10) : ''; f.size = a.size_shown || ''; }
  f.ask = 'model'; drawFetchReview();
};
actions['fr-ask-cancel'] = () => { A.form.ask = null; drawFetchReview(); };
inputs['fr-field'] = el => { A.form[el.dataset.key] = el.value; };
/** Saves every picked photo as shop or model photos, one after another, saying how far it's got. */
actions['fr-save-as'] = async el => {
  const f = A.form, kind = el.dataset.kind, ids = [...f.picked];
  const h = Math.round(Number(f.height) * 10), model = kind === 'model' ? { model_height_mm: h >= 1000 && h <= 2500 ? h : null, size_shown: f.size.trim().slice(0, 30) || null } : {};
  f.ask = null; f.picked = new Set();
  let ok = 0;
  const dups = [];
  for (const [i, id] of ids.entries()) {
    f.busy = `Saving ${i + 1} of ${ids.length}…`; if (live() && A.form === f) drawFetchReview();
    try {
      const a = A.repo.data.assets.find(x => x.id === id);
      const dup = await fetchFromLink(a, previewOf(id).blob);
      if (dup) { f.done[id] = 'saved'; forget(id); ok += 1; dups.push(dup.ref_id); continue; }
      const now = A.repo.data.assets.find(x => x.id === id);
      const fields = { ...(now.type !== kind && !(kind === 'product' && now.type === 'retailer') ? { type: kind } : {}), ...Object.fromEntries(Object.entries(model).filter(([, v]) => v != null)) };
      if (Object.keys(fields).length) await A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields }] });
      f.done[id] = 'saved'; forget(id); ok += 1;
    } catch { /* stays waiting; said below */ }
  }
  f.busy = '';
  if (live() && A.form === f) drawFetchReview();
  render();
  if (ok < ids.length) failed(`${ok} saved. ${ids.length - ok} didn’t save; they’re still waiting.`);
  else toast(`Saved ${ok} as ${kind === 'model' ? 'on a model' : 'shop photos'}${dups.length ? `. ${dups.length === 1 ? 'One was' : `${dups.length} were`} already stored (${dups.join(', ')}), so linked instead of saved twice` : ''}`);
};
actions['fr-not'] = () => {
  const f = A.form, ids = [...f.picked];
  const rows = ids.map(id => A.repo.data.assets.find(a => a.id === id)).filter(Boolean);
  send(A.repo.apply({ update: rows.map(a => ({ table: 'assets', id: a.id, revision: a.revision, fields: { deleted: true } })) }));
  for (const id of ids) f.done[id] = 'removed';
  f.picked = new Set(); drawFetchReview();
  toast(`Took away ${ids.length} link${ids.length === 1 ? '' : 's'}`, () => {
    const back = ids.map(id => A.repo.data.assets.find(a => a.id === id)).filter(Boolean);
    send(A.repo.apply({ update: back.map(a => ({ table: 'assets', id: a.id, revision: a.revision, fields: { deleted: false } })) }));
    for (const id of ids) delete f.done[id];
    if (live() && A.form === f) drawFetchReview();
  });
};
actions['fetch-photo'] = el => openFetchReview([el.dataset.id]);
actions['fetch-all-photos'] = el => openFetchReview(el.dataset.ids ? el.dataset.ids.split(',') : []);
