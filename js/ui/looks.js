/** The lookbook: outfits as cards; each look's pieces by layer, how they're worn, scores and wears. */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, SHAPE, openSheet, openChild, sheetHead, closeSheet, failed, toast, today, fmtDate, send, registerSheet, backButton, protect, saveFromSheet } from './dom.js';
import { openPicker } from './picker.js';
import { openStudyOfLook } from './focused.js';
import { compareIds, uuid, groupOf } from '../core/ids.js';
import { mainPhoto } from '../core/photos.js';
import { fmtLength } from '../core/units.js';
import { nextLookId } from '../core/handoff.js';
import { LOOK_STATUS, isStudyIdea, ROLE_NAMES, ROLE_ORDER, lookPieces, lookReadiness, howWorn, newLookWrites, roleFor } from '../core/looks.js';
import { wearWrites } from '../core/wear.js';
import { cleanTags, allTags, sameTags } from '../core/tags.js';
import { unit } from './prefs.js';
import { photoImg, showPhotos } from './images.js';
import { matchLooks, lookPhotos, looksWith, isExtra, coreOf, tagsOn, tagPoint, swapCandidates, swapPlan } from '../core/look-match.js';
import { openLightbox } from './lightbox.js';
import { ARRANGE } from './arrange.js';
import { pickPhotos, openPhoto } from './photos.js';
import { chosenRow } from './picker.js';
import { readings, DIMENSIONS } from '../core/measure.js';

const d = () => A.repo.data;
const live = () => d().outfits.filter(o => !o.deleted);
const STATE_PILL = { owned: '', arriving: '<span class="pill">Arriving</span>', wishlist: '<span class="pill accent">Wishlist</span>', new: '<span class="pill accent">Not owned</span>', gone: '<span class="pill warn">No longer here</span>' };

/** The best picture of a look: its cover, a day it was worn, a photo of it, a render; else its pieces. */
function lookPicture(o) {
  const first = lookPhotos(o, d())[0];
  if (first) return { kind: first.kind === 'render' ? 'render' : 'worn', a: first.a };
  return { kind: 'pieces', pieces: lookPieces(o, d()).filter(x => !x.g || !isExtra(x.g)).slice(0, 4) };
}
export function pictureHtml(o, big = false) {
  const p = lookPicture(o);
  if (p.kind !== 'pieces') return `<div class="look-pic">${photoImg(big ? p.a.object_key : p.a.thumb_key, `${o.name}`)}<span class="look-tag">${p.kind === 'render' ? 'Render' : 'Worn'}</span></div>`;
  return `<div class="look-pic mosaic n${p.pieces.length}${big ? ' big' : ''}">${p.pieces.map(x => {
    const m = x.g && mainPhoto(x.g.id, d().garment_assets, d().assets);
    return `<span class="tone-${x.g ? esc(groupOf(x.g.category)) : 'acc'}">${m ? photoImg(m.thumb_key, '') : x.g ? svg(SHAPE[groupOf(x.g.category)]) : `<span class="tiny new-name">${esc(x.item.aspirational)}</span>`}</span>`;
  }).join('')}</div>`;
}

export function lookbookScreen() {
  const f = A.looks ||= { status: 'all', tag: '', shelf: 'mine' };
  f.shelf ||= 'mine';
  const all = live().sort((a, b) => compareIds(b.look_id, a.look_id));
  const ideas = all.filter(isStudyIdea), mine = all.filter(o => !isStudyIdea(o));
  // Shown shelf: your choice, else whichever has looks in it.
  const shelf = !ideas.length ? 'mine' : f.chosen ? f.shelf : mine.length ? 'mine' : 'ideas';
  const pool = shelf === 'ideas' ? ideas : mine;
  const withPieces = looksWith(d(), f.pieces || []);
  const lastWorn = new Map(), timesWorn = new Map();
  for (const e of d().wear_events.filter(x => !x.deleted && x.outfit_id)) { timesWorn.set(e.outfit_id, (timesWorn.get(e.outfit_id) || 0) + 1); if ((lastWorn.get(e.outfit_id) || '') < e.worn_on) lastWorn.set(e.outfit_id, e.worn_on); }
  const shown = pool.filter(o => (shelf === 'ideas' || f.status === 'all' || o.status === f.status) && (!f.tag || (o.tags || []).includes(f.tag))
    && (!withPieces || withPieces.has(o.id)) && (!f.season || o.season === f.season) && (!f.occasion || o.occasion === f.occasion));
  const sort = f.sort || 'new';
  if (sort === 'recent') shown.sort((a, b) => (lastWorn.get(b.id) || '').localeCompare(lastWorn.get(a.id) || '') || compareIds(b.look_id, a.look_id));
  else if (sort === 'most') shown.sort((a, b) => (timesWorn.get(b.id) || 0) - (timesWorn.get(a.id) || 0) || compareIds(b.look_id, a.look_id));
  const seasons = [...new Set(pool.map(o => o.season).filter(Boolean))].sort(), occasions = [...new Set(pool.map(o => o.occasion).filter(Boolean))].sort();
  const chosenPieces = (f.pieces || []).map(id => d().garments.find(g => g.id === id)).filter(Boolean);
  const filterBar = pool.length ? `<div class="stack tight look-filters">
      <div class="row wrap gap8"><button type="button" class="btn small" data-action="looks-pieces" data-testid="looks-pieces">${svg(ICON.search)}${chosenPieces.length ? 'Change pieces' : 'Looks with…'}</button>
        <label class="photo-filter inline"><select data-change="looks-sort" aria-label="Sort looks" data-testid="looks-sort"><option value="new" ${sort === 'new' ? 'selected' : ''}>Newest look</option><option value="recent" ${sort === 'recent' ? 'selected' : ''}>Worn most recently</option><option value="most" ${sort === 'most' ? 'selected' : ''}>Worn most</option></select></label></div>
      ${chosenPieces.length ? `<div data-testid="looks-pieces-chosen"><span class="tiny muted">Looks with all of:</span>${chosenRow(chosenPieces, g => `data-action="looks-piece-off" data-id="${g.id}"`)}</div>` : ''}
      ${seasons.length || occasions.length ? `<div class="chips scroll" role="group" aria-label="Season and occasion">${seasons.map(x => `<button type="button" class="chip small-chip" data-action="looks-season" data-key="${esc(x)}" aria-pressed="${f.season === x}">${esc(x)}</button>`).join('')}${occasions.map(x => `<button type="button" class="chip small-chip" data-action="looks-occasion" data-key="${esc(x)}" aria-pressed="${f.occasion === x}">${esc(x)}</button>`).join('')}</div>` : ''}
    </div>` : '';
  const lookTags = allTags({ outfits: pool });
  const statusChips = shelf === 'mine' && mine.length ? `<div class="chips scroll" role="group" aria-label="How far along">
      <button type="button" class="chip small-chip" data-action="looks-status" data-key="all" aria-pressed="${f.status === 'all'}">All <span class="count">${mine.length}</span></button>
      ${Object.entries(LOOK_STATUS).map(([k, v]) => [k, v, mine.filter(o => o.status === k).length]).filter(([k, , n]) => n || f.status === k).map(([k, v, n]) => `<button type="button" class="chip small-chip" data-action="looks-status" data-key="${k}" aria-pressed="${f.status === k}">${v} <span class="count">${n}</span></button>`).join('')}</div>` : '';
  return `<header class="screen-head row between"><div><span class="label">${mine.length} look${mine.length === 1 ? '' : 's'}${ideas.length ? ` · ${ideas.length} idea${ideas.length === 1 ? '' : 's'}` : ''}</span><h1>Lookbook</h1></div>
      <button type="button" class="btn small" data-action="new-look">${svg(ICON.plus)} New look</button></header>
    ${ideas.length ? `<div class="seg" role="group" aria-label="Whose looks">
      <button type="button" data-action="looks-shelf" data-key="mine" aria-pressed="${shelf === 'mine'}">My looks <span class="count">${mine.length}</span></button>
      <button type="button" data-action="looks-shelf" data-key="ideas" aria-pressed="${shelf === 'ideas'}">Study ideas <span class="count">${ideas.length}</span></button></div>` : ''}
    ${shelf === 'ideas' ? '<p class="small muted">Suggested by ChatGPT or Claude in your studies. Open one and tap “I’ll try this” to move it to My looks.</p>' : statusChips}
    ${filterBar}
    ${lookTags.length ? `<div class="chips scroll" role="group" aria-label="Vibes">${lookTags.map(({ tag, count }) => `<button type="button" class="chip small-chip vibe" data-action="looks-tag" data-key="${esc(tag)}" aria-pressed="${f.tag === tag}">${esc(tag)} <span class="count">${count}</span></button>`).join('')}</div>` : ''}
    ${shown.length ? `<div class="cards" data-testid="looks">${shown.map(o => {
      const r = lookReadiness(lookPieces(o, d()));
      return `<a class="card" href="#look-${esc(o.look_id)}" data-testid="look-card">${pictureHtml(o)}
        <div class="card-text"><b class="card-name">${esc(o.name)}</b><span class="tiny muted">${esc(o.look_id)} · ${esc(shelf === 'ideas' ? fromStudy(o) : timesWorn.get(o.id) ? `worn ${timesWorn.get(o.id)}×` : LOOK_STATUS[o.status])}${o.variant_of ? ' · variation' : ''}</span></div>
        ${r.blockers.length ? `<div class="badges">${r.blockers.map(b => `<span class="pill">${esc(b)}</span>`).join('')}</div>` : ''}</a>`;
    }).join('')}</div>`
      : `<section class="panel empty"><h2>${pool.length ? 'Nothing here' : 'No looks yet'}</h2><p class="muted">${pool.length ? 'Try another filter.' : ideas.length ? 'Your own looks go here. Make one with “New look”, or move a study idea here with “I’ll try this”.' : 'Make one from pieces you own with “New look”. Ideas from studies get their own shelf.'}</p></section>`}`;
}
/** "From ST-20261202-01", the study a suggested look came from. */
function fromStudy(o) {
  const h = d().handoffs.find(x => x.id === o.handoff_id);
  const st = h?.study_id && d().studies.find(x => x.id === h.study_id);
  return st ? `from ${st.study_code}` : 'from a study';
}
actions['looks-shelf'] = el => { A.looks.shelf = el.dataset.key; A.looks.chosen = true; A.looks.status = 'all'; A.looks.tag = ''; render(); };
actions['looks-pieces'] = () => openPicker({ title: 'Looks with these pieces', selected: A.looks.pieces || [], wishlist: true, done: ids => { A.looks.pieces = ids; closeSheet(); render(); } });
actions['looks-piece-off'] = el => { A.looks.pieces = (A.looks.pieces || []).filter(id => id !== el.dataset.id); render(); };
actions['looks-season'] = el => { A.looks.season = A.looks.season === el.dataset.key ? '' : el.dataset.key; render(); };
actions['looks-occasion'] = el => { A.looks.occasion = A.looks.occasion === el.dataset.key ? '' : el.dataset.key; render(); };
changes['looks-sort'] = el => { A.looks.sort = el.value; render(); };
actions['looks-status'] = el => { A.looks.status = el.dataset.key; render(); };
actions['looks-tag'] = el => { A.looks.tag = A.looks.tag === el.dataset.key ? '' : el.dataset.key; render(); };
actions['looks-by-tag'] = el => { const o = d().outfits.find(x => x.look_id === location.hash.slice(6)); A.looks = { status: 'all', tag: el.dataset.tag, shelf: o && isStudyIdea(o) ? 'ideas' : 'mine', chosen: true, sort: A.looks?.sort || 'new' }; location.hash = '#looks'; };

const SCORES = [['aesthetic', 'How it looks'], ['physical_fit', 'How it really fits']];
/** Which photo of the look is showing, per look, while you're on it. */
const shownPhoto = new Map();
/** A short "different shoes" / "TE-04 instead of TE-01" for a variation. */
function diffWords(added, removed) {
  const g = id => d().garments.find(x => x.id === id);
  const kind = id => ({ FW: 'shoes', TR: 'bottoms', DN: 'bottoms', CG: 'bottoms', SO: 'bottoms' }[g(id)?.category] || 'piece');
  const name = id => g(id)?.name || 'a piece';
  if (added.length === 1 && removed.length === 1) return kind(added[0]) === kind(removed[0]) && kind(added[0]) !== 'piece' ? `different ${kind(added[0])}` : `${name(added[0])} instead of ${name(removed[0])}`;
  if (added.length) return `with ${name(added[0])} added`;
  return `without ${name(removed[0])}`;
}
function variationNote(o) {
  const base = o.variant_of && live().find(x => x.id === o.variant_of);
  const kids = live().filter(x => x.variant_of === o.id);
  if (!base && !kids.length) return '';
  const core = lookCoreIds(o);
  const vs = x => { const c = lookCoreIds(x); return diffWords(core.filter(id => !c.includes(id)), c.filter(id => !core.includes(id))); };
  return `<div class="stack tight" data-testid="look-variations">${base ? `<p class="small">A variation of <a href="#look-${esc(base.look_id)}">${esc(base.look_id)} ${esc(base.name)}</a>: ${esc(vs(base))}.</p>` : ''}
    ${kids.length ? `<p class="small">Variations: ${kids.map(k => `<a href="#look-${esc(k.look_id)}">${esc(k.look_id)}</a> (${esc(diffWords(lookCoreIds(k).filter(id => !core.includes(id)), core.filter(id => !lookCoreIds(k).includes(id))))})`).join(', ')}</p>` : ''}</div>`;
}
const lookCoreIds = o => coreOf(lookPieces(o, d()).filter(x => x.g).map(x => x.g.id), d());

/** The look's photos: one at a time, swipe or arrows, tag dots on top. */
function photoStage(o) {
  const list = lookPhotos(o, d());
  if (!list.length) return `${pictureHtml(o, true)}<div class="row wrap gap8">${pickPhotos({ type: 'outfit', label: 'Add a photo of this look', cls: 'btn small', testid: 'look-add-photo' }).replace('data-action="pick-photos"', `data-action="pick-photos" data-look="${o.id}"`)}</div>`;
  let i = Math.min(shownPhoto.get(o.id) || 0, list.length - 1);
  const p = list[i], tags = tagsOn(p.a.id, d());
  const tagging = A.tagging?.lookId === o.id && A.tagging?.assetId === p.a.id;
  const label = p.kind === 'render' ? 'Render' : p.worn_on ? `Worn ${fmtDate(p.worn_on)}` : 'Photo';
  return `<div class="look-stage ${tagging ? 'tagging' : ''}" data-testid="look-stage">
      <div class="ls-frame">
        ${photoImg(p.a.object_key, `${o.name}: ${label}`, 'ls-img')}
        <button type="button" class="ls-hit" data-action="${tagging ? 'look-tag-here' : 'look-view'}" data-id="${o.id}" data-asset="${p.a.id}" data-testid="ls-hit" aria-label="${tagging ? 'Tap where the piece is' : 'View the photo full screen'}"></button>
        ${tags.map(t => { const g = d().garments.find(x => x.id === t.garment_id); return g ? `<button type="button" class="tag-dot" style="left:${t.x / 10}%;top:${t.y / 10}%" data-action="look-piece" data-g="${g.id}" data-asset="${p.a.id}" data-testid="tag-dot" aria-label="${esc(g.catalogue_id)} ${esc(g.name)}"><span class="tag-label">${esc(g.name)}</span></button>` : ''; }).join('')}
      </div>
      ${list.length > 1 ? `<button type="button" class="hero-arrow prev" data-action="look-photo-step" data-id="${o.id}" data-d="-1" aria-label="Previous photo">${svg('<path d="M15 5l-7 7 7 7"/>')}</button>
        <button type="button" class="hero-arrow next" data-action="look-photo-step" data-id="${o.id}" data-d="1" aria-label="Next photo">${svg('<path d="M9 5l7 7-7 7"/>')}</button>` : ''}
      <span class="hero-kind">${esc(label)}${o.cover_asset_id === p.a.id ? ' · Cover' : ''}</span>${list.length > 1 ? `<span class="hero-count" data-testid="look-photo-count">${i + 1} / ${list.length}</span>` : ''}
    </div>
    ${tagging ? `<div class="notice row between gap8" data-testid="tagging-bar"><span class="small"><b>Tap where a piece is</b> on the photo, then choose it.</span><button type="button" class="btn small primary" data-action="look-tag-done">Done</button></div>`
      : `<div class="row wrap gap8 look-photo-actions">
      <button type="button" class="btn small" data-action="look-tag-start" data-id="${o.id}" data-asset="${p.a.id}" data-testid="look-tag-start">${svg('<path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.5"/>')}${tags.length ? 'Tag more pieces' : 'Tag pieces'}</button>
      ${o.cover_asset_id === p.a.id ? '' : `<button type="button" class="btn small" data-action="look-cover" data-id="${o.id}" data-asset="${p.a.id}" data-testid="look-cover">Use as cover</button>`}
      ${list.length > 1 ? `<button type="button" class="btn small" data-action="arrange-photos" data-kind="look" data-id="${o.id}" data-testid="arrange-photos">${svg(ARRANGE)}Arrange photos</button>` : ''}
      ${pickPhotos({ type: 'outfit', label: 'Add a photo', cls: 'btn small', testid: 'look-add-photo' }).replace('data-action="pick-photos"', `data-action="pick-photos" data-look="${o.id}"`)}</div>`}`;
}

/** One row per piece; tapping it opens the piece beside the look. */
function pieceRows(pieces, u) {
  return pieces.map(x => {
    const m = x.g && mainPhoto(x.g.id, d().garment_assets, d().assets);
    const how = howWorn(x.item, mm => fmtLength(mm, u));
    return `<li class="look-piece">${x.g ? `<button type="button" class="lp-pic tone-${esc(groupOf(x.g.category))}" data-action="look-piece" data-g="${x.g.id}" aria-label="${esc(x.g.catalogue_id)} ${esc(x.g.name)}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(x.g.category)])}</button>` : '<span class="lp-pic tone-acc"></span>'}
      ${x.g ? `<button type="button" class="lp-text stack tight grow" data-action="look-piece" data-g="${x.g.id}">` : '<div class="stack tight grow">'}<span class="tiny muted">${esc(ROLE_NAMES[x.item.role] || x.item.role)}</span>
        <span>${x.g ? `<b class="lp-name">${esc(x.g.name)}</b> <span class="tiny muted">${esc(x.g.catalogue_id)}</span>` : `<b>${esc(x.item.aspirational)}</b>`} ${STATE_PILL[x.state]}</span>
        ${how ? `<span class="tiny">${esc(how)}</span>` : ''}${x.g ? '</button>' : '</div>'}</li>`;
  }).join('');
}

export function lookScreen(lookId) {
  const o = live().find(x => x.look_id === lookId);
  if (!o) return `<section class="panel empty"><h2>${esc(lookId)} isn’t in your lookbook</h2><a class="btn" href="#looks">Back to the lookbook</a></section>`;
  const pieces = lookPieces(o, d()), r = lookReadiness(pieces), u = unit();
  const core = pieces.filter(x => !x.g || !isExtra(x.g)), extras = pieces.filter(x => x.g && isExtra(x.g));
  const wears = d().wear_events.filter(e => e.outfit_id === o.id && !e.deleted).sort((a, b) => (b.worn_on > a.worn_on ? 1 : -1));
  const ev = d().evaluations.find(e => e.outfit_id === o.id && !e.deleted) || {};
  const wornToday = wears.some(e => e.worn_on === today());
  const extrasWorn = (() => { // Extras worn on its days that aren't in the look itself.
    const inLook = new Set(extras.map(x => x.g.id)), byDay = new Map();
    for (const w of wears) for (const x of d().wear_event_garments.filter(y => y.wear_event_id === w.id && !y.deleted)) { const g = d().garments.find(z => z.id === x.garment_id); if (g && isExtra(g) && !inLook.has(g.id)) byDay.set(g.id, g); }
    return [...byDay.values()];
  })();
  return `<header class="topbar">${backButton('#looks', 'Back to the lookbook')}
      <span class="grow label">${esc(o.look_id)} · ${esc(LOOK_STATUS[o.status])}</span>
      <button type="button" class="btn small" data-action="edit-look" data-id="${o.id}" data-testid="edit-look">Edit</button></header>
    ${photoStage(o)}
    <div class="stack tight"><h1 class="detail-title">${esc(o.name)}</h1>
      ${o.occasion || o.season ? `<p class="small muted">${esc([o.occasion, o.season].filter(Boolean).join(' · '))}</p>` : ''}
      ${(o.tags || []).length ? `<div class="row wrap gap6">${o.tags.map(t => `<button type="button" class="chip small-chip vibe" data-action="looks-by-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
      ${variationNote(o)}</div>
    ${isStudyIdea(o) ? `<div class="notice note-row" data-testid="idea-banner"><span>An idea ${esc(fromStudy(o))}. It isn’t in My looks until you choose it.</span><button type="button" class="btn small" data-action="look-adopt" data-id="${o.id}">I’ll try this</button></div>` : ''}
    <div class="row wrap gap8">
      ${r.wearable ? `<button type="button" class="btn primary" data-action="look-worn" data-id="${o.id}" ${wornToday ? 'disabled' : ''}>${wornToday ? 'Logged as worn today' : 'I’m wearing this today'}</button>` : `<p class="small nudge">Can’t wear it as is yet: ${esc(r.blockers.join(', '))}.</p>`}
      <button type="button" class="btn" data-action="look-swap" data-id="${o.id}" data-testid="look-swap">Swap pieces</button>
      <button type="button" class="btn" data-action="look-variation" data-id="${o.id}" data-testid="look-variation">Make a variation</button>
      <button type="button" class="btn" data-action="study-from-outfit" data-id="${o.id}">Study this look</button>
    </div>
    <section class="stack" aria-labelledby="lp"><h2 id="lp">Pieces</h2>
      <ol class="look-pieces" data-testid="look-pieces">${pieceRows(core, u)}</ol>
      ${extras.length ? `<h3 class="flabel">Extras <span class="tiny muted">jewellery, hats, bags, belts: swap them and it’s still this look</span></h3><ol class="look-pieces" data-testid="look-extras">${pieceRows(extras, u)}</ol>` : ''}
      ${extrasWorn.length ? `<p class="tiny muted">Also worn with it: ${extrasWorn.map(g => `<button type="button" class="linkish tiny" data-action="look-piece" data-g="${g.id}">${esc(g.name)}</button>`).join(', ')}</p>` : ''}
      ${pieces.some(x => Number.isInteger(x.item?.simulated_length_mm)) ? '<p class="tiny muted">A length marked “planned, not real yet” is how a study pictured it, not a measurement.</p>' : ''}
    </section>
    <section class="stack" aria-labelledby="lw"><h2 id="lw">Worn${wears.length ? ` <span class="count" data-testid="look-wears">${wears.length} time${wears.length === 1 ? '' : 's'}</span>` : ''}</h2>
      ${wears.length ? `<div class="panel list">${wears.slice(0, 12).map(w => { const a = w.asset_id && d().assets.find(x => x.id === w.asset_id && x.ingestion_state === 'ready' && !x.deleted); return `<div class="tap worn-row"><span class="grow small">${esc(fmtDate(w.worn_on))}${w.note ? ` <span class="tiny muted">· ${esc(w.note)}</span>` : ''}</span>${a ? `<button type="button" class="worn-thumb" data-action="look-view" data-id="${o.id}" data-asset="${a.id}" aria-label="Photo from ${esc(fmtDate(w.worn_on))}">${photoImg(a.thumb_key, '')}</button>` : ''}</div>`; }).join('')}</div>${wears.length > 12 ? `<p class="tiny muted">And ${wears.length - 12} earlier.</p>` : ''}` : '<p class="small muted">Not worn yet.</p>'}
    </section>
    <section class="panel pad stack" aria-labelledby="ls"><h2 id="ls">Your scores</h2>
      <div class="scores two">${SCORES.map(([k, label]) => `<label class="f"><span>${label}</span><select id="lsc-${k}" data-change="look-score" data-id="${o.id}" data-k="${k}"><option value="">–</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${ev[k] === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="tiny muted">Kept apart on purpose. “How it really fits” only after wearing it; renders are scored on their study.</p>
    </section>
    ${studiesOf(o)}
    ${o.notes ? `<p class="small">${esc(o.notes)}</p>` : ''}`;
}

/* ---------- The look's photos ---------- */
actions['look-photo-step'] = el => {
  const o = live().find(x => x.id === el.dataset.id), n = lookPhotos(o, d()).length;
  shownPhoto.set(o.id, (((shownPhoto.get(o.id) || 0) + Number(el.dataset.d)) % n + n) % n);
  A.tagging = null;
  render();
};
actions['look-view'] = el => {
  const o = live().find(x => x.id === el.dataset.id), list = lookPhotos(o, d()).map(p => p.a);
  openLightbox(list, Math.max(0, list.findIndex(a => a.id === el.dataset.asset)), { details: openPhoto, title: o.look_id });
};
actions['look-cover'] = el => {
  const o = live().find(x => x.id === el.dataset.id), before = o.cover_asset_id || null;
  const order = o.photo_order || [], beforeOrder = [...order];
  // The cover is always the first photo, so an arranged order moves it to the front too.
  const fields = { cover_asset_id: el.dataset.asset, ...(order.length ? { photo_order: [el.dataset.asset, ...order.filter(id => id !== el.dataset.asset)] } : {}) };
  send(A.repo.apply({ update: [{ table: 'outfits', id: o.id, revision: o.revision, fields }] }));
  shownPhoto.set(o.id, 0);
  toast('This photo is the cover now', () => { const now = live().find(x => x.id === o.id); send(A.repo.apply({ update: [{ table: 'outfits', id: now.id, revision: now.revision, fields: { cover_asset_id: before, photo_order: beforeOrder } }] })); });
};

/* ---------- Tags: tap where a piece is, choose it ---------- */
actions['look-tag-start'] = el => { A.tagging = { lookId: el.dataset.id, assetId: el.dataset.asset }; render(); };
actions['look-tag-done'] = () => { A.tagging = null; render(); };
actions['look-tag-here'] = (el, ev) => {
  const box = el.parentElement.querySelector('.ls-img')?.getBoundingClientRect() || el.getBoundingClientRect();
  const e = ev || window.event;
  if (!e || e.clientX == null) return;
  const [x, y] = tagPoint((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  const o = live().find(z => z.id === el.dataset.id), assetId = el.dataset.asset;
  const onPhoto = new Set(tagsOn(assetId, d()).map(t => t.garment_id));
  const first = lookPieces(o, d()).filter(p => p.g && !onPhoto.has(p.g.id)).map(p => p.g.id);
  openPicker({ title: 'Which piece is here?', multi: false, wishlist: true, quick: first.length ? 'pinned' : '', selected: [], exclude: [...onPhoto], pinned: first, pinnedLabel: 'In this look',
    done: ids => { if (ids[0]) placeTag(assetId, ids[0], x, y); } });
};
function placeTag(assetId, garmentId, x, y) {
  const old = d().garment_assets.find(l => l.asset_id === assetId && l.garment_id === garmentId);
  const w = old ? { update: [{ table: 'garment_assets', id: old.id, revision: old.revision, fields: { tag_x: x, tag_y: y, deleted: false } }] }
    : { insert: { garment_assets: [{ id: uuid(), garment_id: garmentId, asset_id: assetId, tag_x: x, tag_y: y, confirmed: true }] } };
  send(A.repo.apply(w).then(() => render()));
}

/* ---------- One piece, beside the look ---------- */
actions['look-piece'] = el => {
  if (A.tagging) return;
  openChild({ kind: 'look-piece' }, drawPiecePanel, { g: el.dataset.g, asset: el.dataset.asset || null, look: A.route?.id || '' });
};
function drawPiecePanel() {
  const f = A.form, g = d().garments.find(x => x.id === f.g);
  if (!g) { closeSheet(); return; }
  const m = mainPhoto(g.id, d().garment_assets, d().assets), u = unit();
  const rd = readings(d().measurements, g.id);
  const rows = Object.entries(rd).map(([dim, r]) => [dim, r.physical || r.listed]).filter(([, x]) => x).slice(0, 5);
  const tag = f.asset && tagsOn(f.asset, d()).find(t => t.garment_id === g.id);
  const inLooks = looksWith(d(), [g.id]);
  openSheet(`<div class="sheet">${sheetHead(g.catalogue_id)}
    <div class="sheet-body stack" data-testid="piece-panel">
      <div class="pp-pic tone-${esc(groupOf(g.category))}">${m ? photoImg(m.object_key, g.name) : svg(SHAPE[groupOf(g.category)])}</div>
      <div class="stack tight"><h2>${esc(g.name)}</h2><span class="small muted">${esc([g.brand, g.size_label, g.colour].filter(Boolean).join(' · '))}</span></div>
      ${rows.length ? `<dl class="facts">${rows.map(([dim, x]) => `<div><dt>${esc(DIMENSIONS[dim] || dim)}</dt><dd>${esc(fmtLength(x.value_mm, u))} <span class="tiny muted">${x.evidence === 'listed' ? 'listed' : 'mine'}</span></dd></div>`).join('')}</dl>` : '<p class="small muted">No measurements yet.</p>'}
      <div class="row wrap gap8"><a class="btn primary" href="#g-${esc(g.catalogue_id)}" data-testid="pp-open">Open the piece</a>
        ${inLooks?.size > 1 ? `<button type="button" class="btn" data-action="looks-with-piece" data-g="${g.id}">In ${inLooks.size} looks</button>` : ''}</div>
      ${tag ? `<button type="button" class="btn small" data-action="look-untag" data-link="${tag.link.id}" data-testid="pp-untag">Take its tag off this photo</button>` : ''}
    </div></div>`);
  showPhotos(document.getElementById('dlg'));
}
registerSheet('look-piece', drawPiecePanel);
actions['look-untag'] = el => {
  const l = d().garment_assets.find(x => x.id === el.dataset.link);
  const back = { tag_x: l.tag_x, tag_y: l.tag_y };
  send(A.repo.apply({ update: [{ table: 'garment_assets', id: l.id, revision: l.revision, fields: { tag_x: null, tag_y: null } }] }).then(() => render()));
  closeSheet();
  toast('Tag taken off', () => { const now = d().garment_assets.find(x => x.id === l.id); send(A.repo.apply({ update: [{ table: 'garment_assets', id: now.id, revision: now.revision, fields: back }] }).then(() => render())); });
};
actions['looks-with-piece'] = el => { closeSheet(); A.looks = { status: 'all', tag: '', shelf: 'mine', chosen: true, pieces: [el.dataset.g] }; location.hash = '#looks'; };

/* ---------- Variations ---------- */
actions['look-variation'] = el => {
  const o = live().find(x => x.id === el.dataset.id);
  openLookForm(null, { pieces: lookPieces(o, d()).filter(x => x.g).map(x => x.g), name: `${o.name}, variation`, variantOf: o.id });
};

/* ---------- Swap pieces: keep what you like, try others in the rest ---------- */
actions['look-swap'] = el => {
  const o = live().find(x => x.id === el.dataset.id);
  openChild({ kind: 'look-swap' }, drawSwap, protect({ look: o.id, open: '', swaps: {}, wishlist: false }, { isDirty: f => Object.keys(f.swaps).length > 0 }));
};
registerSheet('look-swap', () => drawSwap());
function swapState() {
  const f = A.form, o = d().outfits.find(x => x.id === f.look);
  if (!o) return null;
  const pieces = lookPieces(o, d());
  const plan = swapPlan(pieces, f.swaps, d());
  const ids = plan.pieces.map(p => p.garment?.id).filter(Boolean);
  const same = plan.changes.length ? matchLooks(d(), ids, { exclude: o.id }).same[0] || null : null;
  return { o, pieces, plan, same, inLook: [...new Set([...pieces.map(p => p.g?.id), ...ids].filter(Boolean))] };
}
const thumb = g => { const m = mainPhoto(g.id, d().garment_assets, d().assets); return `<span class="lp-pic tone-${esc(groupOf(g.category))}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(g.category)])}</span>`; };
function drawSwap() {
  const f = A.form, st = swapState();
  if (!st) { closeSheet(); return; }
  const { o, pieces, plan, same, inLook } = st;
  const row = p => {
    const id = p.item.id, to = f.swaps[id] && d().garments.find(x => x.id === f.swaps[id]);
    if (!p.g) return `<div class="swap-row" data-testid="swap-row"><span class="lp-pic tone-acc"></span><span class="grow small"><b>${esc(p.item.aspirational)}</b> <span class="tiny muted">stays</span></span></div>`;
    const name = `<span class="grow small"><b>${esc(p.g.name)}</b> <span class="tiny muted">${esc(p.g.catalogue_id)}</span></span>`;
    if (to) return `<div class="swap-row changed" data-testid="swap-row">${thumb(to)}<span class="grow small"><b>${esc(to.name)}</b> <span class="tiny muted">${esc(to.catalogue_id)}</span><span class="tiny block">instead of ${esc(p.g.catalogue_id)} ${esc(p.g.name)}</span></span>
      <button type="button" class="btn small" data-action="swap-undo" data-item="${id}">Put back</button></div>`;
    if (f.open !== id) return `<div class="swap-row" data-testid="swap-row">${thumb(p.g)}${name}
      <button type="button" class="btn small" data-action="swap-open" data-item="${id}" aria-label="Swap ${esc(p.g.catalogue_id)}">Swap</button></div>`;
    const list = swapCandidates(d(), p.g, { inLook, wishlist: f.wishlist }).slice(0, 8);
    return `<div class="swap-row open" data-testid="swap-row">${thumb(p.g)}${name}
        <button type="button" class="btn small" data-action="swap-keep" data-item="${id}">Keep it</button></div>
      <div class="swap-cands" data-testid="swap-cands" role="group" aria-label="Instead of ${esc(p.g.catalogue_id)}">
        ${list.length ? list.map(g => `<button type="button" class="swap-cand" data-action="swap-pick" data-item="${id}" data-g="${g.id}">${thumb(g)}<span class="tiny"><b>${esc(g.catalogue_id)}</b> ${esc(g.name)}${g.status === 'arriving' ? ' · arriving' : g.status === 'wishlist' ? ' · wishlist' : ''}</span></button>`).join('') : '<p class="tiny muted">Nothing else of this kind yet.</p>'}
        <button type="button" class="btn small" data-action="swap-more" data-item="${id}">Other pieces…</button>
      </div>`;
  };
  const n = plan.changes.length;
  const why = !n ? 'Tap Swap on a piece to try another in its place.' : same ? `That’s already ${same.look_id} ${same.name}.` : '';
  openSheet(`<div class="sheet">${sheetHead(`Swap pieces · ${o.look_id}`)}
    <div class="sheet-body stack">
      <p class="small muted">Everything stays unless you tap Swap. ${esc(o.look_id)} doesn’t change: the result is saved as a new look, linked to it. Nothing is logged as worn.</p>
      <div class="stack tight" data-testid="swap-rows">${pieces.map(row).join('')}</div>
      <label class="check"><input type="checkbox" id="swapWish" data-change="swap-wishlist" ${f.wishlist ? 'checked' : ''}><span>Include wishlist pieces</span></label>
      ${n ? `<div class="panel pad stack tight" data-testid="swap-summary"><b class="small">${n} change${n === 1 ? '' : 's'}</b>${plan.changes.map(c => `<span class="small">${esc(c.from.catalogue_id)} → ${esc(c.to.catalogue_id)} ${esc(c.to.name)}</span>`).join('')}</div>` : ''}
      ${same ? `<div class="notice" data-testid="swap-same">Same clothes and shoes as <a href="#look-${esc(same.look_id)}">${esc(same.look_id)} ${esc(same.name)}</a>, so there’s nothing new to save.</div>` : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny" aria-live="polite">${esc(why)}</p><button type="button" class="btn primary" data-action="swap-save" data-testid="swap-save" ${!n || same ? 'disabled' : ''}>Save as a new look</button></div></div>`);
  showPhotos(document.getElementById('dlg'));
}
actions['swap-open'] = el => { A.form.open = el.dataset.item; drawSwap(); };
actions['swap-keep'] = () => { A.form.open = ''; drawSwap(); };
actions['swap-pick'] = el => { A.form.swaps = { ...A.form.swaps, [el.dataset.item]: el.dataset.g }; A.form.open = ''; drawSwap(); };
actions['swap-undo'] = el => { const s = { ...A.form.swaps }; delete s[el.dataset.item]; A.form.swaps = s; drawSwap(); };
changes['swap-wishlist'] = el => { A.form.wishlist = el.checked; drawSwap(); };
actions['swap-more'] = el => {
  const item = el.dataset.item, st = swapState(), p = st.pieces.find(x => x.item.id === item);
  openPicker({ title: `Instead of ${p.g.catalogue_id}`, multi: false, exclude: st.inLook, wishlist: A.form.wishlist, group: groupOf(p.g.category),
    done: ids => { if (ids[0]) { A.form.swaps = { ...A.form.swaps, [item]: ids[0] }; A.form.open = ''; } drawSwap(); } });
};
actions['swap-save'] = async () => {
  const st = swapState();
  if (!st || !st.plan.changes.length || st.same) return;
  const { o, plan } = st, id = uuid(), look_id = nextLookId(d().outfits);
  const name = (plan.changes.length === 1 ? `${o.name}, with ${plan.changes[0].to.name}` : `${o.name}, variation`).slice(0, 80);
  const w = newLookWrites({ id, look_id, name, occasion: o.occasion || '', status: 'concept', pieces: plan.pieces.map(p => (p.garment ? { garment: p.garment, role: p.role } : { aspirational: p.aspirational, role: p.role })), uid: uuid });
  if (w.error) { failed(w.error); return; }
  Object.assign(w.insert.outfits[0], { variant_of: o.id, season: o.season || null, tags: o.tags || [] });
  w.insert.outfit_items.forEach((r, i) => { r.styling = plan.pieces[i].styling.trim().slice(0, 60) || null; });
  if (!(await saveFromSheet(() => A.repo.apply(w)))) return;
  closeSheet();
  location.hash = `#look-${look_id}`;
  toast(`Added ${look_id}, a variation of ${o.look_id}`);
};

/** The studies made from this look, newest first, with whether a reply came back. */
function studiesOf(o) {
  const list = d().studies.filter(s => !s.deleted && s.snapshot?.outfit_id === o.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  if (!list.length) return '';
  const replied = new Set(d().handoffs.filter(h => !h.deleted).map(h => h.study_id));
  return `<section class="stack" aria-labelledby="lst"><h2 id="lst">Studies of this look</h2><div class="panel list" data-testid="look-studies">${list.map(s => `<a class="tap" href="#st-${esc(s.study_code)}"><span class="grow"><b class="block">${esc(s.study_code)}</b><span class="tiny muted">${esc((s.question || '').slice(0, 80))}${(s.question || '').length > 80 ? '…' : ''}</span></span>${replied.has(s.id) ? '' : '<span class="pill">No reply yet</span>'}${svg(ICON.next)}</a>`).join('')}</div></section>`;
}

changes['look-score'] = el => {
  const value = el.value ? Number(el.value) : null;
  const ev = d().evaluations.find(e => e.outfit_id === el.dataset.id && !e.deleted);
  send(ev ? A.repo.apply({ update: [{ table: 'evaluations', id: ev.id, revision: ev.revision, fields: { [el.dataset.k]: value, rated_on: today() } }] })
    : A.repo.apply({ insert: { evaluations: [{ id: uuid(), outfit_id: el.dataset.id, [el.dataset.k]: value, rated_on: today() }] } }));
};
actions['look-adopt'] = async el => {
  const o = d().outfits.find(x => x.id === el.dataset.id);
  try { await A.repo.apply({ update: [{ table: 'outfits', id: o.id, revision: o.revision, fields: { status: 'to_try' } }] }); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
  render();
  toast(`${o.look_id} is in My looks, marked To try`);
};
actions['look-worn'] = async el => {
  const o = d().outfits.find(x => x.id === el.dataset.id);
  const ids = lookPieces(o, d()).filter(x => x.g).map(x => x.g.id);
  const w = wearWrites({ id: uuid(), worn_on: today(), outfit_id: o.id, garmentIds: ids, uid: uuid, today: today() });
  const up = o.status === 'real' ? [] : [{ table: 'outfits', id: o.id, revision: o.revision, fields: { status: 'real' } }];
  try { await A.repo.apply({ ...w, update: up }); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
  render();
  toast(`Logged ${ids.length} pieces as worn today`);
};

/* ---------- Making and editing a look: one slot per layer ---------- */
const SLOT_GROUP = { headwear: 'acc', base: 'tops', mid: 'tops', outer: 'outer', trousers: 'bottoms', footwear: 'shoes', bag: 'bags', accessory: 'acc' };
const SLOT_LABEL = { headwear: 'Hat', base: 'Base layer', mid: 'Mid layer', outer: 'Outer layer', trousers: 'Bottoms', footwear: 'Shoes', bag: 'Bag', accessory: 'Accessories' };
const ESSENTIAL = ['base', 'trousers', 'footwear'];

actions['new-look'] = () => openLookForm(null);
actions['edit-look'] = el => openLookForm(d().outfits.find(o => o.id === el.dataset.id));

/** Opens the builder for a look (or a new one). then: 'study' opens a study of it after saving. */
export function openLookForm(o, { pieces = [], then = null, name = '', variantOf = null } = {}) {
  const items = o ? lookPieces(o, d()).map(x => ({ itemId: x.item.id, garment: x.g, aspirational: x.item.aspirational, role: x.item.role, styling: x.item.styling || '' }))
    : pieces.map(g => ({ garment: g, role: roleFor(g.catalogue_id), styling: '' }));
  openChild({ kind: 'look-form' }, drawLookForm, protect({ o, name: o?.name || name, occasion: o?.occasion || '', season: o?.season || '', notes: o?.notes || '', status: o?.status || 'concept', items, then, tags: (o?.tags || []).join(', '), variantOf: o ? o.variant_of || null : variantOf }, { keys: ['name', 'occasion', 'season', 'notes', 'status', 'items', 'tags', 'variantOf'] }));
}
registerSheet('look-form', () => drawLookForm());

function slotPiece(it, i) {
  const g = it.garment, m = g && mainPhoto(g.id, d().garment_assets, d().assets);
  return `<div class="slot-piece" data-testid="look-form-piece">
    <span class="lp-pic tone-${g ? esc(groupOf(g.category)) : 'acc'}">${m ? photoImg(m.thumb_key, '') : g ? svg(SHAPE[groupOf(g.category)]) : ''}</span>
    <div class="stack tight grow"><span class="small">${g ? `<b>${esc(g.catalogue_id)}</b> ${esc(g.name)}${g.status === 'arriving' ? ' <span class="pill">Arriving</span>' : g.status === 'wishlist' ? ' <span class="pill accent">Wishlist</span>' : ''}` : `<b>${esc(it.aspirational)}</b> <span class="pill accent">Not owned</span>`}</span>
      <input id="sty-${i}" maxlength="60" value="${esc(it.styling)}" data-input="look-styling" data-i="${i}" placeholder="How: tucked, open, cuffed" aria-label="How it’s worn"></div>
    <button type="button" class="x" data-action="look-remove" data-i="${i}" aria-label="Remove ${esc(g?.catalogue_id || it.aspirational)}">×</button></div>`;
}

function drawLookForm() {
  const f = A.form;
  const problem = !f.name.trim() ? 'Give the look a name.' : !f.items.length ? 'Add at least one piece.' : '';
  const missing = ESSENTIAL.filter(r => !f.items.some(it => it.role === r)).map(r => SLOT_LABEL[r].toLowerCase());
  const saveLabel = f.o ? 'Save the look' : `Add ${nextLookId(d().outfits)}`;
  openSheet(`<div class="sheet">${sheetHead(f.o ? `Edit ${f.o.look_id}` : 'New look')}
    <div class="sheet-body">
      <label class="f"><span>Name</span><input id="lookName" maxlength="80" value="${esc(f.name)}" data-input="look-field" data-field="name" placeholder="Quiet tonal, weekend"></label>
      <div class="stack tight"><span class="flabel">Kind</span><div class="seg" role="group">${Object.entries(LOOK_STATUS).map(([k, v]) => `<button type="button" data-action="look-status" data-v="${k}" aria-pressed="${f.status === k}">${v}</button>`).join('')}</div></div>
      <div class="slots" data-testid="look-slots">${ROLE_ORDER.map(role => {
        const here = f.items.map((it, i) => ({ it, i })).filter(x => x.it.role === role);
        return `<div class="slot ${here.length ? 'filled' : ''}" data-role="${role}">
          <div class="row between"><span class="flabel">${SLOT_LABEL[role]}${!here.length && ESSENTIAL.includes(role) ? ' <span class="tiny nudge">· none yet</span>' : ''}</span>
            <button type="button" class="btn small" data-action="look-slot" data-role="${role}">${svg(ICON.plus)} ${here.length ? 'Add' : 'Choose'}</button></div>
          ${here.map(x => slotPiece(x.it, x.i)).join('')}</div>`;
      }).join('')}</div>
      <label class="f"><span>Vibes <span class="optional">(optional, separated by commas)</span></span><input id="lookTags" maxlength="400" value="${esc(f.tags)}" data-input="look-field" data-field="tags" placeholder="rockstar, quiet tailoring" autocomplete="off"></label>
      ${(() => { const have = cleanTags(f.tags), used = allTags(d()).map(x => x.tag).filter(t => !have.includes(t)).slice(0, 12); return used.length ? `<div class="chips scroll">${used.map(t => `<button type="button" class="chip small-chip" data-action="look-tag" data-tag="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div>` : ''; })()}
      <label class="f"><span>Occasion (optional)</span><input id="lookOccasion" maxlength="60" value="${esc(f.occasion)}" data-input="look-field" data-field="occasion" placeholder="Office, dinner"></label>
      <div class="grid2"><label class="f"><span>Season (optional)</span><input id="lookSeason" maxlength="20" value="${esc(f.season)}" data-input="look-field" data-field="season" placeholder="Summer, 26FW"></label></div>
      <label class="f"><span>Notes (optional)</span><textarea id="lookNotes" rows="2" maxlength="2000" data-input="look-field" data-field="notes" placeholder="Why it works, what to change">${esc(f.notes)}</textarea></label>
      ${sameNote(f)}
      ${f.o ? `<button type="button" class="btn danger" data-action="look-delete" data-id="${f.o.id}" data-testid="look-delete">Delete ${esc(f.o.look_id)}</button>` : ''}
      ${missing.length && f.items.length ? `<p class="tiny muted">No ${esc(missing.join(' or '))} yet. Fine for an idea; a study will ask for it.</p>` : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(problem)}</p>
      <div class="row gap8"><button type="button" class="btn grow" data-action="look-save-study" ${problem ? 'disabled' : ''}>Save and study</button>
      <button type="button" class="btn primary grow" data-action="look-save" ${problem ? 'disabled' : ''}>${esc(saveLabel)}</button></div></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}
/** The same clothes and shoes as another look: say so. One piece away: it'll be saved as a variation. */
function lookMatch(f) {
  const ids = f.items.filter(it => it.garment).map(it => it.garment.id);
  return matchLooks(d(), ids, { exclude: f.o?.id || null });
}
function sameNote(f) {
  const m = lookMatch(f);
  if (m.same.length) return `<div class="notice" data-testid="look-same"><span class="small">Same clothes and shoes as <a href="#look-${esc(m.same[0].look_id)}">${esc(m.same[0].look_id)} ${esc(m.same[0].name)}</a>. Different extras still make it that look; you could add a photo or a day worn there instead.</span></div>`;
  const base = f.variantOf ? live().find(x => x.id === f.variantOf) : m.close[0]?.o;
  if (base && !f.o?.variant_of) return `<p class="tiny muted" data-testid="look-close">Saved as a variation of ${esc(base.look_id)} ${esc(base.name)}.</p>`;
  return '';
}
const keepFocus = id => { const b = document.getElementById(id); if (b) { b.focus(); b.setSelectionRange?.(b.value.length, b.value.length); } };
inputs['look-field'] = el => {
  A.form[el.dataset.field] = el.value;
  if (el.dataset.field === 'name') {
    const p = !A.form.name.trim() ? 'Give the look a name.' : !A.form.items.length ? 'Add at least one piece.' : '';
    document.querySelectorAll('[data-action=look-save],[data-action=look-save-study],.head-save').forEach(b => { b.disabled = Boolean(p); });
    const why = document.querySelector('.sheet-foot .why'); if (why) why.textContent = p;
  }
};
inputs['look-styling'] = el => { A.form.items[Number(el.dataset.i)].styling = el.value; };
actions['look-tag'] = el => { A.form.tags = [...cleanTags(A.form.tags), el.dataset.tag].join(', '); drawLookForm(); };
actions['look-status'] = el => { A.form.status = el.dataset.v; drawLookForm(); };
actions['look-remove'] = el => { A.form.items.splice(Number(el.dataset.i), 1); drawLookForm(); };
actions['look-slot'] = el => {
  const role = el.dataset.role, f = A.form;
  openPicker({
    title: `Choose ${SLOT_LABEL[role].toLowerCase()}`, group: SLOT_GROUP[role], multi: true, allowNew: true, wishlist: true,
    exclude: f.items.filter(it => it.garment).map(it => it.garment.id),
    done: (ids, newText) => {
      // The picker has handed back to the builder, whose form is current again.
      if (newText) A.form.items.push({ aspirational: `NEW: ${newText.replace(/^NEW:\s*/i, '')}`.slice(0, 120), role, styling: '' });
      for (const id of ids) A.form.items.push({ garment: d().garments.find(g => g.id === id), role, styling: '' });
      drawLookForm();
    },
  });
};

async function saveLook() {
  const f = A.form;
  const layers = {};
  const pieces = f.items.map(it => ({ ...it, layer: (layers[it.role] = (layers[it.role] ?? -1) + 1) }));
  if (!f.o) {
    const id = uuid(), look_id = nextLookId(d().outfits);
    const w = newLookWrites({ id, look_id, name: f.name, occasion: f.occasion, status: f.status, pieces: pieces.map(p => (p.garment ? { garment: p.garment, role: p.role } : { aspirational: p.aspirational, role: p.role })), uid: uuid });
    if (w.error) { failed(w.error); return null; }
    w.insert.outfits[0].tags = cleanTags(f.tags);
    w.insert.outfits[0].season = f.season.trim().slice(0, 20) || null;
    w.insert.outfits[0].notes = f.notes.trim().slice(0, 2000) || null;
    const m = lookMatch(f), base = f.variantOf || (!m.same.length && m.close[0]?.o.id) || null;
    if (base) w.insert.outfits[0].variant_of = base;
    w.insert.outfit_items.forEach((row, i) => { row.styling = pieces[i].styling.trim().slice(0, 60) || null; row.layer_order = pieces[i].layer; });
    await A.repo.apply(w);
    return d().outfits.find(o => o.id === id);
  }
  const o = f.o, existing = d().outfit_items.filter(i => i.outfit_id === o.id && !i.deleted);
  const update = [], insert = [];
  const fields = { name: f.name.trim().slice(0, 80), occasion: f.occasion.trim().slice(0, 60) || null, season: f.season.trim().slice(0, 20) || null, notes: f.notes.trim().slice(0, 2000) || null, status: f.status, tags: cleanTags(f.tags) };
  if (Object.entries(fields).some(([k, v]) => (k === 'tags' ? !sameTags(o.tags, v) : (o[k] ?? null) !== v))) update.push({ table: 'outfits', id: o.id, revision: o.revision, fields });
  for (const p of pieces) {
    const row = { role: p.role, layer_order: p.layer, styling: p.styling.trim().slice(0, 60) || null };
    const old = p.itemId && existing.find(i => i.id === p.itemId);
    if (old) { if (Object.entries(row).some(([k, v]) => (old[k] ?? null) !== v)) update.push({ table: 'outfit_items', id: old.id, revision: old.revision, fields: row }); }
    else insert.push({ id: uuid(), outfit_id: o.id, ...(p.garment ? { garment_id: p.garment.id } : { aspirational: p.aspirational }), ...row });
  }
  for (const old of existing) if (!pieces.some(p => p.itemId === old.id)) update.push({ table: 'outfit_items', id: old.id, revision: old.revision, fields: { deleted: true } });
  if (insert.length || update.length) await A.repo.apply({ insert: { outfit_items: insert }, update });
  return d().outfits.find(x => x.id === o.id);
}
async function save(flag) {
  const isNew = !A.form.o, study = flag || A.form.then === 'study';
  let o;
  if (!(await saveFromSheet(async () => { o = await saveLook(); }))) return;
  if (!o) return;
  closeSheet();
  if (location.hash !== `#look-${o.look_id}`) location.hash = `#look-${o.look_id}`; else render();
  if (study) setTimeout(() => openStudyOfLook(o.id), 0);
  else toast(isNew ? `Added ${o.look_id}` : 'Saved');
}
actions['look-delete'] = el => {
  const o = d().outfits.find(x => x.id === el.dataset.id);
  closeSheet();
  send(A.repo.apply({ update: [{ table: 'outfits', id: o.id, revision: o.revision, fields: { deleted: true } }] }));
  location.hash = '#looks';
  toast(`Deleted ${o.look_id}`, () => { const now = d().outfits.find(x => x.id === o.id); send(A.repo.apply({ update: [{ table: 'outfits', id: now.id, revision: now.revision, fields: { deleted: false } }] })); location.hash = `#look-${o.look_id}`; });
};
actions['look-save'] = () => save(false);
actions['look-save-study'] = () => save(true);
