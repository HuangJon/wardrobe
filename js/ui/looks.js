/** The lookbook: outfits as cards; each look's pieces by layer, how they're worn, scores and wears. */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, SHAPE, openSheet, openChild, sheetHead, closeSheet, failed, toast, today, fmtDate, send, registerSheet } from './dom.js';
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

const d = () => A.repo.data;
const live = () => d().outfits.filter(o => !o.deleted);
const STATE_PILL = { owned: '', arriving: '<span class="pill">Arriving</span>', wishlist: '<span class="pill accent">Wishlist</span>', new: '<span class="pill accent">Not owned</span>', gone: '<span class="pill warn">No longer here</span>' };

/** The best picture of a look: a day it was worn, then a render, then its pieces. */
function lookPicture(o) {
  const worn = d().wear_events.filter(e => e.outfit_id === o.id && !e.deleted && e.asset_id).sort((a, b) => (b.worn_on > a.worn_on ? 1 : -1))[0];
  const asset = id => d().assets.find(a => a.id === id && !a.deleted && a.ingestion_state === 'ready');
  if (worn && asset(worn.asset_id)) return { kind: 'worn', a: asset(worn.asset_id) };
  const variants = new Set(d().study_variants.filter(v => v.outfit_id === o.id && !v.deleted).map(v => v.id));
  const render = d().asset_links.filter(l => !l.deleted && (l.outfit_id === o.id || variants.has(l.variant_id))).map(l => asset(l.asset_id)).find(Boolean);
  if (render) return { kind: 'render', a: render };
  return { kind: 'pieces', pieces: lookPieces(o, d()).slice(0, 4) };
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
  const shown = pool.filter(o => (shelf === 'ideas' || f.status === 'all' || o.status === f.status) && (!f.tag || (o.tags || []).includes(f.tag)));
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
    ${lookTags.length ? `<div class="chips scroll" role="group" aria-label="Vibes">${lookTags.map(({ tag, count }) => `<button type="button" class="chip small-chip vibe" data-action="looks-tag" data-key="${esc(tag)}" aria-pressed="${f.tag === tag}">${esc(tag)} <span class="count">${count}</span></button>`).join('')}</div>` : ''}
    ${shown.length ? `<div class="cards" data-testid="looks">${shown.map(o => {
      const r = lookReadiness(lookPieces(o, d()));
      return `<a class="card" href="#look-${esc(o.look_id)}" data-testid="look-card">${pictureHtml(o)}
        <div class="card-text"><b class="card-name">${esc(o.name)}</b><span class="tiny muted">${esc(o.look_id)} · ${esc(shelf === 'ideas' ? fromStudy(o) : LOOK_STATUS[o.status])}</span></div>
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
actions['looks-status'] = el => { A.looks.status = el.dataset.key; render(); };
actions['looks-tag'] = el => { A.looks.tag = A.looks.tag === el.dataset.key ? '' : el.dataset.key; render(); };
actions['looks-by-tag'] = el => { const o = d().outfits.find(x => x.look_id === location.hash.slice(6)); A.looks = { status: 'all', tag: el.dataset.tag, shelf: o && isStudyIdea(o) ? 'ideas' : 'mine' }; location.hash = '#looks'; };

const SCORES = [['aesthetic', 'How it looks'], ['physical_fit', 'How it really fits']];
export function lookScreen(lookId) {
  const o = live().find(x => x.look_id === lookId);
  if (!o) return `<section class="panel empty"><h2>${esc(lookId)} isn’t in your lookbook</h2><a class="btn" href="#looks">Back to the lookbook</a></section>`;
  const pieces = lookPieces(o, d()), r = lookReadiness(pieces), u = unit();
  const wears = d().wear_events.filter(e => e.outfit_id === o.id && !e.deleted).sort((a, b) => (b.worn_on > a.worn_on ? 1 : -1));
  const ev = d().evaluations.find(e => e.outfit_id === o.id && !e.deleted) || {};
  const wornToday = wears.some(e => e.worn_on === today());
  return `<header class="topbar"><a class="icon-btn" href="#looks" aria-label="Back to the lookbook">${svg(ICON.back)}</a>
      <span class="grow label">${esc(o.look_id)} · ${esc(LOOK_STATUS[o.status])}</span>
      <button type="button" class="btn small" data-action="edit-look" data-id="${o.id}">Edit</button></header>
    ${pictureHtml(o, true)}
    <div class="stack tight"><h1 class="detail-title">${esc(o.name)}</h1>
      ${o.occasion ? `<p class="small muted">${esc(o.occasion)}</p>` : ''}
      ${(o.tags || []).length ? `<div class="row wrap gap6">${o.tags.map(t => `<button type="button" class="chip small-chip vibe" data-action="looks-by-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
      <p class="small" data-testid="look-wears">${wears.length ? `Worn ${wears.length} time${wears.length === 1 ? '' : 's'} · last ${esc(fmtDate(wears[0].worn_on))}` : 'Not worn yet.'}</p></div>
    ${isStudyIdea(o) ? `<div class="notice note-row" data-testid="idea-banner"><span>An idea ${esc(fromStudy(o))}. It isn’t in My looks until you choose it.</span><button type="button" class="btn small" data-action="look-adopt" data-id="${o.id}">I’ll try this</button></div>` : ''}
    <div class="row wrap gap8">
      ${r.wearable ? `<button type="button" class="btn primary" data-action="look-worn" data-id="${o.id}" ${wornToday ? 'disabled' : ''}>${wornToday ? 'Logged as worn today' : 'I’m wearing this today'}</button>` : `<p class="small nudge">Can’t wear it as is yet: ${esc(r.blockers.join(', '))}.</p>`}
      <button type="button" class="btn" data-action="study-from-outfit" data-id="${o.id}">Study this look</button>
    </div>
    <section class="stack" aria-labelledby="lp"><h2 id="lp">Pieces</h2>
      <ol class="look-pieces" data-testid="look-pieces">${pieces.map(x => {
        const m = x.g && mainPhoto(x.g.id, d().garment_assets, d().assets);
        const how = howWorn(x.item, mm => fmtLength(mm, u));
        return `<li class="look-piece">${x.g ? `<a class="lp-pic tone-${esc(groupOf(x.g.category))}" href="#g-${esc(x.g.catalogue_id)}" aria-label="${esc(x.g.catalogue_id)} ${esc(x.g.name)}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(x.g.category)])}</a>` : '<span class="lp-pic tone-acc"></span>'}
          <div class="stack tight grow"><span class="tiny muted">${esc(ROLE_NAMES[x.item.role] || x.item.role)}</span>
            <span>${x.g ? `<a href="#g-${esc(x.g.catalogue_id)}"><b>${esc(x.g.catalogue_id)}</b></a> ${esc(x.g.name)}` : `<b>${esc(x.item.aspirational)}</b>`} ${STATE_PILL[x.state]}</span>
            ${how ? `<span class="tiny">${esc(how)}</span>` : ''}</div></li>`;
      }).join('')}</ol>
      ${pieces.some(x => Number.isInteger(x.item?.simulated_length_mm)) ? '<p class="tiny muted">A length marked “planned, not real yet” is how a study pictured it, not a measurement.</p>' : ''}
    </section>
    <section class="panel pad stack" aria-labelledby="ls"><h2 id="ls">Your scores</h2>
      <div class="scores two">${SCORES.map(([k, label]) => `<label class="f"><span>${label}</span><select id="lsc-${k}" data-change="look-score" data-id="${o.id}" data-k="${k}"><option value="">–</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${ev[k] === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="tiny muted">Kept apart on purpose. “How it really fits” only after wearing it; renders are scored on their study.</p>
    </section>
    ${studiesOf(o)}
    ${o.notes ? `<p class="small">${esc(o.notes)}</p>` : ''}`;
}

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
export function openLookForm(o, { pieces = [], then = null, name = '' } = {}) {
  const items = o ? lookPieces(o, d()).map(x => ({ itemId: x.item.id, garment: x.g, aspirational: x.item.aspirational, role: x.item.role, styling: x.item.styling || '' }))
    : pieces.map(g => ({ garment: g, role: roleFor(g.catalogue_id), styling: '' }));
  openChild({ kind: 'look-form' }, drawLookForm, { o, name: o?.name || name, occasion: o?.occasion || '', status: o?.status || 'concept', items, then, tags: (o?.tags || []).join(', ') });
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
      ${missing.length && f.items.length ? `<p class="tiny muted">No ${esc(missing.join(' or '))} yet. Fine for an idea; a study will ask for it.</p>` : ''}
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(problem)}</p>
      <div class="row gap8"><button type="button" class="btn grow" data-action="look-save-study" ${problem ? 'disabled' : ''}>Save and study</button>
      <button type="button" class="btn primary grow" data-action="look-save" ${problem ? 'disabled' : ''}>${esc(saveLabel)}</button></div></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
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
    w.insert.outfit_items.forEach((row, i) => { row.styling = pieces[i].styling.trim().slice(0, 60) || null; row.layer_order = pieces[i].layer; });
    await A.repo.apply(w);
    return d().outfits.find(o => o.id === id);
  }
  const o = f.o, existing = d().outfit_items.filter(i => i.outfit_id === o.id && !i.deleted);
  const update = [], insert = [];
  const fields = { name: f.name.trim().slice(0, 80), occasion: f.occasion.trim().slice(0, 60) || null, status: f.status, tags: cleanTags(f.tags) };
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
  try { o = await saveLook(); } catch { failed('The look couldn’t be saved. Check your connection and try again.'); return; }
  if (!o) return;
  closeSheet();
  if (location.hash !== `#look-${o.look_id}`) location.hash = `#look-${o.look_id}`; else render();
  if (study) setTimeout(() => openStudyOfLook(o.id), 0);
  else toast(isNew ? `Added ${o.look_id}` : 'Saved');
}
actions['look-save'] = () => save(false);
actions['look-save-study'] = () => save(true);
