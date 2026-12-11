/**
 * The one way to choose pieces, used everywhere: search with everyday words, one row of kinds,
 * quick filters, and a grid of thumbnails to tick. Opens on top of the popup that asked, and hands
 * back the chosen pieces when you press the button.
 */
import { A, actions, inputs } from './state.js';
import { esc, svg, SHAPE, openSheet, openChild, sheetHead, sheetBack, registerSheet, today } from './dom.js';
import { GROUPS, groupOf, compareIds } from '../core/ids.js';
import { mainPhoto } from '../core/photos.js';
import { matchesQuery } from '../core/search.js';
import { tagSuggestions } from '../core/wear.js';
import { allTags } from '../core/tags.js';
import { photoImg, showPhotos } from './images.js';

const d = () => A.repo.data;
const LIVE_STATUSES = ['owned', 'arriving', 'to_sell'];

/**
 * opts: { title, group ('all' or a group key), multi, selected: [ids], exclude: [ids], quick (a quick
 *         filter to start on), allowNew (offer "a piece I don't own"), done(ids, newText) }
 */
export function openPicker(opts) {
  openChild({ kind: 'picker' }, draw, {
    picker: true, title: opts.title || 'Choose pieces', group: opts.group || 'all', multi: opts.multi !== false,
    chosen: new Set(opts.selected || []), exclude: new Set(opts.exclude || []), pinned: new Set(opts.pinned || []), pinnedLabel: opts.pinnedLabel || 'Suggested', allowNew: Boolean(opts.allowNew), wishlist: Boolean(opts.wishlist),
    q: '', quick: opts.quick || '', tag: '', newText: '', done: opts.done,
  });
}
registerSheet('picker', () => draw());

function candidates() {
  const f = A.form, recent = new Set(tagSuggestions(d(), today(), 40).map(g => g.id));
  const hasPhoto = g => Boolean(mainPhoto(g.id, d().garment_assets, d().assets));
  return d().garments
    .filter(g => !g.deleted && (LIVE_STATUSES.includes(g.status) || (f.wishlist && g.status === 'wishlist')) && !f.exclude.has(g.id))
    .filter(g => f.group === 'all' || groupOf(g.category) === f.group)
    .filter(g => matchesQuery(g, f.q))
    .filter(g => !f.tag || (g.tags || []).includes(f.tag))
    .filter(g => f.quick === 'recent' ? recent.has(g.id) : f.quick === 'owned' ? g.status === 'owned' : f.quick === 'photo' ? hasPhoto(g) : f.quick === 'pinned' ? f.pinned.has(g.id) : f.quick === 'to_add' ? g.photo_to_add : f.quick === 'chosen' ? f.chosen.has(g.id) : true)
    .sort((a, b) => (f.pinned.has(b.id) - f.pinned.has(a.id)) || (Boolean(b.photo_to_add) - Boolean(a.photo_to_add)) || (recent.has(b.id) - recent.has(a.id)) || compareIds(a.catalogue_id, b.catalogue_id));
}

function cell(g, on) {
  const m = mainPhoto(g.id, d().garment_assets, d().assets);
  return `<button type="button" class="pick-cell" data-action="picker-toggle" data-id="${g.id}" aria-pressed="${on}" aria-label="${esc(g.catalogue_id)} ${esc(g.name)}">
    <span class="pick-pic tone-${esc(groupOf(g.category))}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(g.category)])}${on ? '<span class="pick-tick" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : ''}${g.status === 'arriving' ? '<span class="pick-flag">Arriving</span>' : g.status === 'wishlist' ? '<span class="pick-flag">Wishlist</span>' : ''}</span>
    <span class="pick-name">${esc(g.name)}</span><span class="pick-meta">${esc([g.catalogue_id, g.colour].filter(Boolean).join(' · '))}</span></button>`;
}

/**
 * Chosen pieces, easy to read: a small picture, the name, and the ID with its colour. `remove(g)`
 * gives the attributes of the × button (leave it out for a list that can't change).
 */
/** extra(g): more controls for a piece, shown under its name (like which view a photo shows of it). */
export function chosenRow(pieces, remove = null, extra = null) {
  return `<div class="chosen-row">${pieces.map(g => {
    const m = mainPhoto(g.id, d().garment_assets, d().assets);
    return `<div class="chosen-piece" data-testid="chosen-piece"><span class="cp-pic tone-${esc(groupOf(g.category))}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(g.category)])}</span>
      <span class="cp-text"><b>${esc(g.name)}</b><span class="tiny muted">${esc([g.catalogue_id, g.colour].filter(Boolean).join(' · '))}</span>${extra ? extra(g) : ''}</span>
      ${remove ? `<button type="button" class="x" ${remove(g)} aria-label="Take ${esc(g.catalogue_id)} off">×</button>` : ''}</div>`;
  }).join('')}</div>`;
}

function draw() {
  const f = A.form, list = candidates(), n = f.chosen.size;
  const chip = (action, key, label, on) => `<button type="button" class="chip" data-action="${action}" data-key="${key}" aria-pressed="${on}">${esc(label)}</button>`;
  const label = n ? (f.multi ? `Use ${n} piece${n === 1 ? '' : 's'}` : `Use ${[...f.chosen].map(id => d().garments.find(g => g.id === id)?.catalogue_id).join('')}`) : 'Choose a piece';
  openSheet(`<div class="sheet picker">${sheetHead(f.title)}
    <div class="sheet-body">
      <label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input id="pickerSearch" type="search" placeholder="Search: black, loafer, TE-01…" value="${esc(f.q)}" data-input="picker-q" enterkeyhint="search" aria-label="Search pieces"></label>
      <div class="chips scroll" role="group" aria-label="Kind">${chip('picker-group', 'all', 'All', f.group === 'all')}${GROUPS.map(g => chip('picker-group', g.key, g.label, f.group === g.key)).join('')}</div>
      ${n ? `<div class="stack tight" data-testid="picker-chosen"><span class="flabel">Chosen <span class="tiny muted">${n}</span></span>${chosenRow([...f.chosen].map(id => d().garments.find(g => g.id === id)).filter(Boolean), g => `data-action="picker-toggle" data-id="${g.id}"`)}</div>` : ''}
      <div class="chips scroll" role="group" aria-label="Quick filters">${[...(f.pinned.size ? [['pinned', f.pinnedLabel]] : []), ...(d().garments.some(g => g.photo_to_add && !g.deleted) ? [['to_add', 'Photo of me to add']] : []), ['recent', 'Worn lately'], ['owned', 'Owned'], ['photo', 'Has a photo']].map(([k, l]) => chip('picker-quick', k, l, f.quick === k)).join('')}${allTags(d()).slice(0, 16).map(({ tag }) => chip('picker-tag', tag, tag, f.tag === tag)).join('')}</div>
      ${list.length ? `<div class="pick-grid" data-testid="picker-grid">${list.map(g => cell(g, f.chosen.has(g.id))).join('')}</div>`
        : `<p class="small muted">Nothing matches${f.q ? ` “${esc(f.q)}”` : ''}${f.group !== 'all' ? ` in ${esc(GROUPS.find(g => g.key === f.group)?.label)}` : ''}.</p>`}
      ${f.allowNew ? `<div class="panel pad stack tight"><span class="flabel">Or a piece you don’t own yet</span><div class="row gap8"><input id="pickerNew" class="grow" maxlength="100" value="${esc(f.newText)}" data-input="picker-new" placeholder="black leather loafer" aria-label="A piece you don’t own yet"><button type="button" class="btn small" data-action="picker-add-new">Add</button></div></div>` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="picker-done" ${n ? '' : 'disabled'}>${esc(label)}</button></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}

const keep = id => { const b = document.getElementById(id); if (b) { b.focus(); b.setSelectionRange?.(b.value.length, b.value.length); } };
inputs['picker-q'] = el => { A.form.q = el.value; draw(); keep('pickerSearch'); };
inputs['picker-new'] = el => { A.form.newText = el.value; };
actions['picker-group'] = el => { A.form.group = el.dataset.key; draw(); };
actions['picker-tag'] = el => { A.form.tag = A.form.tag === el.dataset.key ? '' : el.dataset.key; draw(); };
actions['picker-quick'] = el => { A.form.quick = A.form.quick === el.dataset.key ? '' : el.dataset.key; draw(); };
actions['picker-toggle'] = el => {
  const f = A.form, id = el.dataset.id;
  if (!f.multi) { f.chosen = new Set([id]); finish(); return; }
  if (f.chosen.has(id)) f.chosen.delete(id); else f.chosen.add(id);
  draw();
};
actions['picker-add-new'] = () => { const t = A.form.newText.trim(); if (t) finish(t); };
actions['picker-done'] = () => { if (A.form.chosen.size) finish(); };

function finish(newText = '') {
  const { done, chosen } = A.form, ids = [...chosen];
  sheetBack();
  done?.(newText ? [] : ids, newText);
}
