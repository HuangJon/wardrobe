/** The lookbook: outfits as cards; each look's pieces by layer, how they're worn, scores and wears. */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, SHAPE, openSheet, openChild, sheetHead, closeSheet, failed, toast, today, fmtDate, send } from './dom.js';
import { compareIds, uuid, groupOf } from '../core/ids.js';
import { mainPhoto } from '../core/photos.js';
import { fmtLength } from '../core/units.js';
import { nextLookId } from '../core/handoff.js';
import { LOOK_STATUS, ROLE_NAMES, ROLE_ORDER, lookPieces, lookReadiness, howWorn, newLookWrites } from '../core/looks.js';
import { wearWrites } from '../core/wear.js';
import { unit } from './prefs.js';
import { photoImg } from './images.js';

const d = () => A.repo.data;
const live = () => d().outfits.filter(o => !o.deleted);
const STATE_PILL = { owned: '', arriving: '<span class="pill">Arriving</span>', new: '<span class="pill accent">Not owned</span>', gone: '<span class="pill warn">No longer here</span>' };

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
function pictureHtml(o, big = false) {
  const p = lookPicture(o);
  if (p.kind !== 'pieces') return `<div class="look-pic">${photoImg(big ? p.a.object_key : p.a.thumb_key, `${o.name}`)}<span class="look-tag">${p.kind === 'render' ? 'Render' : 'Worn'}</span></div>`;
  return `<div class="look-pic mosaic n${p.pieces.length}${big ? ' big' : ''}">${p.pieces.map(x => {
    const m = x.g && mainPhoto(x.g.id, d().garment_assets, d().assets);
    return `<span class="tone-${x.g ? esc(groupOf(x.g.category)) : 'acc'}">${m ? photoImg(m.thumb_key, '') : x.g ? svg(SHAPE[groupOf(x.g.category)]) : `<span class="tiny new-name">${esc(x.item.aspirational)}</span>`}</span>`;
  }).join('')}</div>`;
}

export function lookbookScreen() {
  const f = A.looks ||= { status: 'all' };
  const all = live().sort((a, b) => compareIds(b.look_id, a.look_id));
  const shown = all.filter(o => f.status === 'all' || o.status === f.status);
  return `<header class="screen-head row between"><div><span class="label">${all.length} looks</span><h1>Lookbook</h1></div>
      <button type="button" class="btn small" data-action="new-look">${svg(ICON.plus)} New look</button></header>
    <div class="seg" role="group" aria-label="Kind of look">
      <button type="button" data-action="looks-status" data-key="all" aria-pressed="${f.status === 'all'}">All</button>
      ${Object.entries(LOOK_STATUS).map(([k, v]) => `<button type="button" data-action="looks-status" data-key="${k}" aria-pressed="${f.status === k}">${v} <span class="count">${all.filter(o => o.status === k).length}</span></button>`).join('')}
    </div>
    ${shown.length ? `<div class="cards" data-testid="looks">${shown.map(o => {
      const r = lookReadiness(lookPieces(o, d()));
      return `<a class="card" href="#look-${esc(o.look_id)}" data-testid="look-card">${pictureHtml(o)}
        <div class="card-text"><b class="card-name">${esc(o.name)}</b><span class="tiny muted">${esc(o.look_id)} · ${esc(LOOK_STATUS[o.status])}</span></div>
        ${r.blockers.length ? `<div class="badges">${r.blockers.map(b => `<span class="pill">${esc(b)}</span>`).join('')}</div>` : ''}</a>`;
    }).join('')}</div>`
      : `<section class="panel empty"><h2>${all.length ? 'Nothing here' : 'No looks yet'}</h2><p class="muted">${all.length ? 'Try another filter.' : 'Make one from pieces you own with “New look”, or save an outfit idea from a study.'}</p></section>`}`;
}
actions['looks-status'] = el => { A.looks.status = el.dataset.key; render(); };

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
      <p class="small" data-testid="look-wears">${wears.length ? `Worn ${wears.length} time${wears.length === 1 ? '' : 's'} · last ${esc(fmtDate(wears[0].worn_on))}` : 'Not worn yet.'}</p></div>
    <div class="row wrap gap8">
      ${r.wearable ? `<button type="button" class="btn primary" data-action="look-worn" data-id="${o.id}" ${wornToday ? 'disabled' : ''}>${wornToday ? 'Logged as worn today' : 'I’m wearing this today'}</button>` : `<p class="small nudge">Can’t wear it as is yet: ${esc(r.blockers.join(', '))}.</p>`}
      <button type="button" class="btn" data-action="study-from-outfit" data-id="${o.id}">Make a focused study</button>
    </div>
    <section class="stack" aria-labelledby="lp"><h2 id="lp">Pieces</h2>
      <ol class="look-pieces" data-testid="look-pieces">${pieces.map(x => {
        const m = x.g && mainPhoto(x.g.id, d().garment_assets, d().assets);
        const how = howWorn(x.item, mm => fmtLength(mm, u));
        return `<li class="look-piece">${x.g ? `<a class="lp-pic tone-${esc(groupOf(x.g.category))}" href="#g-${esc(x.g.catalogue_id)}">${m ? photoImg(m.thumb_key, '') : svg(SHAPE[groupOf(x.g.category)])}</a>` : '<span class="lp-pic tone-acc"></span>'}
          <div class="stack tight grow"><span class="tiny muted">${esc(ROLE_NAMES[x.item.role] || x.item.role)}</span>
            <span>${x.g ? `<a href="#g-${esc(x.g.catalogue_id)}"><b>${esc(x.g.catalogue_id)}</b></a> ${esc(x.g.name)}` : `<b>${esc(x.item.aspirational)}</b>`} ${STATE_PILL[x.state]}</span>
            ${how ? `<span class="tiny">${esc(how)}</span>` : ''}</div></li>`;
      }).join('')}</ol>
      <p class="tiny muted">Lengths marked “simulated” are how a study pictured it, not a measurement.</p>
    </section>
    <section class="panel pad stack" aria-labelledby="ls"><h2 id="ls">Your scores</h2>
      <div class="scores two">${SCORES.map(([k, label]) => `<label class="f"><span>${label}</span><select id="lsc-${k}" data-change="look-score" data-id="${o.id}" data-k="${k}"><option value="">–</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${ev[k] === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="tiny muted">Kept apart on purpose. “How it really fits” only after wearing it; renders are scored on their study.</p>
    </section>
    ${o.notes ? `<p class="small">${esc(o.notes)}</p>` : ''}`;
}

changes['look-score'] = el => {
  const value = el.value ? Number(el.value) : null;
  const ev = d().evaluations.find(e => e.outfit_id === el.dataset.id && !e.deleted);
  send(ev ? A.repo.apply({ update: [{ table: 'evaluations', id: ev.id, revision: ev.revision, fields: { [el.dataset.k]: value, rated_on: today() } }] })
    : A.repo.apply({ insert: { evaluations: [{ id: uuid(), outfit_id: el.dataset.id, [el.dataset.k]: value, rated_on: today() }] } }));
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

/* ---------- Making and editing a look ---------- */
actions['new-look'] = () => openLookForm(null);
actions['edit-look'] = el => openLookForm(d().outfits.find(o => o.id === el.dataset.id));

function openLookForm(o) {
  const items = o ? lookPieces(o, d()).map(x => ({ itemId: x.item.id, garment: x.g, aspirational: x.item.aspirational, role: x.item.role, styling: x.item.styling || '' })) : [];
  A.form = { o, name: o?.name || '', occasion: o?.occasion || '', status: o?.status || 'concept', items, q: '', newText: '' };
  openChild({ kind: 'look-form' }, drawLookForm);
}

function drawLookForm() {
  const f = A.form, q = f.q.trim().toLowerCase();
  const taken = new Set(f.items.filter(i => i.garment).map(i => i.garment.id));
  const found = q ? d().garments.filter(g => !g.deleted && !taken.has(g.id) && ['owned', 'arriving'].includes(g.status) && `${g.catalogue_id} ${g.name} ${g.colour || ''}`.toLowerCase().includes(q)).sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id)).slice(0, 12) : [];
  const problem = !f.name.trim() ? 'Give the look a name.' : !f.items.length ? 'Add at least one piece.' : '';
  openSheet(`<div class="sheet">${sheetHead(f.o ? `Edit ${f.o.look_id}` : 'New look')}
    <div class="sheet-body">
      <label class="f"><span>Name</span><input id="lookName" maxlength="80" value="${esc(f.name)}" data-input="look-field" data-field="name" placeholder="Quiet tonal, weekend"></label>
      <label class="f"><span>Occasion (optional)</span><input id="lookOccasion" maxlength="60" value="${esc(f.occasion)}" data-input="look-field" data-field="occasion" placeholder="Office, dinner"></label>
      <div class="stack tight"><span class="flabel">Kind</span><div class="seg" role="group">${Object.entries(LOOK_STATUS).map(([k, v]) => `<button type="button" data-action="look-status" data-v="${k}" aria-pressed="${f.status === k}">${v}</button>`).join('')}</div></div>
      <div class="stack tight"><span class="flabel">Pieces</span>
        ${f.items.map((it, i) => `<div class="panel pad stack tight" data-testid="look-form-piece"><div class="row between"><b>${it.garment ? `${esc(it.garment.catalogue_id)} ${esc(it.garment.name)}` : esc(it.aspirational)}</b><button type="button" class="x" data-action="look-remove" data-i="${i}" aria-label="Remove">×</button></div>
          <div class="row gap8"><select id="role-${i}" data-change="look-role" data-i="${i}" aria-label="Layer">${ROLE_ORDER.map(r => `<option value="${r}" ${it.role === r ? 'selected' : ''}>${ROLE_NAMES[r]}</option>`).join('')}</select>
          <input id="sty-${i}" class="grow" maxlength="60" value="${esc(it.styling)}" data-input="look-styling" data-i="${i}" placeholder="How: tucked, open, cuffed" aria-label="How it’s worn"></div></div>`).join('')}
        <label class="search">${svg(ICON.search)}<input id="lookSearch" type="search" placeholder="Add a piece by ID, name or colour" value="${esc(f.q)}" data-input="look-q" aria-label="Find a piece"></label>
        ${found.length ? `<div class="chips wrap" data-testid="look-found">${found.map(g => `<button type="button" class="chip" data-action="look-add" data-id="${g.id}">${esc(g.catalogue_id)} <span class="muted">${esc(g.name)}</span></button>`).join('')}</div>` : ''}
        <div class="row gap8"><input id="lookNew" class="grow" maxlength="100" value="${esc(f.newText)}" data-input="look-field" data-field="newText" placeholder="A piece you don’t own yet" aria-label="A piece you don’t own yet"><button type="button" class="btn small" data-action="look-add-new">Add</button></div>
      </div>
    </div>
    <div class="sheet-foot"><p class="why tiny">${esc(problem)}</p><button type="button" class="btn primary" data-action="look-save" ${problem ? 'disabled' : ''}>${f.o ? 'Save the look' : `Add ${nextLookId(d().outfits)} with ${f.items.length} piece${f.items.length === 1 ? '' : 's'}`}</button></div>
  </div>`);
}
const keepFocus = id => { const b = document.getElementById(id); if (b) { b.focus(); b.setSelectionRange?.(b.value.length, b.value.length); } };
inputs['look-field'] = el => {
  A.form[el.dataset.field] = el.value;
  if (el.dataset.field === 'name') { drawLookForm(); keepFocus('lookName'); }
};
inputs['look-q'] = el => { A.form.q = el.value; drawLookForm(); keepFocus('lookSearch'); };
inputs['look-styling'] = el => { A.form.items[Number(el.dataset.i)].styling = el.value; };
changes['look-role'] = el => { A.form.items[Number(el.dataset.i)].role = el.value; };
actions['look-status'] = el => { A.form.status = el.dataset.v; drawLookForm(); };
actions['look-remove'] = el => { A.form.items.splice(Number(el.dataset.i), 1); drawLookForm(); };
actions['look-add'] = el => {
  const g = d().garments.find(x => x.id === el.dataset.id);
  const w = newLookWrites({ id: 'x', look_id: 'x', name: 'x', pieces: [{ garment: g }], uid: () => 'x' });
  A.form.items.push({ garment: g, role: w.insert.outfit_items[0].role, styling: '' });
  A.form.q = '';
  drawLookForm();
};
actions['look-add-new'] = () => {
  const t = A.form.newText.trim();
  if (!t) return;
  A.form.items.push({ aspirational: `NEW: ${t.replace(/^NEW:\s*/i, '')}`.slice(0, 120), role: 'accessory', styling: '' });
  A.form.newText = '';
  drawLookForm();
};

actions['look-save'] = async () => {
  const f = A.form;
  const layers = {};
  const pieces = f.items.map(it => ({ ...it, layer: (layers[it.role] = (layers[it.role] ?? -1) + 1) }));
  if (!f.o) {
    const id = uuid(), look_id = nextLookId(d().outfits);
    const w = newLookWrites({ id, look_id, name: f.name, occasion: f.occasion, status: f.status, pieces: pieces.map(p => (p.garment ? { garment: p.garment, role: p.role } : { aspirational: p.aspirational, role: p.role })), uid: uuid });
    if (w.error) { failed(w.error); return; }
    w.insert.outfit_items.forEach((row, i) => { row.styling = pieces[i].styling.trim().slice(0, 60) || null; row.layer_order = pieces[i].layer; });
    closeSheet();
    try { await A.repo.apply(w); } catch { failed('The look couldn’t be saved. Check your connection and try again.'); return; }
    location.hash = `#look-${look_id}`;
    toast(`Added ${look_id}`);
    return;
  }
  const o = f.o, existing = d().outfit_items.filter(i => i.outfit_id === o.id && !i.deleted);
  const update = [], insert = [];
  const fields = { name: f.name.trim().slice(0, 80), occasion: f.occasion.trim().slice(0, 60) || null, status: f.status };
  if (Object.entries(fields).some(([k, v]) => (o[k] ?? null) !== v)) update.push({ table: 'outfits', id: o.id, revision: o.revision, fields });
  for (const p of pieces) {
    const row = { role: p.role, layer_order: p.layer, styling: p.styling.trim().slice(0, 60) || null };
    const old = p.itemId && existing.find(i => i.id === p.itemId);
    if (old) { if (Object.entries(row).some(([k, v]) => (old[k] ?? null) !== v)) update.push({ table: 'outfit_items', id: old.id, revision: old.revision, fields: row }); }
    else insert.push({ id: uuid(), outfit_id: o.id, ...(p.garment ? { garment_id: p.garment.id } : { aspirational: p.aspirational }), ...row });
  }
  for (const old of existing) if (!pieces.some(p => p.itemId === old.id)) update.push({ table: 'outfit_items', id: old.id, revision: old.revision, fields: { deleted: true } });
  closeSheet();
  try { await A.repo.apply({ insert: { outfit_items: insert }, update }); } catch { failed('The look couldn’t be saved. Check your connection and try again.'); return; }
  render();
  toast('Saved');
};
