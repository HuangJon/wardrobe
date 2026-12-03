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
import { fetchable } from './photos.js';

const live = () => A.repo.data.garments.filter(g => !g.deleted);
export const ctx = () => ({ measurements: A.repo.data.measurements, links: A.repo.data.garment_assets.filter(l => !l.deleted), assets: A.repo.data.assets, requirePhoto: FEATURES.photos });

const matches = (g, q) => matchesQuery(g, q);
/** The photo filter's choices, in order: any photo, each kind, none yet, links waiting. */
const PHOTO_FILTERS = [['any', 'Any photo'], ...Object.entries(PHOTO_GROUPS).map(([k, v]) => [k, v.label]), ['none', 'No photo yet'], ['waiting', 'Photo links waiting']];
const photoFilter = (g, kind) => hasPhotoKind(photoGroups(g.id, A.repo.data), kind);

/** The next piece that still needs something, in catalogue order. */
export function nextToDo(data = ctx()) {
  return live().sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id)).map(g => ({ g, gaps: gapsFor(g, data) })).find(x => x.gaps.length) || null;
}

function progress(data) {
  const s = summary(live(), data);
  if (!s.total) return '';
  const pct = Math.round((s.complete / s.total) * 100);
  const next = nextToDo(data);
  return `<section class="panel pad stack progress" aria-label="Catalogue progress">
    <div class="row between"><span class="label">Catalogue</span><span class="small"><b>${s.complete}</b> of ${s.total} complete</span></div>
    <div class="track" role="img" aria-label="${pct}% complete"><div class="fill" style="width:${pct}%"></div></div>
    ${next ? `<button type="button" class="next-up" data-action="open-next">
        <span class="grow"><span class="tiny muted block">Next to do</span><b>${esc(next.g.catalogue_id)}</b> ${esc(next.g.name)} · <span class="muted">${esc(next.gaps.map(k => GAPS[k].replace('Needs ', '')).join(', '))}</span></span>${svg(ICON.next)}
      </button>` : '<p class="small">Everything you own is catalogued.</p>'}
    <button type="button" class="btn small" data-action="intake-open" data-testid="intake-open">Work through a list</button>
    ${FEATURES.photos ? '' : '<p class="tiny muted">Photos join this checklist when photo upload arrives.</p>'}
  </section>`;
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
  return `<a class="card" href="#g-${esc(g.catalogue_id)}" data-testid="card">
    <div class="card-pic tone-${esc(groupOf(g.category))}">${main ? photoImg(main.thumb_key, '') : svg(SHAPE[groupOf(g.category)])}<span class="card-id">${esc(g.catalogue_id)}</span></div>
    <div class="card-text"><b class="card-name">${esc(g.name)}</b><span class="tiny muted">${esc([g.brand, g.size_label, g.colour].filter(Boolean).join(' · '))}</span></div>
    ${badges ? `<div class="badges">${badges}</div>` : ''}
  </a>`;
}

export function closetScreen() {
  const data = ctx();
  const f = A.closet;
  const tab = STATUS_TABS.find(t => t.key === f.tab) || STATUS_TABS[0];
  const all = live();
  // Photos waiting at their links are a job to do, not a status: show them whichever tab they're in.
  const inTab = f.photo === 'waiting' ? all : all.filter(g => tab.statuses.includes(g.status));
  const withGaps = inTab.map(g => ({ g, gaps: gapsFor(g, data) }));
  const shown = withGaps
    .filter(({ g }) => f.group === 'all' || groupOf(g.category) === f.group)
    .filter(({ gaps }) => f.gap === 'all' || gaps.includes(f.gap))
    .filter(({ g }) => matches(g, f.q))
    .filter(({ g }) => !f.photo || photoFilter(g, f.photo))
    .filter(({ g }) => !f.tag || (g.tags || []).includes(f.tag))
    .sort((a, b) => compareIds(a.g.catalogue_id, b.g.catalogue_id));
  const gapCounts = Object.fromEntries(Object.keys(GAPS).map(k => [k, withGaps.filter(x => x.gaps.includes(k)).length]));
  const counted = all.filter(g => ['owned', 'arriving', 'to_sell'].includes(g.status)).length;

  return `<header class="screen-head">
      <div><span class="label">${counted} pieces</span><h1>Closet</h1></div>
    </header>
    ${backupDue() ? `<div class="notice note-row"><span>${lastBackup() ? 'It’s been over a month since your last full backup.' : 'No full backup yet. Save one now that your pieces are in.'}</span><a class="btn small" href="#settings">Back up</a></div>` : ''}
    ${progress(data)}
    ${wearBanner()}
    ${linksBanner()}
    <div class="seg" role="group" aria-label="Status">
      ${STATUS_TABS.map(t => `<button type="button" data-action="closet-tab" data-key="${t.key}" aria-pressed="${t.key === tab.key}">${t.label} <span class="count">${all.filter(g => t.statuses.includes(g.status)).length}</span></button>`).join('')}
    </div>
    ${all.length ? `    <label class="search">${svg(ICON.search)}<input id="closetSearch" type="search" placeholder="Search: pants, black, TE-01…" value="${esc(f.q)}" data-input="closet-q" enterkeyhint="search" aria-label="Search the closet"></label>
    <div class="chips scroll" role="group" aria-label="Kind">
      <button type="button" class="chip" data-action="closet-group" data-key="all" aria-pressed="${f.group === 'all'}">All</button>
      ${GROUPS.map(g => `<button type="button" class="chip" data-action="closet-group" data-key="${g.key}" aria-pressed="${f.group === g.key}">${g.label}</button>`).join('')}
    </div>
` : ''}
    ${(() => {
      // Only filters that would show something (or are on) appear, so an empty closet isn't a wall of zeros.
      const groups = new Map(inTab.map(g => [g.id, photoGroups(g.id, A.repo.data)]));
      const photo = PHOTO_FILTERS.map(([k, label]) => ({ k, label, n: inTab.filter(g => hasPhotoKind(groups.get(g.id), k)).length }));
      const vibes = allTags(A.repo.data).slice(0, 24).filter(({ tag, count }) => count || f.tag === tag);
      const needs = (tab.key === 'owned' || tab.key === 'arriving') ? Object.entries(GAPS).filter(([k]) => FEATURES.photos || k !== 'photo').filter(([k]) => gapCounts[k] || f.gap === k) : [];
      if (inTab.length < 2 && !f.photo && !f.tag && f.gap === 'all') return '';
      // Photos: always there once the closet has pieces, so it's findable even before any photo is in.
      return `<label class="photo-filter row gap8"><span class="small">Photos</span><select data-change="closet-photo-select" aria-label="Filter by photos" data-testid="photo-filter">
        <option value="">All pieces</option>${photo.map(x => `<option value="${x.k}" ${f.photo === x.k ? 'selected' : ''}>${esc(x.label)} (${x.n})</option>`).join('')}</select></label>
      ${vibes.length ? `<div class="chips scroll" role="group" aria-label="Vibes">
        ${vibes.map(({ tag, count }) => `<button type="button" class="chip small-chip vibe" data-action="closet-tag" data-key="${esc(tag)}" aria-pressed="${f.tag === tag}">${esc(tag)} <span class="count">${count}</span></button>`).join('')}
      </div>` : ''}
      ${needs.length ? `<div class="chips" role="group" aria-label="What it needs">${needs.map(([k, label]) => `<button type="button" class="chip small-chip" data-action="closet-gap" data-key="${k}" aria-pressed="${f.gap === k}">${esc(label)} <span class="count">${gapCounts[k]}</span></button>`).join('')}</div>` : ''}`;
    })()}
    ${shown.length ? `<div class="cards" data-testid="cards">${shown.map(x => card(x.g, x.gaps)).join('')}</div>`
      : `<section class="panel empty"><h2>${inTab.length ? 'Nothing matches' : `Nothing ${tab.key === 'past' ? 'in the past' : `in ${esc(tab.label)}`} yet`}</h2>
        <p class="muted">${inTab.length ? 'Try another filter.' : tab.key === 'owned' ? 'Add your first piece with the + below, or import your catalogue in Settings.' : 'Pieces show here when their status is ' + esc(tab.statuses.map(s => STATUSES[s]).join(' or ')) + '.'}</p>
        ${inTab.length ? '<button type="button" class="btn" data-action="closet-clear">Show everything</button>' : ''}
        ${!all.length ? '<button type="button" class="btn primary" data-action="open-import" data-kind="catalogue">Import my catalogue</button>' : ''}</section>`}`;
}

actions['closet-tab'] = el => { A.closet = { ...A.closet, tab: el.dataset.key, gap: 'all' }; render(); };
actions['closet-group'] = el => { A.closet.group = el.dataset.key; render(); };
actions['closet-gap'] = el => { A.closet.gap = A.closet.gap === el.dataset.key ? 'all' : el.dataset.key; render(); };
actions['closet-clear'] = () => { A.closet = { ...A.closet, group: 'all', gap: 'all', q: '', photo: '', tag: '' }; render(); };
actions['closet-photo'] = el => { A.closet.photo = A.closet.photo === el.dataset.key ? '' : el.dataset.key; render(); };
changes['closet-photo-select'] = el => { A.closet.photo = el.value; render(); };
actions['closet-tag'] = el => { A.closet.tag = A.closet.tag === el.dataset.key ? '' : el.dataset.key; render(); };
actions['closet-by-tag'] = el => { A.closet = { ...A.closet, tab: 'owned', group: 'all', gap: 'all', q: '', photo: '', tag: el.dataset.tag }; location.hash = '#closet'; };
actions['open-next'] = () => { const n = nextToDo(); if (n) location.hash = `#g-${n.g.catalogue_id}`; };
inputs['closet-q'] = el => { A.closet.q = el.value; render(); };

/** Photos waiting at their links, right where you'll see them: review them, or see which pieces they're for. */
function linksBanner() {
  const n = A.repo.data.assets.filter(fetchable).length;
  if (!n) return '';
  return `<div class="notice note-row" data-testid="links-banner"><span>${n} photo${n === 1 ? '' : 's'} waiting from links.<br><button type="button" class="linkish tiny" data-action="closet-waiting">Which pieces?</button></span>
    <button type="button" class="btn small primary" data-action="fetch-all-photos">Review</button></div>`;
}
actions['closet-waiting'] = () => { A.closet.photo = 'waiting'; render(); };
