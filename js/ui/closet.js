/** The Closet: every piece as a card, filtered by status, kind and what it still needs. */
import { A, actions, inputs, changes, render } from './state.js';
import { esc, svg, ICON, SHAPE } from './dom.js';
import { GROUPS, groupOf, compareIds } from '../core/ids.js';
import { gapsFor, summary, GAPS } from '../core/completeness.js';
import { STATUS_TABS, STATUSES, FEATURES } from '../config/app.js';
import { mainPhoto, photoGroups, hasPhotoKind, PHOTO_GROUPS } from '../core/photos.js';
import { photoImg } from './images.js';
import { backupDue, lastBackup } from './backup.js';
import { matchesQuery } from '../core/search.js';
import { allTags } from '../core/tags.js';
import { wearBanner } from './wear.js';
import { toTag } from '../core/wear.js';
import { activitySeen } from './prefs.js';
import { fetchable, pickPhotos } from './photos.js';
import { SORTS, sortPieces, brandList, brandKey, bulkWrites, bulkUndo } from '../core/closet.js';
import { wearStats } from '../core/wear.js';
import { closetSort, setClosetSort } from './prefs.js';
import { openSheet, openChild, sheetHead, closeSheet, toast, send, registerSheet } from './dom.js';

const live = () => A.repo.data.garments.filter(g => !g.deleted);
export const ctx = () => ({ measurements: A.repo.data.measurements, links: A.repo.data.garment_assets.filter(l => !l.deleted), assets: A.repo.data.assets, requirePhoto: FEATURES.photos });

const matches = (g, q) => matchesQuery(g, q);
/** The photo filter's choices, in order: any photo, each kind, none yet, none of me yet, links waiting, marked to add. */
const PHOTO_FILTERS = [['any', 'Any photo'], ...Object.entries(PHOTO_GROUPS).map(([k, v]) => [k, v.label]), ['none', 'No photo yet'], ['not_on_me', 'No photo of me yet'], ['waiting', 'Photos to review'], ['to_add', 'Photos of me to add']];
/** 'to_add' is a mark I set on the piece; the rest come from its photos. */
const photoFilter = (g, kind, groups) => (kind === 'to_add' ? Boolean(g.photo_to_add) : hasPhotoKind(groups || photoGroups(g.id, A.repo.data), kind));
/** Jobs, not statuses: these photo filters show pieces from every tab. */
const ACROSS_TABS = new Set(['waiting', 'to_add']);

/** The next piece that still needs something, in catalogue order. */
export function nextToDo(data = ctx()) {
  return live().sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id)).map(g => ({ g, gaps: gapsFor(g, data) })).find(x => x.gaps.length) || null;
}

/** One short panel: what needs you, how complete the catalogue is, and the next thing to do. */
function progress(data) {
  const s = summary(live(), data);
  if (!s.total) return '';
  const pct = Math.round((s.complete / s.total) * 100);
  const next = nextToDo(data);
  return `<div class="progress" aria-label="Catalogue progress">
    <div class="row between gap8"><span class="small"><b>${s.complete}</b> of ${s.total} complete</span><button type="button" class="btn small" data-action="intake-open" data-testid="intake-open">Work through a list</button></div>
    <div class="track thin" role="img" aria-label="${pct}% complete"><div class="fill" style="width:${pct}%"></div></div>
    ${next ? `<button type="button" class="next-up" data-action="open-next">
        <span class="grow"><span class="tiny muted">Next: </span><b>${esc(next.g.catalogue_id)}</b> ${esc(next.g.name)} <span class="muted">· ${esc(next.gaps.map(k => GAPS[k].replace('Needs ', '')).join(', '))}</span></span>${svg(ICON.next)}
      </button>` : '<p class="small">Everything you own is catalogued.</p>'}
  </div>`;
}

function card(g, gaps) {
  const main = mainPhoto(g.id, A.repo.data.garment_assets, A.repo.data.assets);
  const alts = A.repo.data.alterations.filter(a => a.garment_id === g.id && !a.deleted && (a.status === 'proposed' || a.status === 'scheduled'));
  const badges = [
    g.status === 'arriving' ? '<span class="pill">Arriving</span>' : '',
    g.status === 'to_sell' ? '<span class="pill">To sell</span>' : '',
    alts.length ? `<span class="pill accent">${svg(ICON.scissors)}${alts.length > 1 ? `${alts.length} alterations` : 'Alteration planned'}</span>` : '',
    ...gaps.slice(0, 2).map(k => `<span class="pill warn">${esc(GAPS[k])}</span>`),
    gaps.length > 2 ? `<span class="pill warn">+${gaps.length - 2}</span>` : '',
  ].join('');
  const sel = A.select;
  const open = sel ? `<button type="button" class="card pickable" data-action="closet-pick" data-id="${g.id}" aria-pressed="${sel.has(g.id)}" data-testid="card">` : `<a class="card" href="#g-${esc(g.catalogue_id)}" data-testid="card">`;
  return `${open}
    <div class="card-pic tone-${esc(groupOf(g.category))}">${main ? photoImg(main.thumb_key, '') : svg(SHAPE[groupOf(g.category)])}<span class="card-id">${esc(g.catalogue_id)}</span>${A.select ? `<span class="pick-box" aria-hidden="true">${A.select.has(g.id) ? svg('<path d="M5 12l5 5 9-10"/>') : ''}</span>` : ''}</div>
    <div class="card-text"><b class="card-name">${esc(g.name)}</b><span class="tiny muted">${esc([g.brand, g.size_label, g.colour].filter(Boolean).join(' · '))}</span></div>
    ${badges ? `<div class="badges">${badges}</div>` : ''}
  ${sel ? '</button>' : '</a>'}`;
}

export function closetScreen() {
  const data = ctx();
  const f = A.closet;
  const tab = STATUS_TABS.find(t => t.key === f.tab) || STATUS_TABS[0];
  const all = live();
  // Photos waiting at their links, and photos of me to add, are jobs to do, not statuses: show them whichever tab they're in.
  const inTab = ACROSS_TABS.has(f.photo) ? all : all.filter(g => tab.statuses.includes(g.status));
  const withGaps = inTab.map(g => ({ g, gaps: gapsFor(g, data) }));
  const shown = withGaps
    .filter(({ g }) => f.group === 'all' || groupOf(g.category) === f.group)
    .filter(({ gaps }) => f.gap === 'all' || gaps.includes(f.gap))
    .filter(({ g }) => matches(g, f.q))
    .filter(({ g }) => !f.photo || photoFilter(g, f.photo))
    .filter(({ g }) => !f.tag || (g.tags || []).includes(f.tag))
    .filter(({ g }) => !f.brand || brandKey(g) === f.brand);
  const sortKey = closetSort();
  const order = sortPieces(shown.map(x => x.g), sortKey, sortKey === 'worn' || sortKey === 'least' ? wearStats(A.repo.data) : undefined);
  const pos = new Map(order.map((g, i) => [g.id, i]));
  shown.sort((a, b) => pos.get(a.g.id) - pos.get(b.g.id));
  A.shownIds = shown.map(x => x.g.id);
  const gapCounts = Object.fromEntries(Object.keys(GAPS).map(k => [k, withGaps.filter(x => x.gaps.includes(k)).length]));
  const counted = all.filter(g => ['owned', 'arriving', 'to_sell'].includes(g.status)).length;

  return `<header class="screen-head">
      <div><span class="label">${counted} pieces</span><h1>Closet</h1></div>
      ${all.length ? `<button type="button" class="btn small" data-action="closet-select" data-testid="select-toggle">${A.select ? 'Done' : 'Select'}</button>` : ''}
    </header>
    ${todoPanel(all, data)}
    <div class="seg" role="group" aria-label="Status">
      ${STATUS_TABS.map(t => `<button type="button" data-action="closet-tab" data-key="${t.key}" aria-pressed="${t.key === tab.key}">${t.label} <span class="count">${all.filter(g => t.statuses.includes(g.status)).length}</span></button>`).join('')}
    </div>
    ${all.length ? `<div class="row gap8 search-row"><label class="search grow">${svg(ICON.search)}<input id="closetSearch" type="search" placeholder="Search: pants, black, TE-01…" value="${esc(f.q)}" data-input="closet-q" enterkeyhint="search" aria-label="Search the closet"></label>
      <button type="button" class="btn filter-btn ${activeFilters().length ? 'on' : ''}" data-action="closet-filters" data-testid="closet-filters" aria-label="Filter and sort${activeFilters().length ? `, ${activeFilters().length} on` : ''}">${svg('<path d="M4 6h16M7 12h10M10 18h4"/>')}<span>Filter</span>${activeFilters().length ? `<span class="count">${activeFilters().length}</span>` : ''}</button></div>
    <div class="chips scroll" role="group" aria-label="Kind">
      <button type="button" class="chip" data-action="closet-group" data-key="all" aria-pressed="${f.group === 'all'}">All</button>
      ${GROUPS.map(g => `<button type="button" class="chip" data-action="closet-group" data-key="${g.key}" aria-pressed="${f.group === g.key}">${g.label}</button>`).join('')}
    </div>
    ${activeFilters().length ? `<div class="chips scroll" role="group" aria-label="Filters on" data-testid="filters-on">${activeFilters().map(x => `<button type="button" class="chip small-chip on" data-action="closet-filter-off" data-key="${x.key}" aria-label="Turn off ${esc(x.label)}">${esc(x.label)} <span aria-hidden="true">×</span></button>`).join('')}</div>` : ''}
` : ''}
    ${f.photo === 'to_add' && shown.length ? `<div class="panel pad stack tight" data-testid="to-add-help"><p class="small">Tap a piece to add its photo. One photo with several of these in it?</p>
      <div class="row wrap gap8">${pickPhotos({ type: 'outfit', label: 'Add an outfit photo', cls: 'btn small' })}</div></div>` : ''}
    ${shown.length ? `<div class="cards" data-testid="cards">${shown.map(x => card(x.g, x.gaps)).join('')}</div>`
      : `<section class="panel empty"><h2>${inTab.length ? 'Nothing matches' : `Nothing ${tab.key === 'past' ? 'in the past' : `in ${esc(tab.label)}`} yet`}</h2>
        <p class="muted">${inTab.length ? 'Try another filter.' : tab.key === 'owned' ? 'Add your first piece with +, or import your catalogue in Studio.' : 'Pieces show here when their status is ' + esc(tab.statuses.map(s => STATUSES[s]).join(' or ')) + '.'}</p>
        ${inTab.length ? '<button type="button" class="btn" data-action="closet-clear">Show everything</button>' : ''}
        ${!all.length ? '<button type="button" class="btn primary" data-action="open-import" data-kind="catalogue">Import my catalogue</button>' : ''}</section>`}
    ${A.select ? selectBar(shown.length) : ''}`;
}

/** The filters that are on, as short labels with what turns each off. */
function activeFilters() {
  const f = A.closet, out = [];
  if (f.photo) out.push({ key: 'photo', label: [...PHOTO_FILTERS].find(([k]) => k === f.photo)?.[1] || f.photo });
  if (f.brand) out.push({ key: 'brand', label: brandList(live()).find(b => b.key === f.brand)?.label || f.brand });
  if (f.tag) out.push({ key: 'tag', label: f.tag });
  if (f.gap && f.gap !== 'all') out.push({ key: 'gap', label: GAPS[f.gap] || f.gap });
  if (closetSort() !== 'id') out.push({ key: 'sort', label: `Sorted: ${SORTS[closetSort()]}` });
  return out;
}
actions['closet-filter-off'] = el => { const k = el.dataset.key; if (k === 'sort') setClosetSort('id'); else A.closet[k] = k === 'gap' ? 'all' : ''; render(); };

/** Filter and sort: everything that narrows the list, in one popup. Changes show at once behind it. */
function drawFilters() {
  const f = A.closet, data = ctx(), all = live();
  const tab = STATUS_TABS.find(t => t.key === f.tab) || STATUS_TABS[0];
  const inTab = ACROSS_TABS.has(f.photo) ? all : all.filter(g => tab.statuses.includes(g.status));
  const groups = new Map(inTab.map(g => [g.id, photoGroups(g.id, A.repo.data)]));
  const photo = PHOTO_FILTERS.map(([k, label]) => ({ k, label, n: (ACROSS_TABS.has(k) ? all : inTab).filter(g => photoFilter(g, k, groups.get(g.id))).length }));
  const vibes = allTags(A.repo.data).slice(0, 24).filter(({ tag, count }) => count || f.tag === tag);
  const withGaps = inTab.map(g => ({ g, gaps: gapsFor(g, data) }));
  const gapCounts = Object.fromEntries(Object.keys(GAPS).map(k => [k, withGaps.filter(x => x.gaps.includes(k)).length]));
  const needs = (tab.key === 'owned' || tab.key === 'arriving') ? Object.entries(GAPS).filter(([k]) => FEATURES.photos || k !== 'photo').filter(([k]) => gapCounts[k] || f.gap === k) : [];
  const brands = brandList(inTab), sortKey = closetSort();
  const review = all.filter(g => hasPhotoKind(photoGroups(g.id, A.repo.data), 'waiting')).length, toAdd = all.filter(g => g.photo_to_add).length;
  const n = A.shownIds?.length ?? 0;
  openSheet(`<div class="sheet">${sheetHead('Filter and sort')}
    <div class="sheet-body stack" data-testid="filter-sheet">
      ${review || toAdd ? `<div class="chips wrap" role="group" aria-label="Photo jobs">
        ${review || f.photo === 'waiting' ? `<button type="button" class="chip small-chip" data-action="closet-photo" data-key="waiting" aria-pressed="${f.photo === 'waiting'}" data-testid="review-chip">Photos to review <span class="count">${review}</span></button>` : ''}
        ${toAdd || f.photo === 'to_add' ? `<button type="button" class="chip small-chip" data-action="closet-photo" data-key="to_add" aria-pressed="${f.photo === 'to_add'}" data-testid="to-add-chip">Photos of me to add <span class="count">${toAdd}</span></button>` : ''}</div>` : ''}
      <div class="closet-selects">
        <label class="photo-filter"><span class="tiny muted">Photos</span><select data-change="closet-photo-select" aria-label="Filter by photos" data-testid="photo-filter">
        <option value="">All pieces</option>${photo.map(x => `<option value="${x.k}" ${f.photo === x.k ? 'selected' : ''}>${esc(x.label)} (${x.n})</option>`).join('')}</select></label>
        <label class="photo-filter"><span class="tiny muted">Brand</span><select data-change="closet-brand" aria-label="Filter by brand" data-testid="brand-filter">
        <option value="">All brands</option>${brands.map(b => `<option value="${esc(b.key)}" ${f.brand === b.key ? 'selected' : ''}>${esc(b.label)} (${b.count})</option>`).join('')}
        ${f.brand && !brands.some(b => b.key === f.brand) ? `<option value="${esc(f.brand)}" selected>${esc(f.brand)} (0)</option>` : ''}</select></label>
        <label class="photo-filter span2"><span class="tiny muted">Sort</span><select data-change="closet-sort" aria-label="Sort the closet" data-testid="sort">
        ${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${sortKey === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      </div>
      ${needs.length ? `<div class="stack tight"><span class="flabel">Still needs</span><div class="chips wrap" role="group" aria-label="What it needs">${needs.map(([k, label]) => `<button type="button" class="chip small-chip" data-action="closet-gap" data-key="${k}" aria-pressed="${f.gap === k}">${esc(label)} <span class="count">${gapCounts[k]}</span></button>`).join('')}</div></div>` : ''}
      ${vibes.length ? `<div class="stack tight"><span class="flabel">Vibes</span><div class="chips wrap" role="group" aria-label="Vibes">
        ${vibes.map(({ tag, count }) => `<button type="button" class="chip small-chip vibe" data-action="closet-tag" data-key="${esc(tag)}" aria-pressed="${f.tag === tag}">${esc(tag)} <span class="count">${count}</span></button>`).join('')}</div></div>` : ''}
    </div>
    <div class="sheet-foot row gap8">${activeFilters().length ? '<button type="button" class="btn" data-action="closet-clear-filters">Clear all</button>' : ''}<button type="button" class="btn primary grow" data-action="sheet-back" data-testid="filter-done">Show ${n} piece${n === 1 ? '' : 's'}</button></div>
  </div>`);
}
registerSheet('closet-filter', drawFilters);
actions['closet-filters'] = () => openChild({ kind: 'closet-filter' }, drawFilters, {});
actions['closet-clear-filters'] = () => { A.closet = { ...A.closet, gap: 'all', photo: '', tag: '', brand: '' }; setClosetSort('id'); refilter(); };
/** The list redraws behind the popup; the popup redraws to show the new counts. */
const refilter = () => { render(); if (A.sheet?.kind === 'closet-filter') drawFilters(); };

actions['closet-tab'] = el => { A.closet = { ...A.closet, tab: el.dataset.key, gap: 'all' }; render(); };
actions['closet-group'] = el => { A.closet.group = el.dataset.key; render(); };
actions['closet-gap'] = el => { A.closet.gap = A.closet.gap === el.dataset.key ? 'all' : el.dataset.key; refilter(); };
actions['closet-clear'] = () => { A.closet = { ...A.closet, group: 'all', gap: 'all', q: '', photo: '', tag: '', brand: '' }; render(); };
changes['closet-brand'] = el => { A.closet.brand = el.value; refilter(); };
changes['closet-sort'] = el => { setClosetSort(el.value); refilter(); };
actions['closet-photo'] = el => { A.closet.photo = A.closet.photo === el.dataset.key ? '' : el.dataset.key; refilter(); };
changes['closet-photo-select'] = el => { A.closet.photo = el.value; refilter(); };
actions['closet-tag'] = el => { A.closet.tag = A.closet.tag === el.dataset.key ? '' : el.dataset.key; refilter(); };
actions['closet-by-tag'] = el => { A.closet = { ...A.closet, tab: 'owned', group: 'all', gap: 'all', q: '', photo: '', brand: '', tag: el.dataset.tag }; location.hash = '#closet'; };
actions['open-next'] = () => { const n = nextToDo(); if (n) location.hash = `#g-${n.g.catalogue_id}`; };
inputs['closet-q'] = el => { A.closet.q = el.value; render(); };

/**
 * Needs you: everything waiting on you, in one list, each with the button that deals with it.
 * Gone when you're caught up.
 */
function needsYou(all) {
  const d = A.repo.data, items = [];
  if (backupDue()) items.push({ key: 'backup', text: lastBackup() ? 'Over a month since your last full backup' : 'No full backup yet', button: '<a class="btn small" href="#settings">Back up</a>' });
  const review = d.assets.filter(fetchable).length;
  if (review) items.push({ key: 'review', text: `${review} photo${review === 1 ? '' : 's'} to review <button type="button" class="linkish tiny" data-action="closet-waiting">Which pieces?</button>`, button: '<button type="button" class="btn small primary" data-action="fetch-all-photos">Review</button>' });
  const tag = toTag(d).length;
  if (tag) items.push({ key: 'tag', text: `${tag} outfit photo${tag === 1 ? '' : 's'} to tag`, button: '<button type="button" class="btn small" data-action="open-to-tag">Tag</button>' });
  const data = ctx();
  const confirm = all.filter(g => ['owned', 'arriving', 'to_sell'].includes(g.status) && gapsFor(g, data).includes('confirm')).length;
  if (confirm) items.push({ key: 'confirm', text: `${confirm} piece${confirm === 1 ? '' : 's'} to confirm`, button: '<button type="button" class="btn small" data-action="needs-confirm">Show</button>' });
  const toAdd = all.filter(g => g.photo_to_add).length;
  if (toAdd) items.push({ key: 'to-add', text: `${toAdd} piece${toAdd === 1 ? '' : 's'} with a photo of me to add`, button: '<button type="button" class="btn small" data-action="closet-to-add">Show</button>' });
  const seen = activitySeen();
  const fresh = (d.activity || []).filter(a => !a.deleted && !a.undone && String(a.created_at || '') > seen).length;
  if (fresh) items.push({ key: 'claude', text: `${fresh} new change${fresh === 1 ? '' : 's'} from Claude`, button: '<a class="btn small" href="#settings" data-testid="needs-claude">See</a>' });
  return items.map(x => `<div class="needs-row" data-testid="needs-${x.key}"><span class="small grow">${x.text}</span>${x.button}</div>`).join('');
}
/** Needs you, the catalogue's progress and the wear log, in one panel instead of three. */
function todoPanel(all, data) {
  const rows = needsYou(all), prog = progress(data), wear = wearBanner();
  if (!rows && !prog && !wear) return '';
  return `<section class="panel pad stack tight todo" data-testid="todo" aria-label="To do">
    ${rows ? `<div class="needs" data-testid="needs-you"><h2 class="label">Needs you</h2>${rows}</div>` : ''}
    ${prog}${wear}
  </section>`;
}
actions['needs-confirm'] = () => { A.closet = { ...A.closet, tab: 'owned', group: 'all', gap: 'confirm', q: '', photo: '', tag: '', brand: '' }; render(); };
actions['closet-waiting'] = () => { A.closet.photo = 'waiting'; render(); };
actions['closet-to-add'] = () => { A.closet = { ...A.closet, group: 'all', gap: 'all', q: '', photo: 'to_add', tag: '', brand: '' }; render(); };

/* ---------- Select several and change them at once ---------- */
function selectBar(shownCount) {
  const n = A.select.size;
  const all = n && A.shownIds.every(id => A.select.has(id));
  return `<div class="select-bar" data-testid="select-bar">
    <span class="small"><b>${n}</b> selected</span>
    <button type="button" class="btn small" data-action="closet-pick-all" ${shownCount ? '' : 'disabled'}>${all ? 'Clear' : `All ${shownCount} shown`}</button>
    <button type="button" class="btn small primary" data-action="bulk-open" ${n ? '' : 'disabled'} data-testid="bulk-open">Change ${n || ''}</button>
  </div>`;
}
actions['closet-select'] = () => { A.select = A.select ? null : new Set(); render(); };
actions['closet-pick'] = el => { const id = el.dataset.id; A.select.has(id) ? A.select.delete(id) : A.select.add(id); render(); };
actions['closet-pick-all'] = () => {
  const all = A.shownIds.length && A.shownIds.every(id => A.select.has(id));
  A.select = all ? new Set() : new Set([...A.select, ...A.shownIds]);
  render();
};

function drawBulk() {
  const f = A.form, n = f.ids.length;
  const pieces = f.ids.map(id => A.repo.data.garments.find(g => g.id === id)).filter(Boolean);
  const r = bulkWrites(A.repo.data.garments, f.ids, f.change);
  const tagsOn = [...new Set(pieces.flatMap(g => g.tags || []))].sort();
  openSheet(`<div class="sheet">${sheetHead(`Change ${n} piece${n === 1 ? '' : 's'}`)}
    <div class="sheet-body stack" data-testid="bulk-sheet">
      <p class="tiny muted">${esc(pieces.map(g => g.catalogue_id).join(', '))}</p>
      <label class="field"><span>Status</span><select id="bulkStatus" data-change="bulk-field" data-key="status" data-testid="bulk-status">
        <option value="">Leave as it is</option>${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${f.change.status === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="field"><span>Add a vibe</span><input id="bulkAdd" list="bulkVibes" value="${esc(f.change.addTag || '')}" data-input="bulk-field" data-key="addTag" placeholder="e.g. quiet tailoring" autocomplete="off" enterkeyhint="done" data-testid="bulk-add-tag">
        <datalist id="bulkVibes">${allTags(A.repo.data).map(t => `<option value="${esc(t.tag)}">`).join('')}</datalist></label>
      ${tagsOn.length ? `<label class="field"><span>Take a vibe off</span><select id="bulkRemove" data-change="bulk-field" data-key="removeTag">
        <option value="">None</option>${tagsOn.map(t => `<option value="${esc(t)}" ${f.change.removeTag === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>Photo of me to add</span><select id="bulkToAdd" data-change="bulk-field" data-key="photoToAdd" data-testid="bulk-to-add">
        <option value="">Leave as it is</option><option value="yes" ${f.change.photoToAdd === 'yes' ? 'selected' : ''}>Mark: I have one to add</option><option value="no" ${f.change.photoToAdd === 'no' ? 'selected' : ''}>Take the mark off</option></select></label>
      <label class="field"><span>Season</span><input id="bulkSeason" value="${esc(f.change.season || '')}" data-input="bulk-field" data-key="season" placeholder="Leave as it is, or e.g. 26FW" autocomplete="off" maxlength="20" enterkeyhint="done"></label>
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary block" data-action="bulk-save" data-testid="bulk-save" ${r.changed ? '' : 'disabled'}>${r.changed ? `Change ${r.changed} piece${r.changed === 1 ? '' : 's'}` : 'Pick a change first'}</button></div>
  </div>`);
}
actions['bulk-open'] = () => openChild({ kind: 'bulk' }, drawBulk, { ids: [...A.select], change: {} });
changes['bulk-field'] = el => { A.form.change[el.dataset.key] = el.value; drawBulk(); };
// Typing doesn't redraw (that would move the cursor); the button catches up when the box is left.
inputs['bulk-field'] = el => {
  A.form.change[el.dataset.key] = el.value;
  const r = bulkWrites(A.repo.data.garments, A.form.ids, A.form.change), b = document.querySelector('[data-action=bulk-save]');
  if (b) { b.disabled = !r.changed; b.textContent = r.changed ? `Change ${r.changed} piece${r.changed === 1 ? '' : 's'}` : 'Pick a change first'; }
};
actions['bulk-save'] = () => {
  const r = bulkWrites(A.repo.data.garments, A.form.ids, A.form.change);
  if (!r.changed) return;
  closeSheet();
  A.select = null;
  send(A.repo.apply(r.writes));
  toast(`Changed ${r.changed} piece${r.changed === 1 ? '' : 's'}`, () => send(A.repo.apply(bulkUndo(r.undo, A.repo.data.garments))));
};
registerSheet('bulk', drawBulk);
