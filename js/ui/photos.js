/**
 * Adding photos and managing them. One photo is stored once and can show several pieces. Each
 * gets a permanent reference ID (REF-0012) that studies and briefs can cite.
 */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, finishSheet, closeSheet, toast, send, failed, registerSheet } from './dom.js';
import { preparePhoto, photoImg, showPhotos, rememberPhoto } from './images.js';
import { PHOTO, PHOTO_TYPES, VIEWS, nextRefId, sameFile, storageUsed, storageLevel, photoKeys, fmtBytes, photoLinkWrites } from '../core/photos.js';
import { compareIds, uuid } from '../core/ids.js';
import { lastPhotoType, rememberPhotoType } from './prefs.js';
import { parsePhotoName } from '../core/photo-names.js';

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
export const pickPhotos = ({ garmentId = '', assetId = '', multiple = true, label = 'Add photos', cls = 'btn', view = '', icon = ICON.photo, byName = false } = {}) =>
  `<button type="button" class="${cls}" data-action="pick-photos" data-garment="${esc(garmentId)}" data-asset="${esc(assetId)}" data-view="${esc(view)}" data-byname="${byName ? 1 : 0}" data-multiple="${multiple ? 1 : 0}">${svg(icon)}<span>${esc(label)}</span></button>`;
actions['pick-photos'] = el => {
  const input = document.getElementById('photoInput');
  A.pick = { garmentId: el.dataset.garment || null, assetId: el.dataset.asset || null, view: el.dataset.view || null, byName: el.dataset.byname === '1' };
  input.multiple = el.dataset.multiple === '1';
  input.value = '';
  input.click();
};

/* ---------- Choosing and describing new photos ---------- */
changes['photos-picked'] = async el => {
  const files = [...(el.files || [])];
  el.value = '';
  if (!files.length || !A.pick) return;
  const { garmentId, assetId, view: wantView, byName } = A.pick;
  A.pick = null;
  if (storageLevel(storageUsed(A.repo.data.assets)) === 'full') { failed('Photo storage is nearly full (900 MB). Archive older photos in Settings before adding more.'); return; }
  if (A.sheet?.kind === 'add-menu' || A.sheet?.kind === 'photo') closeSheet();
  const target = assetId ? A.repo.data.assets.find(a => a.id === assetId) : null;
  // Open on top first, so the popup underneath (a study, say) keeps its own state for Back.
  openChild({ kind: 'add-photos' }, drawAdd, { busy: true, items: [], garmentId, assetId, problems: [], byName, kind: 'mine' });
  for (const file of files) {
    try {
      const prep = await preparePhoto(file);
      const dup = target ? null : sameFile(A.repo.data.assets, prep.sha);
      const remembered = lastPhotoType() || 'fit';
      const type = target?.type || (wantView === 'fit' ? 'fit' : wantView && remembered === 'fit' ? 'flat_lay' : remembered);
      if (byName) { A.form.items.push(fromName(file.name, prep, dup)); continue; }
      A.form.items.push({
        prep, dup, type, view: wantView && !A.form.items.length ? wantView : A.form.items.length ? 'detail' : (type === 'fit' ? 'fit' : 'front'), captured_on: prep.capturedOn || '',
        shows: target ? liveLinks().filter(l => l.asset_id === target.id).map(l => l.garment_id) : garmentId ? [garmentId] : [],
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
      ${target || it.fill ? '' : `<div class="stack tight"><span class="flabel">Shows ${NEEDS_PIECE(it.type) && !it.dup ? '' : '<span class="optional">(optional)</span>'}</span>
        <div class="chips">${shows.map(g => `<span class="chip on">${esc(g.catalogue_id)} ${esc(g.name)}<button type="button" class="x" data-action="np-unshow" data-i="${i}" data-id="${g.id}" aria-label="Remove ${esc(g.catalogue_id)}">×</button></span>`).join('') || '<span class="tiny muted">No piece yet</span>'}</div>
        <select id="np-add-${i}" data-change="np-show" data-i="${i}" aria-label="Add a piece this photo shows"><option value="">Add a piece it shows…</option>${options.filter(g => !it.shows.includes(g.id)).map(g => `<option value="${g.id}">${esc(g.catalogue_id)} ${esc(g.name)}</option>`).join('')}</select></div>`}
    </div>`;
  };
  openSheet(`<div class="sheet">${sheetHead(target ? `File for ${target.ref_id}` : 'New photos')}
    <div class="sheet-body">
      ${f.busy ? '<p class="small" role="status">Getting the photos ready on this device…</p>' : ''}
      ${f.byName ? `<div class="stack tight"><span class="flabel">These are</span><div class="seg" role="group"><button type="button" data-action="np-kind" data-v="mine" aria-pressed="${f.kind === 'mine'}">My photos</button><button type="button" data-action="np-kind" data-v="product" aria-pressed="${f.kind === 'product'}">Product photos</button></div>
        <span class="tiny muted">Each file is matched to its piece by the ID in its name, like TR-05_front.jpg or REF-0011.jpg. A word in the name (product, on me, flat, front, back, label) sets the kind or view.</span></div>` : ''}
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
        await A.repo.apply({ insert: { assets: [{ id, ref_id: nextRefId(A.repo.data.assets), type: it.type, source: PRODUCT(it.type) ? 'Product photo' : 'My photo', ...facts }], garment_assets: w.insert } });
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
        ${a.captured_on ? `<div><dt>Taken on</dt><dd>${esc(a.captured_on)}</dd></div>` : ''}
        ${a.type === 'model' ? `<div><dt>Model height</dt><dd><input id="phModelH" class="mini-input" inputmode="numeric" value="${a.model_height_mm ? a.model_height_mm / 10 : ''}" placeholder="cm" data-change="ph-model-h" aria-label="Model height in cm"></dd></div>
          <div><dt>Size shown</dt><dd><input id="phSize" class="mini-input" maxlength="30" value="${esc(a.size_shown || '')}" placeholder="IT48" data-change="ph-size" aria-label="Size the model wears"></dd></div>
          <div><dt>Same item?</dt><dd><select id="phMatch" data-change="ph-match" aria-label="Is it the exact item"><option value="">Not sure</option>${Object.entries(MATCH).map(([k, v]) => `<option value="${k}" ${a.match === k ? 'selected' : ''}>${v}</option>`).join('')}</select></dd></div>` : ''}
        ${a.type === 'body' ? `<div><dt>Editing canvas</dt><dd><label class="check"><input type="checkbox" id="phCanvas" data-change="ph-canvas" ${a.canvas ? 'checked' : ''}><span>Use as the body for renders</span></label></dd></div>` : ''}
        ${a.viewing_bytes ? `<div><dt>Stored</dt><dd>${esc(fmtBytes((a.viewing_bytes || 0) + (a.thumb_bytes || 0)))} · ${a.width}×${a.height}</dd></div>` : ''}
        ${a.source_url ? `<div><dt>From</dt><dd class="wrap-any">${/^https?:\/\//i.test(a.source_url) ? `<a href="${esc(a.source_url)}" target="_blank" rel="noopener noreferrer" data-testid="photo-source">Open on ${esc(hostOf(a.source_url))}</a>` : esc(a.source_url)}</dd></div>` : ''}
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
const MATCH = { exact: 'Exact item', other_size: 'Same item, other size', other_colour: 'Same item, other colour', other_season: 'Same item, other season' };
const setPhoto = fields => { const a = current(); send(redrawPhoto(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields }] }))); };
changes['ph-model-h'] = el => { const cm = Number(el.value); setPhoto({ model_height_mm: el.value && cm >= 100 && cm <= 250 ? Math.round(cm * 10) : null }); };
changes['ph-size'] = el => setPhoto({ size_shown: el.value.trim().slice(0, 30) || null });
changes['ph-match'] = el => setPhoto({ match: el.value || null });
/** One body photo is the editing canvas (BODY-01); choosing another moves it. */
changes['ph-canvas'] = el => {
  const a = current();
  const others = A.repo.data.assets.filter(x => x.canvas && x.id !== a.id && !x.deleted).map(x => ({ table: 'assets', id: x.id, revision: x.revision, fields: { canvas: false } }));
  send(redrawPhoto(A.repo.apply({ update: [...others, { table: 'assets', id: a.id, revision: a.revision, fields: { canvas: el.checked } }] })));
};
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
      <div class="stack tight"><button type="button" class="btn big-choice primary-choice" data-action="outfit-photo">${svg(ICON.camera)}<span>Today’s outfit</span></button>
        <p class="tiny muted">One photo of what you’re wearing, then tap the pieces. That’s your wear log. <button type="button" class="linkish" data-action="worn-today">No photo today</button></p></div>
      <div class="stack tight">${pickPhotos({ cls: 'btn big-choice', label: 'Photos of pieces' })}
        <p class="tiny muted">Pick one or several, then say which pieces each shows. Body photos need no piece.</p></div>
      <div class="stack tight">${pickPhotos({ cls: 'btn big-choice', label: 'Photos named by ID', byName: true })}
        <p class="tiny muted">A batch saved from shops or your computer, each named with its ID (TR-05_front.jpg), finds its pieces.</p></div>
      <div class="stack tight"><button type="button" class="btn big-choice" data-action="open-import" data-kind="references">${svg(ICON.upload)}<span>Photo links from a file</span></button>
        <p class="tiny muted">A list from ChatGPT or Claude. To paste links for one piece, use “Add photo links” on its page.</p></div>
      ${(() => { const n = A.repo.data.assets.filter(fetchable).length; return n ? `<button type="button" class="btn big-choice" data-action="fetch-all-photos" data-testid="add-menu-review">${svg(ICON.camera)}<span>Review ${n} photo${n === 1 ? '' : 's'} from links</span></button>` : ''; })()}
      <button type="button" class="btn big-choice" data-action="add-garment-form">${svg(ICON.plus)}<span>New piece</span></button>
    </div></div>`));
}

/* ---------- Photo links pasted on one piece ---------- */
export function openLinkAdd(garmentId) {
  openChild({ kind: 'link-add' }, drawLinkAdd, { garmentId, text: '', type: 'product', view: '', height: '', size: '' });
}
const leftOut = k => `${k.notLink ? `${k.notLink} line${k.notLink === 1 ? ' isn’t a web link' : 's aren’t web links'}. ` : ''}${k.already ? `${k.already} already on this piece.` : ''}`;
function drawLinkAdd() {
  const f = A.form, g = A.repo.data.garments.find(x => x.id === f.garmentId);
  const plan = photoLinkWrites(f.text, { garmentId: g.id, type: f.type, view: f.view, data: A.repo.data, newId: () => 'x' });
  const n = plan.ids.length;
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
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="pl-save" data-testid="link-save" ${n ? '' : 'disabled'}>${n ? `Add ${n} link${n === 1 ? '' : 's'} and preview` : 'Paste a link first'}</button></div>
  </div>`);
}
registerSheet('link-add', drawLinkAdd);
changes['pl-field'] = el => { A.form[el.dataset.key] = el.value; drawLinkAdd(); };
// Typing doesn't redraw (the cursor would jump); the button and note catch up as you go.
inputs['pl-field'] = el => {
  const f = A.form; f[el.dataset.key] = el.value;
  const plan = photoLinkWrites(f.text, { garmentId: f.garmentId, type: f.type, data: A.repo.data, newId: () => 'x' }), n = plan.ids.length;
  const b = document.querySelector('[data-action=pl-save]');
  if (b) { b.disabled = !n; b.textContent = n ? `Add ${n} link${n === 1 ? '' : 's'} and preview` : 'Paste a link first'; }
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
  else toast(`Added ${plan.ids.length} link${plan.ids.length === 1 ? '' : 's'}. Open each, save the photo, then add the file.`);
};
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
export async function fetchFromLink(asset, blob = null) {
  const b = blob || await downloadLink(asset);
  const ext = (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const prep = await preparePhoto(new File([b], `${asset.ref_id || 'photo'}.${ext}`, { type: b.type }));
  await fillPhoto(A.repo.data.assets.find(a => a.id === asset.id), prep);
}

/* Review before saving: what each photo is, which piece, where from, a preview, keep or not. */
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'the link'; } };
function piecesOf(asset) {
  return A.repo.data.garment_assets.filter(l => l.asset_id === asset.id && !l.deleted)
    .map(l => ({ g: A.repo.data.garments.find(g => g.id === l.garment_id), view: l.view })).filter(x => x.g && !x.g.deleted);
}
/** Opens the review for these waiting photos (all the app can fetch, when ids is empty). */
export function openFetchReview(ids = []) {
  const want = new Set(ids);
  const list = A.repo.data.assets.filter(a => fetchable(a) && (!want.size || want.has(a.id))).map(a => a.id);
  if (!list.length) { toast('No photo links to fetch'); return; }
  openChild({ kind: 'fetch-review' }, drawFetchReview, { ids: list, preview: {}, done: {}, kind: {} });
  loadPreviews();
}
async function loadPreviews() {
  const f = A.form, queue = f.ids.filter(id => !f.preview[id]);
  for (const id of queue) f.preview[id] = { state: 'loading' };
  drawFetchReview();
  // A few at a time, so a long list doesn't flood the shop.
  const work = async () => {
    while (queue.length) {
      const id = queue.shift(), a = A.repo.data.assets.find(x => x.id === id);
      try { const blob = await downloadLink(a); f.preview[id] = { state: 'ok', blob, url: URL.createObjectURL(blob) }; }
      catch (e) { f.preview[id] = { state: 'fail', reason: e.reason || 'Couldn’t load it.' }; }
      if (A.sheet?.kind === 'fetch-review' && A.form === f) drawFetchReview();
    }
  };
  await Promise.all([work(), work(), work()]);
}
function drawFetchReview() {
  const f = A.form;
  const rows = f.ids.map(id => A.repo.data.assets.find(a => a.id === id)).filter(Boolean);
  const open = rows.filter(a => !f.done[a.id]);
  const ready = open.filter(a => f.preview[a.id]?.state === 'ok');
  const loading = open.filter(a => f.preview[a.id]?.state === 'loading').length;
  const saved = rows.filter(a => f.done[a.id] === 'saved').length;
  const busy = rows.some(a => f.done[a.id] === 'saving');
  openSheet(`<div class="sheet">${sheetHead(`Photos from links · ${saved ? `${saved} saved, ` : ''}${open.length} left`)}
    <div class="sheet-body">
      <p class="small muted">Save each one that shows the exact piece. “Not it” takes the link away; you can undo that.</p>
      <div class="stack" data-testid="fetch-review">${rows.map(a => {
        const p = f.preview[a.id] || {}, pieces = piecesOf(a), done = f.done[a.id];
        const first = pieces[0];
        const title = first ? `${first.g.name}${pieces.length > 1 ? ` + ${pieces.length - 1} more` : ''}` : 'No piece';
        if (done === 'removed') return '';
        if (done === 'saved') return `<div class="fr-row fr-done" data-testid="fr-row" data-state="saved"><span class="pill good">${svg('<path d="M5 12l5 5 9-10"/>')}Saved</span><span class="small grow">${esc(first ? first.g.catalogue_id : '')} · ${esc(a.ref_id || '')} · ${esc(PHOTO_TYPES[f.kind[a.id] || a.type] || a.type)}</span></div>`;
        const kindNow = f.kind[a.id] || (a.type === 'model' ? 'model' : 'product');
        return `<div class="fr-row" data-testid="fr-row">
          <div class="fr-pic">${p.state === 'ok' ? `<img src="${p.url}" alt="Preview: ${esc(PHOTO_TYPES[a.type] || a.type)} of ${esc(title)}">` : `<span class="tiny muted">${p.state === 'fail' ? 'No preview' : 'Loading…'}</span>`}</div>
          <div class="grow stack tight">
            <b class="small">${esc(title)}</b>
            <span class="tiny muted">${esc(PHOTO_TYPES[a.type] || a.type)}${first?.view ? ` · ${esc(VIEWS[first.view] || first.view)}` : ''}${a.type === 'model' && (a.model_height_mm || a.size_shown) ? ` · model ${[a.model_height_mm ? `${a.model_height_mm / 10} cm` : '', a.size_shown ? `size ${esc(a.size_shown)}` : ''].filter(Boolean).join(', ')}` : ''}</span>
            <span class="tiny muted">${esc(first ? first.g.catalogue_id : '')} · ${esc(a.ref_id || '')} · from ${esc(hostOf(a.source_url))}</span>
            ${p.state === 'fail' ? `<span class="tiny nudge">${esc(p.reason)}</span>` : ''}
            ${done === 'error' ? '<span class="tiny nudge">That one didn’t save. Try again.</span>' : ''}
            ${p.state === 'ok' && (a.type === 'product' || a.type === 'retailer' || a.type === 'model') ? `<label class="row gap8 tiny"><span>It shows</span><select data-change="fr-kind" data-id="${a.id}" aria-label="What this photo shows">${[['product', 'The piece alone'], ['model', 'The piece on a model']].map(([k, v]) => `<option value="${k}" ${kindNow === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
            <div class="row wrap gap6">
              ${p.state === 'ok' ? `<button type="button" class="btn small primary" data-action="fr-one" data-id="${a.id}" ${done === 'saving' ? 'disabled' : ''} data-testid="fr-one">${done === 'saving' ? 'Saving…' : 'Save'}</button>` : ''}
              <button type="button" class="btn small" data-action="fr-not" data-id="${a.id}" ${done === 'saving' ? 'disabled' : ''}>Not it</button>
              <a class="btn small" href="${esc(a.source_url)}" target="_blank" rel="noopener noreferrer">Open link</a></div>
          </div></div>`;
      }).join('')}</div>
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="fr-save" ${ready.length && !busy ? '' : 'disabled'}>${busy ? 'Saving…' : ready.length ? `Save all ${ready.length} left` : loading ? 'Loading previews…' : open.length ? 'Nothing left to save' : 'All done'}</button></div>
  </div>`);
}
registerSheet('fetch-review', drawFetchReview);
changes['fr-kind'] = el => { A.form.kind[el.dataset.id] = el.value; };
const redrawReview = f => { if (A.sheet?.kind === 'fetch-review' && A.form === f) drawFetchReview(); };
/** Saves one previewed photo, with the kind picked for it. */
async function saveOne(f, id) {
  const a = A.repo.data.assets.find(x => x.id === id);
  f.done[id] = 'saving'; redrawReview(f);
  try {
    await fetchFromLink(a, f.preview[id].blob);
    const want = f.kind[id], now = A.repo.data.assets.find(x => x.id === id);
    // A shop photo that turns out to be worn by a model is kept as "On a model" (its height and size can be added on the photo).
    if (want && want !== (now.type === 'retailer' ? 'product' : now.type)) await A.repo.apply({ update: [{ table: 'assets', id, revision: now.revision, fields: { type: want } }] });
    f.done[id] = 'saved';
    if (f.preview[id].url) URL.revokeObjectURL(f.preview[id].url);
  } catch { f.done[id] = 'error'; }
  redrawReview(f);
  return f.done[id] === 'saved';
}
actions['fr-one'] = async el => { const f = A.form; if (await saveOne(f, el.dataset.id)) toast('Saved'); };
actions['fr-not'] = el => {
  const f = A.form, a = A.repo.data.assets.find(x => x.id === el.dataset.id);
  send(A.repo.apply({ update: [{ table: 'assets', id: a.id, revision: a.revision, fields: { deleted: true } }] }));
  f.done[a.id] = 'removed'; drawFetchReview();
  toast(`Took away ${a.ref_id || 'the link'}`, () => {
    const now = A.repo.data.assets.find(x => x.id === a.id);
    send(A.repo.apply({ update: [{ table: 'assets', id: now.id, revision: now.revision, fields: { deleted: false } }] }));
    delete f.done[a.id]; redrawReview(f);
  });
};
actions['fr-save'] = async () => {
  const f = A.form;
  const todo = f.ids.filter(id => !f.done[id] && f.preview[id]?.state === 'ok');
  let n = 0;
  for (const id of todo) if (await saveOne(f, id)) n += 1;
  render();
  if (n < todo.length) failed(`${n} saved. ${todo.length - n} didn’t save; they’re still in the list to try again.`);
  else toast(`${n} photo${n === 1 ? '' : 's'} saved`);
};
actions['fetch-photo'] = el => openFetchReview([el.dataset.id]);
actions['fetch-all-photos'] = el => openFetchReview(el.dataset.ids ? el.dataset.ids.split(',') : []);
