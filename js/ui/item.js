/** One piece: its facts, photos, measurements (with how each was taken), comparisons and planned changes. */
import { wearLine } from './wear.js';
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, SHAPE, toast, send, openSheet, openChild, sheetHead, closeSheet, registerSheet, backButton, protect, saveFromSheet } from './dom.js';
import { groupOf, PREFIXES, compareIds } from '../core/ids.js';
import { DIMENSIONS, METHODS, CONFIGS, DETAIL_DIMS, dimsFor, keyDimsFor, readings, otherReadings, compare, best } from '../core/measure.js';
import { fmtLength, fmtDelta, fmtMoney, totalCost, hasExtras, EXTRA_COSTS } from '../core/units.js';
import { gapsFor, GAPS } from '../core/completeness.js';
import { ctx } from './closet.js';
import { STATUSES, ALTERATION_STATUSES } from '../config/app.js';
import { unit, setUnit } from './prefs.js';
import { openMeasureForm } from './measure-form.js';
import { openAlterationForm } from './alteration-form.js';
import { openGarmentForm } from './garment-form.js';
import { ARRANGE } from './arrange.js';
import { sortables } from './sortable.js';
import { openPicker } from './picker.js';
import { referencesFor, againstReferences, referenceWrites, groupKeyOf } from '../core/fit-reference.js';
import { ABOUT, notesOnPiece } from '../core/wear-notes.js';
import { pickPhotos, PRODUCT, fetchable, openLinkAdd, loadPreviews, onPreview, tilePic, openFetchReview, openPhoto, makeMainPhoto, isMainPhoto } from './photos.js';
import { photoImg, showPhotos } from './images.js';
import { mainPhoto, PHOTO_TYPES, VIEWS, photoGroups, PHOTO_GROUPS, piecePhotoOrder, arrangeWrites } from '../core/photos.js';
import { evidenceFor, AIMS } from '../core/evidence.js';
import { pictureHtml } from './looks.js';
import { NOT_NEEDED } from '../core/intake.js';
import { LOOK_STATUS, isStudyIdea } from '../core/looks.js';
import { samePrompt } from './merge.js';
import { openLightbox, lightboxOpen, refreshLightbox } from './lightbox.js';
import { fitReferences, fitWords, boughtFields } from '../core/wishlist.js';
import { wearStats } from '../core/wear.js';
import { openLookForm } from './looks.js';
import { parseMoney } from '../core/units.js';
import { mergedInto } from '../core/merge.js';
import { startIntake } from './intake.js';

function photos(g) {
  const links = A.repo.data.garment_assets.filter(l => l.garment_id === g.id && !l.deleted);
  const items = links.map(l => ({ l, a: A.repo.data.assets.find(x => x.id === l.asset_id) })).filter(x => x.a && !x.a.deleted);
  const ready = items.filter(x => x.a.ingestion_state === 'ready');
  const waiting = items.filter(x => x.a.ingestion_state !== 'ready');
  // Links still to fetch live in their own section lower down; only uploads in progress or failed stay up here.
  const linked = waiting.filter(x => x.a.ingestion_state === 'placeholder').map(x => x.a);
  const busy = waiting.filter(x => x.a.ingestion_state !== 'placeholder');
  const fetchNow = linked.filter(fetchable);
  const main = mainPhoto(g.id, links, A.repo.data.assets);
  const others = a => A.repo.data.garment_assets.filter(l => l.asset_id === a.id && l.garment_id !== g.id && !l.deleted)
    .map(l => A.repo.data.garments.find(x => x.id === l.garment_id)?.catalogue_id).filter(Boolean);
  return `${main ? hero(g)
      : `<div class="pic-hero tone-${esc(groupOf(g.category))}">${svg(SHAPE[groupOf(g.category)])}<span class="tiny">No photo yet</span></div>`}
    ${photoGrid(g, others)}
    ${busy.length ? `<div class="stack tight refs">${busy.map(({ a }) => waitingRow(a, others)).join('')}</div>` : ''}
    ${reviewStrip(g, fetchNow)}
    ${linked.length > fetchNow.length ? `<p class="small muted" data-testid="links-by-hand">${linked.length - fetchNow.length} more link${linked.length - fetchNow.length === 1 ? '' : 's'} to save by hand: see Photo links below.</p>` : ''}
    ${viewSlots(g, items)}
    ${toAddRow(g)}
    <div class="row wrap gap8" data-testid="add-photos">${pickPhotos({ garmentId: g.id, label: ready.length ? 'Add more photos' : 'Add photos' })}
      <button type="button" class="btn" data-action="link-add" data-id="${g.id}" data-testid="link-add-open">${svg(ICON.upload)}Add photo links</button></div>`;
}

/* ---------- The piece's photos, in your order: drag to reorder; the first is the main photo ---------- */
const groupKeyOfType = t => Object.entries(PHOTO_GROUPS).find(([, def]) => def.types.includes(t))?.[0] || 'other';
const GROUP_SHORT = { on_me: 'On me', outfit: 'Outfit', shop: 'Shop', model: 'Model', my_product: 'My shot', other: 'Other' };
function photoGrid(g, others) {
  const list = piecePhotoOrder(g.id, A.repo.data);
  if (!list.length) return '';
  const counts = {};
  for (const { a } of list) counts[groupKeyOfType(a.type)] = (counts[groupKeyOfType(a.type)] || 0) + 1;
  const show = counts[A.photoKind[g.id]] ? A.photoKind[g.id] : 'all';
  const shown = show === 'all' ? list : list.filter(({ a }) => groupKeyOfType(a.type) === show);
  const chip = (key, label, n) => `<button type="button" class="chip${show === key ? ' on' : ''}" aria-pressed="${show === key}" data-action="photo-kind" data-g="${g.id}" data-k="${key}">${esc(label)} <span class="tiny muted">${n}</span></button>`;
  return `<div class="stack tight" data-testid="photos">
    <div class="row between wrap gap8"><span class="flabel">Photos <span class="tiny muted">${list.length}</span></span>
      ${Object.keys(counts).length > 1 ? `<div class="row wrap gap6" role="group" aria-label="Show">${chip('all', 'All', list.length)}${Object.entries(counts).map(([k, n]) => chip(k, GROUP_SHORT[k], n)).join('')}</div>` : ''}</div>
    <div class="photo-grid" role="list" aria-label="Photos of ${esc(g.catalogue_id)}" data-sortable="piece-photos" data-g="${g.id}" ${show === 'all' && list.length > 1 ? '' : 'data-sort-off'}>
      ${shown.map(({ l, a }) => `<button type="button" class="thumb" role="listitem" data-sort-id="${a.id}" data-group="${groupKeyOfType(a.type)}" data-action="${a.object_key ? 'thumb-view' : 'open-photo'}" data-g="${g.id}" data-id="${a.id}">
        <span class="thumb-pic">${photoImg(a.thumb_key, `${a.ref_id}: ${PHOTO_TYPES[a.type] || a.type}`)}${a.id === list[0].a.id ? '<span class="main-badge" data-testid="main-badge">Main</span>' : ''}</span>
        <span class="thumb-cap">${esc(GROUP_SHORT[groupKeyOfType(a.type)])}${a.type === 'model' && (a.model_height_mm || a.size_shown) ? ` · ${[a.model_height_mm ? `${a.model_height_mm / 10} cm` : '', a.size_shown ? `size ${esc(a.size_shown)}` : ''].filter(Boolean).join(', ')}` : l.view ? ` · ${esc(VIEWS[l.view] || l.view)}` : ''}${others(a).length ? ` · +${others(a).length}` : ''}</span>
        <span class="thumb-cap ref">${esc(a.ref_id)}</span></button>`).join('')}
    </div>
    ${list.length > 1 ? `<div class="row between wrap gap8"><span class="tiny muted">${show === 'all' ? 'Drag to reorder (on a phone, press and hold first). The first is the main photo and thumbnail.' : 'Showing one kind. Choose All to reorder.'}</span>
      <button type="button" class="btn small" data-action="arrange-photos" data-kind="piece" data-id="${g.id}" data-testid="arrange-photos">${svg(ARRANGE)}Arrange</button></div>` : ''}
  </div>`;
}
actions['photo-kind'] = el => { A.photoKind[el.dataset.g] = el.dataset.k; render(); };
sortables['piece-photos'] = (box, ids) => {
  const g = A.repo.data.garments.find(x => x.id === box.dataset.g);
  if (!g) return;
  const before = new Map(A.repo.data.garment_assets.filter(l => l.garment_id === g.id && !l.deleted).map(l => [l.id, l.position ?? null]));
  send(A.repo.apply(arrangeWrites(g.id, ids, A.repo.data)).then(render));
  const first = A.repo.data.assets.find(a => a.id === ids[0]);
  toast(`Order saved · ${first?.ref_id || 'the first'} is the main photo`, () => {
    const update = A.repo.data.garment_assets.filter(l => before.has(l.id) && (l.position ?? null) !== before.get(l.id)).map(l => ({ table: 'garment_assets', id: l.id, revision: l.revision, fields: { position: before.get(l.id) } }));
    if (update.length) send(A.repo.apply({ update }).then(render));
  });
};

/** "I have a photo of me in it to add": a reminder I set, cleared by itself once that photo is in. */
function toAddRow(g) {
  if (!g.photo_to_add) return `<div class="row wrap gap8"><button type="button" class="btn small" data-action="photo-mark" data-id="${g.id}" data-on="1" data-testid="photo-mark">${svg(ICON.camera)}Mark: I have a photo of me in it to add</button></div>`;
  return `<div class="notice stack tight" data-testid="photo-marked"><span class="small"><b>Photo of me to add.</b> It comes off this list by itself once a photo of you in it is added.</span>
    <div class="row wrap gap8">${pickPhotos({ garmentId: g.id, view: 'fit', type: 'fit', multiple: false, label: 'Add it now', cls: 'btn small primary', testid: 'photo-mark-add' })}
      <button type="button" class="btn small" data-action="photo-mark" data-id="${g.id}" data-on="0" data-testid="photo-unmark">Take the mark off</button></div></div>`;
}
actions['photo-mark'] = el => {
  const on = el.dataset.on === '1', id = el.dataset.id;
  send(A.repo.updateGarment(id, { photo_to_add: on }));
  toast(on ? 'Marked: photo of me to add' : 'Mark taken off', () => send(A.repo.updateGarment(id, { photo_to_add: !on })));
};

function waitingRow(a, others) {
  const web = a.source_url && /^https?:\/\//i.test(a.source_url);
  return `<div class="ref-row"><span class="tag">${esc(a.ref_id || 'Photo')}</span>
    <span class="grow small">${esc(PHOTO_TYPES[a.type] || a.type)}${a.view ? ` · ${esc(VIEWS[a.view] || a.view)}` : ''}${others(a).length ? ` · also shows ${others(a).map(id => `<a href="#g-${esc(id)}">${esc(id)}</a>`).join(', ')}` : ''}
      <span class="tiny muted block">${a.ingestion_state === 'failed' ? 'Upload didn’t finish' : a.ingestion_state === 'uploading' ? 'Uploading…' : web ? '' : 'File not added yet'}${a.source_url && !web ? ` · ${esc(a.source_url)}` : ''}</span>
      ${web && a.ingestion_state === 'placeholder' ? `<a class="tiny block" href="${esc(a.source_url)}" target="_blank" rel="noopener noreferrer">${esc(siteName(a.source_url))}</a>` : ''}</span>
    ${fetchable(a) ? `<button type="button" class="btn small" data-action="fetch-photo" data-id="${a.id}">Preview</button>` : ''}
    ${a.ingestion_state === 'uploading' ? '' : pickPhotos({ assetId: a.id, multiple: false, label: fetchable(a) ? 'Add file' : 'Add the file', cls: 'btn small' })}</div>`;
}
/** "Open on example.com", or "Open the shop’s image" for a shop's image server, instead of a long address. */
const hostName = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'the shop'; } };
export function siteName(url) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Open the link'; }
  if (/(^|\.)(shopify|shopifycdn)\.com$|cloudfront\.net$|akamaized\.net$|imgix\.net$/.test(host)) return 'Open the shop’s image';
  return `Open on ${host}`;
}
/** Jobs switched off for this piece (from "Doesn't apply" in a list), each with Put back. */
function notNeeded(g) {
  const off = (g.not_needed || []).filter(t => NOT_NEEDED[t]);
  if (!off.length) return '';
  return `<div class="note-row small" data-testid="not-needed"><span class="muted">Not needed for this piece: ${esc(off.map(t => NOT_NEEDED[t]).join(', '))}.</span>
    ${off.map(t => `<button type="button" class="btn small" data-action="put-back" data-id="${g.id}" data-task="${t}">Put back ${esc(NOT_NEEDED[t])}</button>`).join('')}</div>`;
}
actions['put-back'] = async el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  try { await A.repo.apply({ update: [{ table: 'garments', id: g.id, revision: g.revision, fields: { not_needed: (g.not_needed || []).filter(t => t !== el.dataset.task) } }] }); } catch { toast('That didn’t save. Check your connection and try again.'); return; }
  render();
  toast(`${g.catalogue_id}: back in the lists`);
};

/** A row at the top to jump to each part of a long piece page. */
function jumpBar(g) {
  const hasLooks = A.repo.data.outfit_items.some(i => i.garment_id === g.id && !i.deleted);
  const parts = [['photos', 'Photos'], ['details', 'Details'], ['measurements', 'Measurements'], ...(hasLooks ? [['looks', 'Looks']] : []), ['alterations', 'Alterations']];
  return `<nav class="jump-bar chips scroll" aria-label="Jump to" data-testid="jump-bar">${parts.map(([k, l]) => `<button type="button" class="chip small-chip" data-action="jump" data-to="${k}">${l}</button>`).join('')}</nav>`;
}
actions.jump = el => {
  if (el.dataset.to === 'photos') { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const t = document.getElementById(`j-${el.dataset.to}`);
  if (!t) return;
  const bar = document.querySelector('.topbar');
  scrollTo({ top: t.getBoundingClientRect().top + scrollY - (bar ? bar.offsetHeight + 8 : 0), behavior: 'smooth' });
};

/** The looks this piece is in, your own first, then study ideas. Worked out from the looks themselves. */
function looksWith(g) {
  const ids = new Set(A.repo.data.outfit_items.filter(x => x.garment_id === g.id && !x.deleted).map(x => x.outfit_id));
  const list = A.repo.data.outfits.filter(o => ids.has(o.id) && !o.deleted)
    .sort((a, b) => Number(isStudyIdea(a)) - Number(isStudyIdea(b)) || compareIds(b.look_id, a.look_id));
  if (!list.length) return '';
  return `<section class="stack" aria-labelledby="lwh" data-testid="looks-with"><div class="row between"><h2 id="lwh">Looks with this piece <span class="count">${list.length}</span></h2>${list.length > 1 ? `<button type="button" class="btn small" data-action="looks-with-piece" data-g="${g.id}" data-testid="looks-with-open">See in Lookbook</button>` : ''}</div>
    <div class="row gap8 scroll-x look-strip">${list.map(o => `<a class="look-mini" href="#look-${esc(o.look_id)}">${pictureHtml(o)}<b class="small block">${esc(o.name)}</b><span class="tiny muted">${esc(isStudyIdea(o) ? 'Study idea' : LOOK_STATUS[o.status])}</span></a>`).join('')}</div></section>`;
}
/** Product and model photo links still to fetch or save, kept below the facts so they don't push the piece down. */
function photoLinks(g) {
  const links = A.repo.data.garment_assets.filter(l => l.garment_id === g.id && !l.deleted);
  const list = links.map(l => ({ ...A.repo.data.assets.find(x => x.id === l.asset_id), view: l.view })).filter(a => a.id && !a.deleted && a.ingestion_state === 'placeholder');
  if (!list.length) return '';
  const others = a => A.repo.data.garment_assets.filter(l => l.asset_id === a.id && l.garment_id !== g.id && !l.deleted)
    .map(l => A.repo.data.garments.find(x => x.id === l.garment_id)?.catalogue_id).filter(Boolean);
  const can = list.some(fetchable);
  return `<section class="stack" aria-labelledby="plh" data-testid="photo-links"><h2 id="plh">Photo links</h2>
    <p class="small muted">${can ? '“Preview” shows the photo before it’s saved into the app. Links that can’t be previewed: open them, save the image, then “Add the file”.' : 'Open each link, save the image, then “Add the file”.'}</p>
    <div class="stack tight refs">${list.map(a => waitingRow(a, others)).join('')}</div></section>`;
}

/** The standard views, so it's obvious which photos a piece still needs. One tap opens the camera for that view. */
const WANTED = [['front', 'Front'], ['back', 'Back'], ['fit', 'On me'], ['label', 'Label'], ['detail', 'Detail']];
function viewSlots(g, items) {
  const have = new Set(items.filter(x => x.a.ingestion_state === 'ready').map(x => x.l.view));
  const missing = WANTED.filter(([k]) => !have.has(k));
  if (!missing.length) return '';
  return `<div class="view-slots" data-testid="view-slots"><span class="tiny muted">Still to photograph</span>
    <div class="chips scroll">${missing.map(([k, label]) => pickPhotos({ garmentId: g.id, multiple: false, view: k, label, cls: 'chip view-chip', icon: ICON.camera })).join('')}</div></div>`;
}

/** The evidence standard at a glance: what this piece has for studies, and what it still needs. */
function evidencePanel(g) {
  const e = evidenceFor(g, A.repo.data);
  const cell = (n, [lo, hi], label) => `<div class="ev ${n >= lo ? 'ok' : ''}"><b>${n}</b><span>${label}</span><span class="tiny muted">aim ${lo}–${hi}</span></div>`;
  return `<section class="panel pad stack tight" data-testid="evidence" aria-labelledby="evh">
    <div class="evidence-head"><h2 id="evh" class="small-h">For studies</h2><span class="tiny ${e.ready ? 'muted' : 'nudge'}">${e.ready ? 'Enough to render' : 'Not enough yet: renders will guess'}</span></div>
    <div class="ev-row">${cell(e.fit, AIMS.fit, 'On me')}${cell(e.product, AIMS.product, 'Product')}${cell(e.model, AIMS.model, 'Model')}
      <div class="ev ${e.measurements.listed + e.measurements.mine ? 'ok' : ''}"><b>${e.measurements.mine + e.measurements.listed}</b><span>Measured</span><span class="tiny muted">${e.measurements.mine} mine</span></div></div>
    ${e.gaps.length ? `<p class="tiny muted">${esc(e.gaps.join(' · '))}${e.links_waiting ? ` · ${e.links_waiting} link${e.links_waiting === 1 ? '' : 's'} waiting to be fetched` : ''}</p>` : ''}
  </section>`;
}

function facts(g) {
  const rows = [
    ['Brand', g.brand], ['Size on label', g.size_label], ['Colour', g.colour], ['Quantity', g.qty > 1 ? String(g.qty) : null],
    ['Season', g.season], ['Bought', [g.year, !hasExtras(g) && g.price_cents != null ? fmtMoney(g.price_cents) : null].filter(Boolean).join(' · ') || null],
    ['Made of', g.materials], ['Measurements from', g.measurement_source], ['Bought from', g.bought_from], ['Product code', g.product_code],
  ].filter(([, v]) => v);
  return `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}
    ${hasExtras(g) ? `<details class="cost" data-testid="cost"><summary><span>Total cost</span><b>${esc(fmtMoney(totalCost(g)))}</b></summary>
      <div class="cost-rows">${[['Price', g.price_cents], ...Object.entries(EXTRA_COSTS).map(([k, label]) => [label, g[k]])].filter(([, v]) => Number.isInteger(v)).map(([k, v]) => `<div><span>${k}</span><span>${esc(fmtMoney(v))}</span></div>`).join('')}</div></details>` : ''}
    ${g.product_url ? `<div><dt>Product page</dt><dd><a href="${esc(/^https?:\/\//i.test(g.product_url) ? g.product_url : '#')}" target="_blank" rel="noopener noreferrer">${/^https?:\/\//i.test(g.product_url) ? `Open on ${esc(hostName(g.product_url))}` : 'Open'}</a></dd></div>` : ''}
  </dl>${g.notes ? `<p class="small notes">${esc(g.notes)}</p>` : ''}`;
}

function measurementCell(m, u, dim, evidence, g) {
  if (!m) return `<button type="button" class="mcell empty" data-action="add-measure" data-dim="${dim}" data-evidence="${evidence}" data-id="${g.id}" aria-label="Add ${evidence === 'listed' ? 'listed' : 'your'} ${esc(DIMENSIONS[dim])}">+</button>`;
  return `<button type="button" class="mcell" data-action="edit-measure" data-id="${m.id}">
    <b>${esc(fmtLength(m.value_mm, u, m.original_unit ? { value: m.original_value, unit: m.original_unit } : null))}</b>
    <span class="tiny ${m.method ? 'muted' : 'nudge'}">${m.method ? esc(METHODS[m.method]) : 'How was it measured?'}</span>
  </button>`;
}

function measurements(g) {
  const u = unit();
  const r = readings(A.repo.data.measurements, g.id);
  const keys = keyDimsFor(g.catalogue_id);
  const other = otherReadings(A.repo.data.measurements, g.id);
  const dims = [...new Set([...dimsFor(g.catalogue_id).filter(d => !DETAIL_DIMS.has(d)), ...dimsFor(g.catalogue_id).filter(d => r[d] || other[d]), ...Object.keys(r), ...Object.keys(other)])];
  const finer = dimsFor(g.catalogue_id).filter(d => DETAIL_DIMS.has(d) && !r[d] && !other[d]).map(d => DIMENSIONS[d].toLowerCase());
  const otherRow = d => (other[d] ? `<div class="mrow mother" role="row"><span role="cell">${other[d].map(m => `<button type="button" class="linkish tiny" data-action="edit-measure" data-id="${m.id}">${esc(CONFIGS[m.config])}: ${m.evidence === 'listed' ? 'listed' : 'mine'} ${esc(fmtLength(m.value_mm, u))}</button>`).join('')}</span></div>` : '');
  const raw = g.raw_measurements_text ? `<div class="notice">From your catalogue: “${esc(g.raw_measurements_text)}”. Add these below with how each was measured, so they can be compared.</div>` : '';
  return `<section class="stack" aria-labelledby="mh">
    <div class="row between"><h2 id="mh">Measurements</h2>
      <div class="seg mini" role="group" aria-label="Units"><button type="button" data-action="unit" data-u="in" aria-pressed="${u === 'in'}">in</button><button type="button" data-action="unit" data-u="cm" aria-pressed="${u === 'cm'}">cm</button></div></div>
    ${raw}
    ${dims.length ? `<div class="mtable panel" role="table" aria-label="Measurements">
      <div class="mrow mhead" role="row"><span role="columnheader">What</span><span role="columnheader">Listed</span><span role="columnheader">Measured by me</span></div>
      ${dims.map(d => `<div class="mrow" role="row"><span role="cell" class="mdim">${esc(DIMENSIONS[d] || d)}${keys.includes(d) && !r[d] ? '<span class="tiny nudge block">Needed</span>' : ''}</span>
        <span role="cell">${measurementCell(r[d]?.listed, u, d, 'listed', g)}</span><span role="cell">${measurementCell(r[d]?.physical, u, d, 'physical', g)}</span></div>${otherRow(d)}`).join('')}
    </div>` : '<p class="small muted">Nothing to measure on this kind of piece. You can still add a measurement.</p>'}
    <div class="row wrap gap8"><button type="button" class="btn" data-action="size-chart" data-id="${g.id}" data-testid="size-chart">${svg(ICON.ruler)} Add from a size chart</button>
      <button type="button" class="btn" data-action="add-measure" data-id="${g.id}">Add one measurement</button></div>
    ${finer.length ? `<p class="tiny muted" data-testid="finer-dims">Also possible: ${esc(finer.join(', '))}. Use “Add one measurement”.</p>` : ''}
  </section>`;
}

/* ---------- What you noticed wearing it, from notes on photos of you ---------- */
function wornNotes(g) {
  const list = notesOnPiece(g, A.repo.data);
  if (!list.length) return '';
  return `<section class="stack" aria-labelledby="wn" data-testid="worn-notes"><h2 id="wn">How it’s worn <span class="tiny muted">${list.length}</span></h2>
    ${list.map(({ o, a }) => `<div class="wear-note"><button type="button" class="thumb mini" data-action="open-photo" data-id="${a.id}" aria-label="Open ${esc(a.ref_id)}">${photoImg(a.thumb_key, a.ref_id)}</button>
      <span class="grow small"><span class="pill">${esc(ABOUT[o.about] || 'Note')}</span> ${esc(o.text)}<span class="tiny muted block">${esc(a.captured_on || '')} · ${esc(a.ref_id)}</span></span></div>`).join('')}
    <p class="tiny muted">What you noticed in photos of you. Studies get these as observations, not measurements.</p>
  </section>`;
}

/* ---------- Fit references: this piece against the ones you know fit ---------- */
function referenceSection(g) {
  const d = A.repo.data, u = unit();
  const mineDims = g.fit_reference || [];
  const rows = againstReferences(d, g);
  const measured = Object.keys(readings(d.measurements, g.id));
  if (!rows.length && !mineDims.length && !measured.length) return '';
  const cell = m => (m ? `<b>${esc(fmtLength(m.value_mm, u))}</b><span class="tiny muted block">${esc(METHODS[m.method] || '')}${m.evidence === 'physical' ? ' · yours' : ' · listed'}</span>` : '<span class="tiny muted">–</span>');
  return `<section class="stack" aria-labelledby="fr" data-testid="fit-refs">
    <h2 id="fr">Against your fit references</h2>
    ${mineDims.length ? `<p class="small"><span class="pill good">Reference</span> This is your ${esc(GROUP_WORD[groupKeyOf(g.catalogue_id)])} reference for ${esc(mineDims.map(x => DIMENSIONS[x].toLowerCase()).join(', '))}.</p>` : ''}
    ${rows.length ? `<div class="cmp-table" role="table" aria-label="${esc(g.catalogue_id)} against your references" data-testid="ref-table">
      <div class="cmp-row head" role="row"><span role="columnheader"></span><span role="columnheader">${esc(g.catalogue_id)}</span><span role="columnheader">Reference</span><span role="columnheader">Difference</span></div>
      ${rows.map(r => `<div class="cmp-row" role="row"><span role="rowheader">${esc(DIMENSIONS[r.dim])}</span><span role="cell">${cell(r.a)}</span>
        <span role="cell"><a href="#g-${esc(r.ref.catalogue_id)}" class="tiny block">${esc(r.ref.catalogue_id)}</a>${cell(r.b)}</span>
        <span role="cell">${r.comparable ? `<b>${esc(fitWords(r.dim, r.delta, u))}</b>` : `<span class="tiny muted">${esc(r.why)}</span>`}</span></div>`).join('')}</div>
      <p class="tiny muted">How ${esc(g.catalogue_id)} differs from each reference. A reference is about that one measurement, not the whole piece.</p>`
      : `<p class="small muted">${mineDims.length ? 'Other pieces of this kind will be shown against it.' : `No ${esc(GROUP_WORD[groupKeyOf(g.catalogue_id)])} references yet. Pick a piece that fits you well in, say, the shoulders or the length, and make it your reference.`}</p>`}
    ${measured.length ? `<button type="button" class="btn" data-action="ref-choose" data-id="${g.id}" data-testid="ref-choose">${mineDims.length ? 'Change what it’s a reference for' : `Make ${esc(g.catalogue_id)} a fit reference`}</button>` : ''}
  </section>`;
}
const GROUP_WORD = { tops: 'tops', outer: 'outerwear', bottoms: 'bottoms', shoes: 'shoes', bags: 'bags', acc: 'accessories' };
actions['ref-choose'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  openChild({ kind: 'fit-ref' }, drawRefChoose, protect({ id: g.id, dims: [...(g.fit_reference || [])] }, { keys: ['dims'] }));
};
registerSheet('fit-ref', () => drawRefChoose());
function drawRefChoose() {
  const f = A.form, d = A.repo.data, g = d.garments.find(x => x.id === f.id);
  if (!g) { closeSheet(); return; }
  const refs = referencesFor(d, groupKeyOf(g.catalogue_id)), u = unit();
  const r = readings(d.measurements, g.id);
  const dims = Object.keys(r).sort((a, b) => Object.keys(DIMENSIONS).indexOf(a) - Object.keys(DIMENSIONS).indexOf(b));
  const changed = [...f.dims].sort().join() !== [...(g.fit_reference || [])].sort().join();
  openSheet(`<div class="sheet">${sheetHead(`Fit reference · ${g.catalogue_id}`)}
    <div class="sheet-body stack">
      <p class="small">Tick what ${esc(g.catalogue_id)} fits you well in. Other ${esc(GROUP_WORD[groupKeyOf(g.catalogue_id)])} will show how they differ from it there.</p>
      <div class="stack tight" data-testid="ref-dims">${dims.map(dim => { const now = refs[dim], m = best(r[dim]);
        return `<label class="check"><input type="checkbox" data-change="ref-dim" data-dim="${dim}" ${f.dims.includes(dim) ? 'checked' : ''}><span><b>${esc(DIMENSIONS[dim])}</b> <span class="tiny muted">${m ? esc(fmtLength(m.value_mm, u)) : ''}${now && now.id !== g.id ? ` · now ${esc(now.catalogue_id)}${f.dims.includes(dim) ? `: ${esc(g.catalogue_id)} takes over` : ''}` : ''}</span></span></label>`; }).join('')}</div>
    </div>
    <div class="sheet-foot"><p class="why tiny">${changed ? '' : 'Tick or untick a measurement.'}</p><button type="button" class="btn primary" data-action="ref-save" data-testid="ref-save" ${changed ? '' : 'disabled'}>${f.dims.length ? `Make it the reference for ${f.dims.length}` : 'Stop using it as a reference'}</button></div></div>`);
}
changes['ref-dim'] = el => { const f = A.form; f.dims = el.checked ? [...new Set([...f.dims, el.dataset.dim])] : f.dims.filter(x => x !== el.dataset.dim); drawRefChoose(); };
actions['ref-save'] = async () => {
  const f = A.form, d = A.repo.data, g = d.garments.find(x => x.id === f.id);
  const before = new Map(d.garments.filter(x => !x.deleted).map(x => [x.id, [...(x.fit_reference || [])]]));
  const w = referenceWrites(d, g, f.dims);
  if (!(await saveFromSheet(() => A.repo.apply({ update: w.update })))) return;
  closeSheet(); render();
  const moved = w.moved.map(m => `${m.dims.map(x => DIMENSIONS[x].toLowerCase()).join(', ')} from ${m.from.catalogue_id}`).join('; ');
  toast(f.dims.length ? `${g.catalogue_id} is your reference for ${f.dims.map(x => DIMENSIONS[x].toLowerCase()).join(', ')}${moved ? ` (moved ${moved})` : ''}` : `${g.catalogue_id} is no longer a reference`, () => {
    const update = A.repo.data.garments.filter(x => before.has(x.id) && (x.fit_reference || []).join() !== before.get(x.id).join()).map(x => ({ table: 'garments', id: x.id, revision: x.revision, fields: { fit_reference: before.get(x.id) } }));
    if (update.length) send(A.repo.apply({ update }).then(render));
  });
};

function comparison(g) {
  const group = groupOf(g.category);
  const mine = new Set(A.repo.data.measurements.filter(m => !m.deleted).map(m => m.garment_id));
  const options = A.repo.data.garments.filter(x => x.id !== g.id && !x.deleted && groupOf(x.category) === group && mine.has(x.id));
  if (!options.length || !mine.has(g.id)) return '';
  const other = options.find(x => x.id === A.compareWith[g.id]);
  const u = unit();
  const rows = other ? compare(A.repo.data.measurements, g.id, other.id) : [];
  // Both readings in full (value, how, listed or yours), then the difference when they compare.
  const cell = m => (m ? `<b>${esc(fmtLength(m.value_mm, u))}</b><span class="tiny muted block">${esc(METHODS[m.method] || '')}${m.evidence === 'physical' ? ' · yours' : ' · listed'}</span>` : '<span class="tiny muted">–</span>');
  return `<section class="stack" aria-labelledby="ch">
    <h2 id="ch">Compare</h2>
    <div class="row wrap gap8"><button type="button" class="btn" data-action="compare-pick" data-id="${g.id}" data-testid="compare-pick">${svg(ICON.search)}${other ? `With ${esc(other.catalogue_id)} ${esc(other.name)}` : `Compare ${esc(g.catalogue_id)} with…`}</button>
      ${other ? `<button type="button" class="btn small" data-action="compare-clear" data-id="${g.id}">Clear</button>` : ''}</div>
    ${other ? `<div class="cmp-table" role="table" aria-label="${esc(g.catalogue_id)} against ${esc(other.catalogue_id)}" data-testid="compare-table">
      <div class="cmp-row head" role="row"><span role="columnheader"></span><span role="columnheader">${esc(g.catalogue_id)}</span><span role="columnheader">${esc(other.catalogue_id)}</span><span role="columnheader">Difference</span></div>
      ${rows.map(r => `<div class="cmp-row" role="row"><span role="rowheader">${esc(DIMENSIONS[r.dim] || r.dim)}</span><span role="cell">${cell(r.a)}</span><span role="cell">${cell(r.b)}</span>
        <span role="cell">${r.comparable ? `<b>${esc(fmtDelta(r.delta, u))}</b>` : `<span class="tiny muted">${esc(r.why)}</span>`}</span></div>`).join('')}</div>
      <p class="tiny muted">Difference is ${esc(g.catalogue_id)} minus ${esc(other.catalogue_id)}. Your own measurements are used over listed ones, and only readings taken the same way are compared.</p>` : ''}
  </section>`;
}
actions['compare-pick'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id), group = groupOf(g.category);
  const mine = new Set(A.repo.data.measurements.filter(m => !m.deleted).map(m => m.garment_id));
  const allowed = new Set(A.repo.data.garments.filter(x => x.id !== g.id && !x.deleted && groupOf(x.category) === group && mine.has(x.id)).map(x => x.id));
  openPicker({ title: `Compare ${g.catalogue_id} with`, multi: false, group, exclude: A.repo.data.garments.filter(x => !allowed.has(x.id)).map(x => x.id), wishlist: true,
    selected: A.compareWith[g.id] ? [A.compareWith[g.id]] : [], done: ids => { A.compareWith[g.id] = ids[0] || ''; render(); } });
};
actions['compare-clear'] = el => { A.compareWith[el.dataset.id] = ''; render(); };

function alterations(g) {
  const list = A.repo.data.alterations.filter(a => a.garment_id === g.id && !a.deleted);
  const u = unit();
  return `<section class="stack" aria-labelledby="ah">
    <h2 id="ah">Alterations</h2>
    ${list.length ? `<div class="panel list">${list.map(a => `<button type="button" class="tap" data-action="edit-alteration" data-id="${a.id}">
      <span class="grow"><b class="block">${esc(a.description)}</b><span class="tiny muted">${a.target_mm ? `Target ${esc(fmtLength(a.target_mm, u))}${a.original_mm ? ` from ${esc(fmtLength(a.original_mm, u))}` : ''}${a.method ? ` · ${esc(METHODS[a.method])}` : ''}` : 'No target length yet'}</span></span>
      <span class="pill ${a.status === 'done' || a.status === 'validated' ? 'good' : ''}">${esc(ALTERATION_STATUSES[a.status])}</span></button>`).join('')}</div>`
      : '<p class="small muted">No changes planned.</p>'}
    <button type="button" class="btn" data-action="add-alteration" data-id="${g.id}">${svg(ICON.scissors)} Plan an alteration</button>
  </section>`;
}

export function itemScreen(catalogueId) {
  const g = A.repo.garmentByCatalogueId(catalogueId);
  if (!g) return `<section class="panel empty"><h2>${esc(catalogueId)} isn’t in your closet</h2><a class="btn" href="#closet">Back to the closet</a></section>`;
  const gaps = gapsFor(g, ctx());
  return `<header class="topbar">
      ${backButton('#closet', 'Back to the closet')}
      <span class="grow label">${esc(g.catalogue_id)} · ${esc(PREFIXES[g.category])}</span>
      <button type="button" class="btn small" data-action="edit-garment" data-id="${g.id}">Edit</button>
      ${jumpBar(g)}
    </header>
    ${g.deleted && mergedInto(g) ? `<div class="notice note-row" data-testid="merged-notice"><span>${esc(g.catalogue_id)} was merged into ${esc(mergedInto(g))}. Its ID stays retired.</span><a class="btn small primary" href="#g-${esc(mergedInto(g))}">Go to ${esc(mergedInto(g))}</a></div>`
      : g.deleted ? `<div class="notice note-row"><span>This piece was deleted. Its ID stays reserved.</span><button type="button" class="btn small" data-action="restore-garment" data-id="${g.id}">Bring it back</button></div>` : ''}
    ${!g.deleted && g.status === 'arriving' ? `<div class="notice note-row" data-testid="arrived-prompt"><span>Has it arrived?</span><button type="button" class="btn small primary" data-action="mark-arrived" data-id="${g.id}">It’s here</button></div>` : ''}
    ${samePrompt(g)}
    ${photos(g)}
    <div class="stack tight">
      <h1 class="detail-title">${esc(g.name)}</h1>
      ${g.product_name && g.product_name !== g.name ? `<p class="small muted product-name" data-testid="product-name">${esc(g.product_name)}</p>` : ''}
      ${/^https?:\/\//i.test(g.product_url || '') ? `<a class="small product-link" href="${esc(g.product_url)}" target="_blank" rel="noopener noreferrer" data-testid="product-link">Product page on ${esc(hostName(g.product_url))}</a>` : ''}
      <div class="row wrap gap6"><span class="pill">${esc(STATUSES[g.status])}</span>${gaps.map(k => `<span class="pill warn">${esc(GAPS[k])}</span>`).join('')}</div>
      ${(g.tags || []).length ? `<div class="row wrap gap6" data-testid="item-tags">${g.tags.map(t => `<button type="button" class="chip small-chip vibe" data-action="closet-by-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
      ${g.status === 'owned' || g.status === 'arriving' || g.status === 'to_sell' ? wearLine(g) : ''}
      ${/unconfirm|to confirm|unsure|unknown|\?/i.test(g.verification || '') ? `<p class="small nudge">${esc(g.verification)}</p>` : ''}
    </div>
    ${wishPanel(g)}
    ${evidencePanel(g)}
    ${notNeeded(g)}
    <span class="jump-to" id="j-details"></span>${facts(g)}
    <span class="jump-to" id="j-looks"></span>${looksWith(g)}
    ${photoLinks(g)}
    <span class="jump-to" id="j-measurements"></span>${measurements(g)}
    ${wornNotes(g)}
    ${referenceSection(g)}
    ${comparison(g)}
    <span class="jump-to" id="j-alterations"></span>${alterations(g)}
    ${g.deleted ? '' : `<button type="button" class="btn" data-action="merge-open" data-id="${g.id}" data-testid="merge-button">Same piece as another entry? Merge</button>`}
    ${g.deleted ? '' : `<button type="button" class="btn danger" data-action="remove-garment" data-id="${g.id}">Delete ${esc(g.catalogue_id)}</button>
    <p class="tiny muted">Use Delete only for entries that were never real. For pieces you’ve sold or given away, change the status instead, so the history stays.</p>`}`;
}

actions.unit = el => { setUnit(el.dataset.u); render(); };
actions['add-measure'] = el => openMeasureForm({ garmentId: el.dataset.id, dimension: el.dataset.dim, evidence: el.dataset.evidence });
actions['edit-measure'] = el => openMeasureForm({ id: el.dataset.id });
actions['add-alteration'] = el => openAlterationForm({ garmentId: el.dataset.id });
actions['edit-alteration'] = el => openAlterationForm({ id: el.dataset.id });
actions['edit-garment'] = el => openGarmentForm({ id: el.dataset.id });
changes['compare-with'] = el => { A.compareWith[el.dataset.id] = el.value; render(); };
actions['remove-garment'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  send(A.repo.removeGarment(g.id));
  location.hash = '#closet';
  toast(`Deleted ${g.catalogue_id}`, () => send(A.repo.restoreGarment(g.id).then(() => { location.hash = `#g-${g.catalogue_id}`; })));
};
actions['restore-garment'] = el => send(A.repo.restoreGarment(el.dataset.id));

/* ---------- It's arrived ---------- */
actions['mark-arrived'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  send(A.repo.updateGarment(g.id, { status: 'owned' }));
  openChild({ kind: 'arrived' }, () => drawArrived(g.id), { id: g.id });
  toast(`${g.catalogue_id} moved to Owned`, () => { closeSheet(); send(A.repo.updateGarment(g.id, { status: 'arriving' })); });
};
function drawArrived(id) {
  const g = A.repo.data.garments.find(x => x.id === id);
  const off = new Set(g.not_needed || []);
  openSheet(`<div class="sheet">${sheetHead('It’s here')}
    <div class="sheet-body stack" data-testid="arrived-sheet">
      <p><b>${esc(g.catalogue_id)}</b> ${esc(g.name)} is in your closet now.</p>
      <p class="small muted">While it’s in your hands is the best time to measure it and check the label. Listed sizes and real pieces often differ.</p>
      ${off.has('measure') ? '' : `<button type="button" class="btn primary block" data-action="arrived-task" data-task="measure" data-id="${g.id}">Measure it</button>`}
      ${off.has('photo') ? '' : pickPhotos({ garmentId: g.id, view: 'fit', label: 'Add photos of me in it', cls: 'btn block' })}
      ${off.has('facts') ? '' : `<button type="button" class="btn block" data-action="arrived-task" data-task="facts" data-id="${g.id}">Check the label: size, materials, codes</button>`}
    </div>
    <div class="sheet-foot"><button type="button" class="btn block" data-action="sheet-back">Later</button></div>
  </div>`);
}
actions['arrived-task'] = el => startIntake(el.dataset.task, [el.dataset.id]);
registerSheet('arrived', () => drawArrived(A.form.id));
actions['link-add'] = el => openLinkAdd(el.dataset.id);

/* ---------- Wishlist: will it fit, try it, bought it ---------- */
function wishPanel(g) {
  if (g.deleted || g.status !== 'wishlist') return '';
  const u = unit();
  const refs = fitReferences(g, A.repo.data, wearStats(A.repo.data));
  const pick = refs.find(r => r.g.id === A.compareWith[`fit:${g.id}`]) || refs[0];
  const hasListed = A.repo.data.measurements.some(m => m.garment_id === g.id && !m.deleted);
  const fit = !hasListed
    ? `<p class="small muted">Add the shop’s size chart to see how it compares with what you own.</p><button type="button" class="btn small" data-action="size-chart" data-id="${g.id}">Add from the size chart</button>`
    : !pick ? '<p class="small muted">None of your pieces of this kind has a matching measurement yet. Measure one you like the fit of to compare.</p>'
    : `<label class="row gap8 small"><span>Against</span><select data-change="fit-with" data-id="${g.id}" aria-label="Compare with" data-testid="fit-with">${refs.map(r => `<option value="${r.g.id}" ${r.g.id === pick.g.id ? 'selected' : ''}>${esc(r.g.catalogue_id)} ${esc(r.g.name)}</option>`).join('')}</select></label>
      <div class="panel list" data-testid="fit-rows">${pick.rows.filter(r => r.comparable).map(r => `<div class="crow"><span class="grow">${esc(DIMENSIONS[r.dim] || r.dim)}</span><b>${esc(fitWords(r.dim, r.delta, u))}</b></div>`).join('')}</div>
      <p class="tiny muted">${esc(g.catalogue_id)} compared with ${esc(pick.g.catalogue_id)}${refs.length > 1 && pick === refs[0] ? ', the piece of this kind you can compare on most measurements' : ''}. Only readings taken the same way are compared${pick.rows.some(r => !r.comparable) ? `; ${pick.rows.filter(r => !r.comparable).length} more can’t be` : ''}.</p>`;
  return `<section class="panel pad stack" data-testid="wish-panel" aria-labelledby="wh">
    <h2 id="wh" class="label">On your wishlist</h2>
    <div class="row wrap gap8"><button type="button" class="btn primary" data-action="bought-open" data-id="${g.id}" data-testid="bought-open">Bought it</button>
      <button type="button" class="btn" data-action="wish-try" data-id="${g.id}" data-testid="wish-try">Try it in a look</button></div>
    <div class="stack tight"><span class="flabel">Will it fit?</span>${fit}</div>
  </section>`;
}
changes['fit-with'] = el => { A.compareWith[`fit:${el.dataset.id}`] = el.value; render(); };
actions['wish-try'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  openLookForm(null, { pieces: [g], name: `Trying ${g.name}`.slice(0, 80) });
};

function drawBought() {
  const f = A.form, g = A.repo.data.garments.find(x => x.id === f.id);
  const price = parseMoney(f.price);
  const bad = [f.price, f.shipping, f.duties, f.other].some(v => v.trim() && parseMoney(v) == null);
  const total = totalCost({ price_cents: price, shipping_cents: parseMoney(f.shipping), duties_cents: parseMoney(f.duties), other_costs_cents: parseMoney(f.other) });
  openSheet(`<div class="sheet">${sheetHead('Bought it')}
    <div class="sheet-body stack" data-testid="bought-sheet">
      <p><b>${esc(g.catalogue_id)}</b> ${esc(g.name)}</p>
      <label class="f"><span>Price</span><input id="boPrice" inputmode="decimal" placeholder="$" value="${esc(f.price)}" data-input="bo-field" data-change="bo-field" data-key="price"></label>
      <details class="cost-edit" ${f.shipping || f.duties || f.other ? 'open' : ''}><summary class="small">Shipping, duties and other costs</summary>
        <div class="grid3">${[['shipping', 'Shipping', 'boShip'], ['duties', 'Duties', 'boDuty'], ['other', 'Other', 'boOther']].map(([k, l, id]) => `<label class="f"><span>${l}</span><input id="${id}" inputmode="decimal" placeholder="$" value="${esc(f[k])}" data-input="bo-field" data-change="bo-field" data-key="${k}"></label>`).join('')}</div></details>
      ${bad ? '<p class="tiny nudge">Write amounts as numbers, like 240 or 239.50.</p>' : total != null ? `<p class="small" data-testid="bought-total">Total ${esc(fmtMoney(total))}</p>` : ''}
      <label class="f"><span>Bought from</span><input id="boFrom" maxlength="120" value="${esc(f.from)}" data-input="bo-field" data-key="from" placeholder="Shop or seller"></label>
    </div>
    <div class="sheet-foot"><div class="row gap8"><button type="button" class="btn grow" data-action="bought-save" data-here="1" ${bad ? 'disabled' : ''}>It’s already here</button>
      <button type="button" class="btn primary grow" data-action="bought-save" data-testid="bought-save" ${bad ? 'disabled' : ''}>On its way</button></div></div>
  </div>`);
}
registerSheet('bought', drawBought);
actions['bought-open'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  const v = c => (Number.isInteger(c) ? String(c / 100) : '');
  openChild({ kind: 'bought' }, drawBought, protect({ id: g.id, price: v(g.price_cents), shipping: v(g.shipping_cents), duties: v(g.duties_cents), other: v(g.other_costs_cents), from: g.bought_from || '' }));
};
inputs['bo-field'] = el => { A.form[el.dataset.key] = el.value; };
changes['bo-field'] = () => drawBought();
actions['bought-save'] = async el => {
  const f = A.form, g = A.repo.data.garments.find(x => x.id === f.id);
  const before = { status: g.status, price_cents: g.price_cents ?? null, shipping_cents: g.shipping_cents ?? null, duties_cents: g.duties_cents ?? null, other_costs_cents: g.other_costs_cents ?? null, bought_from: g.bought_from ?? null, year: g.year ?? null };
  const here = el.dataset.here === '1';
  const { fields } = boughtFields(g, { price_cents: parseMoney(f.price), extras: { shipping_cents: parseMoney(f.shipping), duties_cents: parseMoney(f.duties), other_costs_cents: parseMoney(f.other) }, bought_from: f.from, here, year: new Date().getFullYear() });
  if (!(await saveFromSheet(() => A.repo.updateGarment(g.id, fields)))) return;
  const undo = () => { closeSheet(); send(A.repo.updateGarment(g.id, Object.fromEntries(Object.keys(fields).map(k => [k, before[k]])))); };
  if (here) {
    // Straight to what to do while it's in hand.
    closeSheet();
    openChild({ kind: 'arrived' }, () => drawArrived(g.id), { id: g.id });
    toast(`${g.catalogue_id} is in your closet`, undo);
  } else {
    closeSheet();
    toast(`${g.catalogue_id} is on its way`, undo);
  }
};
actions['size-chart'] = el => startIntake('measure', [el.dataset.id], { evidence: 'listed', more: true });

/* ---------- Photos to review, right on the piece ---------- */
const STRIP = 12;
function reviewStrip(g, list) {
  if (!list.length) return '';
  const ids = list.map(a => a.id);
  loadPreviews(ids.slice(0, STRIP));
  return `<section class="stack tight" data-testid="review-section" aria-labelledby="rv-${g.id}">
    <div class="row between"><span class="flabel" id="rv-${g.id}">Photos to review <span class="tiny muted">${list.length}</span></span>
      <button type="button" class="btn small primary" data-action="fetch-all-photos" data-ids="${ids.join(',')}" data-testid="review-all">Review ${list.length === 1 ? 'it' : `all ${list.length}`}</button></div>
    <p class="tiny muted">Found at links, not saved yet. Tap one to look closer and pick the ones to keep.</p>
    <div class="review-strip" data-testid="review-strip">${list.slice(0, STRIP).map(a => `<button type="button" class="fr-tile-pic" data-action="review-open" data-id="${a.id}" data-ids="${ids.join(',')}" aria-label="Look at ${esc(a.ref_id || 'photo')}">${tilePic(a)}</button>`).join('')}
      ${list.length > STRIP ? `<button type="button" class="fr-tile-pic more-tile" data-action="fetch-all-photos" data-ids="${ids.join(',')}"><span class="small">+${list.length - STRIP}</span></button>` : ''}</div>
  </section>`;
}
actions['review-open'] = el => openFetchReview(el.dataset.ids.split(','), { big: el.dataset.id });
// Each preview shows on the page as it arrives (one redraw per frame at most).
let stripSoon = 0;
onPreview(id => {
  if (stripSoon || A.sheet || !document.querySelector(`[data-testid=review-strip] [data-id="${id}"]`)) return;
  stripSoon = requestAnimationFrame(() => { stripSoon = 0; render(); });
});

/* ---------- The big photo: swipe or use the arrows to go through the saved ones ---------- */
/** Saved photos of the piece in viewing order: the main one, then on me, shop, model and the rest. */
/** The big photo and the full-screen viewer follow the same order as the photo grid. */
function heroList(g) {
  return piecePhotoOrder(g.id, A.repo.data).map(x => x.a).filter(a => a.object_key);
}
const heroAt = {};
function hero(g) {
  const list = heroList(g), n = list.length;
  const i = Math.min(Math.max(heroAt[g.id] || 0, 0), Math.max(n - 1, 0));
  const a = list[i];
  if (!a) return '';
  const near = n > 1 ? [list[(i + 1) % n], list[(i - 1 + n) % n]].filter(x => x !== a) : [];
  return `<div class="hero" data-hero="${g.id}" data-testid="hero">
    <button type="button" class="pic-hero has-photo" data-action="hero-open" data-id="${a.id}" aria-label="Open ${esc(a.ref_id)}, photo ${i + 1} of ${n}">${photoImg(a.object_key, `${g.catalogue_id} ${g.name}: ${PHOTO_TYPES[a.type] || a.type}`)}</button>
    ${n > 1 ? `<button type="button" class="hero-arrow prev" data-action="hero-step" data-id="${g.id}" data-d="-1" aria-label="Previous photo">${svg('<path d="M15 5l-7 7 7 7"/>')}</button>
      <button type="button" class="hero-arrow next" data-action="hero-step" data-id="${g.id}" data-d="1" aria-label="Next photo">${svg('<path d="M9 5l7 7-7 7"/>')}</button>
      <span class="hero-count" data-testid="hero-count">${i + 1} / ${n}</span>
      <span class="hero-kind">${esc(PHOTO_TYPES[a.type] || a.type)}</span>` : ''}
    <span hidden>${near.map(x => photoImg(x.object_key, '')).join('')}</span>
  </div>`;
}
/** Moves the big photo without redrawing the page, so nothing else jumps. */
function heroStep(gid, d) {
  const g = A.repo.data.garments.find(x => x.id === gid), n = heroList(g).length;
  if (n < 2) return;
  heroAt[gid] = (((heroAt[gid] || 0) + d) % n + n) % n;
  const el = document.querySelector(`[data-hero="${gid}"]`);
  if (!el) return;
  el.outerHTML = hero(g);
  showPhotos(document.querySelector(`[data-hero="${gid}"]`));
}
actions['hero-step'] = el => heroStep(el.dataset.id, Number(el.dataset.d));
let swiped = false;
/** Full screen, starting at this photo, moving through all of the piece's saved photos. */
function viewPhotos(gid, assetId) {
  const g = A.repo.data.garments.find(x => x.id === gid), list = heroList(g);
  openLightbox(list, Math.max(0, list.findIndex(a => a.id === assetId)), { details: openPhoto, title: g.catalogue_id,
    extra: list.length > 1 ? { label: a => (isMainPhoto(g, a) ? '' : 'Make main photo'), run: a => makeMainPhoto(g, a, () => { render(); refreshLightbox(); }) } : null });
}
actions['hero-open'] = el => { if (swiped) { swiped = false; return; } viewPhotos(el.closest('[data-hero]').dataset.hero, el.dataset.id); };
actions['thumb-view'] = el => viewPhotos(el.dataset.g, el.dataset.id);
// Swipe: a sideways drag of 40px or more moves one photo; a tap still opens it.
let x0 = null, y0 = null;
document.addEventListener('pointerdown', e => { swiped = false; const h = e.target.closest?.('[data-hero]'); if (h && !e.target.closest('.hero-arrow')) { x0 = e.clientX; y0 = e.clientY; } else x0 = null; });
document.addEventListener('pointerup', e => {
  if (x0 == null) return;
  const h = e.target.closest?.('[data-hero]') || document.querySelector('[data-hero]');
  const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
  if (h && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped = true; heroStep(h.dataset.hero, dx < 0 ? 1 : -1); }
});
document.addEventListener('keydown', e => {
  if (A.sheet || lightboxOpen() || !['ArrowLeft', 'ArrowRight'].includes(e.key) || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const h = document.querySelector('[data-hero]');
  if (h) heroStep(h.dataset.hero, e.key === 'ArrowRight' ? 1 : -1);
});
