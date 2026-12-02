/**
 * Adding photos and managing them. One photo is stored once and can show several pieces. Each
 * gets a permanent reference ID (REF-0012) that studies and briefs can cite.
 */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, finishSheet, closeSheet, toast, send, failed, registerSheet } from './dom.js';
import { preparePhoto, photoImg, showPhotos, rememberPhoto } from './images.js';
import { PHOTO, PHOTO_TYPES, VIEWS, nextRefId, sameFile, storageUsed, storageLevel, photoKeys, fmtBytes } from '../core/photos.js';
import { compareIds, uuid } from '../core/ids.js';
import { lastPhotoType, rememberPhotoType } from './prefs.js';

const garments = () => A.repo.data.garments.filter(g => !g.deleted).sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id));
const gById = id => A.repo.data.garments.find(g => g.id === id);
const liveLinks = () => A.repo.data.garment_assets.filter(l => !l.deleted);
const NEEDS_PIECE = t => t !== 'body' && t !== 'inspiration';

/**
 * A button that opens the photo picker. The picker itself is one file input outside the page's
 * redrawn area (index.html), so new data arriving while the picker is open can't lose the choice.
 * It never lists image/heic: that makes Safari turn JPEGs into HEIC.
 */
export const pickPhotos = ({ garmentId = '', assetId = '', multiple = true, label = 'Add photos', cls = 'btn', view = '', icon = ICON.photo } = {}) =>
  `<button type="button" class="${cls}" data-action="pick-photos" data-garment="${esc(garmentId)}" data-asset="${esc(assetId)}" data-view="${esc(view)}" data-multiple="${multiple ? 1 : 0}">${svg(icon)}<span>${esc(label)}</span></button>`;
actions['pick-photos'] = el => {
  const input = document.getElementById('photoInput');
  A.pick = { garmentId: el.dataset.garment || null, assetId: el.dataset.asset || null, view: el.dataset.view || null };
  input.multiple = el.dataset.multiple === '1';
  input.value = '';
  input.click();
};

/* ---------- Choosing and describing new photos ---------- */
changes['photos-picked'] = async el => {
  const files = [...(el.files || [])];
  el.value = '';
  if (!files.length || !A.pick) return;
  const { garmentId, assetId, view: wantView } = A.pick;
  A.pick = null;
  if (storageLevel(storageUsed(A.repo.data.assets)) === 'full') { failed('Photo storage is nearly full (900 MB). Archive older photos in Settings before adding more.'); return; }
  if (A.sheet?.kind === 'add-menu' || A.sheet?.kind === 'photo') closeSheet();
  const target = assetId ? A.repo.data.assets.find(a => a.id === assetId) : null;
  // Open on top first, so the popup underneath (a study, say) keeps its own state for Back.
  openChild({ kind: 'add-photos' }, drawAdd, { busy: true, items: [], garmentId, assetId, problems: [] });
  for (const file of files) {
    try {
      const prep = await preparePhoto(file);
      const dup = target ? null : sameFile(A.repo.data.assets, prep.sha);
      const remembered = lastPhotoType() || 'fit';
      const type = target?.type || (wantView === 'fit' ? 'fit' : wantView && remembered === 'fit' ? 'flat_lay' : remembered);
      A.form.items.push({
        prep, dup, type, view: wantView && !A.form.items.length ? wantView : A.form.items.length ? 'detail' : (type === 'fit' ? 'fit' : 'front'), captured_on: prep.capturedOn || '',
        shows: target ? liveLinks().filter(l => l.asset_id === target.id).map(l => l.garment_id) : garmentId ? [garmentId] : [],
      });
    } catch (e) { A.form.problems.push(`${file.name}: ${e.reason || 'couldn’t be read.'}`); }
  }
  A.form.busy = false;
  if (A.sheet?.kind === 'add-photos') drawAdd();
};

function addProblems() {
  const f = A.form;
  if (f.busy) return ['Getting the photos ready…'];
  if (!f.items.length) return ['No photos to add.'];
  const out = [];
  if (f.items.some(i => !i.dup && NEEDS_PIECE(i.type) && !i.shows.length)) out.push('Say which piece each photo shows.');
  return out;
}
function addLabel() {
  const f = A.form, n = f.items.length;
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
          ${it.dup ? `<span class="tiny nudge">Already stored as ${esc(it.dup.ref_id)}. Saving links that photo instead of storing it twice.</span>` : ''}</div></div>
      ${it.dup || target ? '' : `<div class="grid2">
        <label class="f"><span>Kind of photo</span><select id="np-type-${i}" data-change="np-type" data-i="${i}">${Object.entries(PHOTO_TYPES).map(([k, v]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label class="f"><span>View</span><select id="np-view-${i}" data-change="np-view" data-i="${i}"><option value="">None</option>${Object.entries(VIEWS).map(([k, v]) => `<option value="${k}" ${k === it.view ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      </div>
      <label class="f"><span>Taken on</span><input id="np-date-${i}" type="date" value="${esc(it.captured_on)}" data-input="np-date" data-i="${i}"></label>`}
      ${target ? '' : `<div class="stack tight"><span class="flabel">Shows ${NEEDS_PIECE(it.type) && !it.dup ? '' : '<span class="optional">(optional)</span>'}</span>
        <div class="chips">${shows.map(g => `<span class="chip on">${esc(g.catalogue_id)} ${esc(g.name)}<button type="button" class="x" data-action="np-unshow" data-i="${i}" data-id="${g.id}" aria-label="Remove ${esc(g.catalogue_id)}">×</button></span>`).join('') || '<span class="tiny muted">No piece yet</span>'}</div>
        <select id="np-add-${i}" data-change="np-show" data-i="${i}" aria-label="Add a piece this photo shows"><option value="">Add a piece it shows…</option>${options.filter(g => !it.shows.includes(g.id)).map(g => `<option value="${g.id}">${esc(g.catalogue_id)} ${esc(g.name)}</option>`).join('')}</select></div>`}
    </div>`;
  };
  openSheet(`<div class="sheet">${sheetHead(target ? `File for ${target.ref_id}` : 'New photos')}
    <div class="sheet-body">
      ${f.busy ? '<p class="small" role="status">Getting the photos ready on this device…</p>' : ''}
      ${f.problems.length ? `<div class="notice">${f.problems.map(esc).join('<br>')}</div>` : ''}
      ${f.items.map(row).join('')}
      <p class="tiny muted">Each photo is resized on this device to about ${esc(fmtBytes(250 * 1024))}, whole, with its location removed. Your original stays where it is.</p>
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(p.join(' '))}</p><button type="button" class="btn primary" data-action="np-save" ${p.length ? 'disabled' : ''}>${esc(addLabel())}</button></div>
  </div>`);
}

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
  for (const it of items) {
    try {
      if (it.dup) {
        const w = linkWrites(it.dup.id, it.shows, it.view || null);
        if (w.insert.length || w.update.length) await A.repo.apply({ insert: { garment_assets: w.insert }, update: w.update });
        done += 1;
        continue;
      }
      const existing = assetId && A.repo.data.assets.find(a => a.id === assetId);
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
        await A.repo.apply({ insert: { assets: [{ id, ref_id: nextRefId(A.repo.data.assets), type: it.type, source: 'My photo', ...facts }], garment_assets: w.insert } });
      }
      toast(`Uploading ${done + broke + 1} of ${items.length}…`);
      await A.repo.uploadImage(keys.object_key, it.prep.view.blob);
      await A.repo.uploadImage(keys.thumb_key, it.prep.thumb.blob);
      rememberPhoto(keys.object_key, it.prep.view.blob);
      rememberPhoto(keys.thumb_key, it.prep.thumb.blob);
      const now = A.repo.data.assets.find(a => a.id === id);
      await A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields: { ingestion_state: 'ready' } }] });
      done += 1;
    } catch {
      broke += 1;
      const now = A.repo.data.assets.find(a => a.object_key && a.original_sha256 === it.prep.sha && a.ingestion_state === 'uploading');
      if (now) send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { ingestion_state: 'failed' } }] }));
    }
  }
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
      ${a.ingestion_state === 'ready' ? `<div class="photo-full">${photoImg(a.object_key, `${a.ref_id}: ${TYPE_LABEL[a.type] || a.type}`)}</div>` : `<div class="notice">${a.ingestion_state === 'failed' ? 'This upload didn’t finish.' : 'No file yet.'}</div>${pickPhotos({ assetId: a.id, multiple: false, label: 'Add the file' })}`}
      <dl class="facts">
        <div><dt>Reference</dt><dd>${esc(a.ref_id || '–')}</dd></div>
        <div><dt>Kind</dt><dd><select id="phType" data-change="ph-type" aria-label="Kind of photo">${Object.entries(PHOTO_TYPES).map(([k, v]) => `<option value="${k}" ${k === a.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></dd></div>
        ${a.captured_on ? `<div><dt>Taken</dt><dd>${esc(a.captured_on)}</dd></div>` : ''}
        ${a.viewing_bytes ? `<div><dt>Stored</dt><dd>${esc(fmtBytes((a.viewing_bytes || 0) + (a.thumb_bytes || 0)))} · ${a.width}×${a.height}</dd></div>` : ''}
        ${a.source_url ? `<div><dt>From</dt><dd class="wrap-any">${esc(a.source_url)}</dd></div>` : ''}
      </dl>
      <div class="stack tight"><span class="flabel">Shows</span>
        <div class="chips">${shows.map(({ l, g }) => `<span class="chip on"><a href="#g-${esc(g.catalogue_id)}">${esc(g.catalogue_id)}</a> ${esc(g.name)}${l.view ? ` · ${esc(VIEWS[l.view] || l.view)}` : ''}<button type="button" class="x" data-action="ph-unlink" data-id="${l.id}" aria-label="Remove ${esc(g.catalogue_id)} from this photo">×</button></span>`).join('') || '<span class="tiny muted">No piece</span>'}</div>
        <select id="phAdd" data-change="ph-link" aria-label="Add a piece this photo shows"><option value="">Add a piece it shows…</option>${garments().filter(g => !shows.some(s => s.g.id === g.id)).map(g => `<option value="${g.id}">${esc(g.catalogue_id)} ${esc(g.name)}</option>`).join('')}</select>
        <span class="tiny muted">One photo, stored once, can show several pieces.</span></div>
      <button type="button" class="btn danger" data-action="ph-delete">Delete ${esc(a.ref_id || 'this photo')}</button>
    </div></div>`);
  showPhotos(document.getElementById('dlg'));
}
registerSheet('photo', drawPhoto);
const current = () => A.repo.data.assets.find(x => x.id === A.sheet.id);
const redrawPhoto = p => p.then(() => { if (A.sheet?.kind === 'photo') drawPhoto(); });
changes['ph-type'] = el => { const a = current(); send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { type: el.value } }] }))); };
changes['ph-link'] = el => {
  if (!el.value) return;
  const w = linkWrites(A.sheet.id, [el.value]);
  send(redrawPhoto(A.repo.apply({ insert: { garment_assets: w.insert }, update: w.update })));
  drawPhoto();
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
  send(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { deleted: true } }] }));
  finishSheet();
  toast(`Deleted ${a.ref_id || 'the photo'}`, () => {
    const now = A.repo.data.assets.find(x => x.id === a.id);
    send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { deleted: false } }] }));
  });
};
actions['open-photo'] = el => openPhoto(el.dataset.id);

/* ---------- The + button: photos or a new piece ---------- */
export function openAddMenu() {
  openChild({ kind: 'add-menu' }, () => openSheet(`<div class="sheet">${sheetHead('Add')}
    <div class="sheet-body">
      <button type="button" class="btn big-choice primary-choice" data-action="outfit-photo">${svg(ICON.camera)}<span>Today’s outfit</span></button>
      <p class="tiny muted">One photo of what you’re wearing, then tap the pieces. That’s your wear log. <button type="button" class="linkish" data-action="worn-today">No photo today</button></p>
      ${pickPhotos({ cls: 'btn big-choice', label: 'Photos of pieces' })}
      <p class="tiny muted">Pick one or several; then say which pieces each shows. Body photos need no piece.</p>
      <button type="button" class="btn big-choice" data-action="add-garment-form">${svg(ICON.plus)}<span>New piece</span></button>
    </div></div>`));
}
export { PHOTO };

/**
 * Stores one prepared photo as a new record with its own REF ID, links it, uploads both copies and
 * marks it ready. links: garment IDs it shows; other: asset_links rows (e.g. { variant_id }).
 * Returns the new photo's record, or throws (the record is then marked failed).
 */
export async function storeNewPhoto(prep, { type, source = 'My photo', captured_on = null, garmentIds = [], view = null, other = [] }) {
  const id = uuid(), keys = photoKeys(A.repo.uid(), id);
  const facts = {
    ...keys, ingestion_state: 'uploading', original_filename: prep.name, original_sha256: prep.sha, viewing_sha256: prep.view.sha,
    thumb_sha256: prep.thumb.sha, mime: 'image/jpeg', viewing_bytes: prep.view.bytes, thumb_bytes: prep.thumb.bytes,
    width: prep.view.width, height: prep.view.height, captured_on,
  };
  await A.repo.apply({ insert: {
    assets: [{ id, ref_id: nextRefId(A.repo.data.assets), type, source, ...facts }],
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
  return A.repo.data.assets.find(a => a.id === id);
}
