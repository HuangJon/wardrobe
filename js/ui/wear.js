/** Today's outfit: a photo (or not) and the pieces in it. That's the wear log. */
import { A, actions, changes, inputs, render } from './state.js';
import { esc, svg, ICON, openSheet, openChild, sheetHead, closeSheet, failed, toast, today, fmtDate, registerSheet, protect, saveFromSheet } from './dom.js';
import { uuid } from '../core/ids.js';
import { fmtMoney, totalCost } from '../core/units.js';
import { wearStats, coverage, toTag, recentSets, tagSuggestions, wearWrites, retagWrites, piecesByEvent } from '../core/wear.js';
import { openPicker } from './picker.js';
import { preparePhoto, photoImg, showPhotos } from './images.js';
import { storeNewPhoto, clearPhotoToAdd } from './photos.js';
import { matchLooks, coreOf } from '../core/look-match.js';
import { openLookForm } from './looks.js';
import { chooseFiles } from './drop.js';

const d = () => A.repo.data;
const gById = id => d().garments.find(g => g.id === id);

/* ---------- Starting points ---------- */
actions['outfit-photo'] = () => { const el = document.getElementById('outfitInput'); el.value = ''; chooseFiles(el); };
actions['worn-today'] = () => openOutfit({ prep: null });
changes['outfit-picked'] = async el => {
  const file = el.files?.[0];
  el.value = '';
  if (!file) return;
  try { openOutfit({ prep: await preparePhoto(file) }); } catch (e) { failed(`${file.name}: ${e.reason || 'couldn’t be read'}`); }
};

/** The form for one day: new (prep given or null) or an existing event to tag. */
function openOutfit({ prep = null, event = null }) {
  const chosen = event ? (piecesByEvent(d()).get(event.id) || []) : [];
  const day = event?.worn_on || (prep?.capturedOn && prep.capturedOn <= today() ? prep.capturedOn : today());
  openChild({ kind: 'outfit' }, drawOutfit, protect({ prep, event, day, note: event?.note || '', chosen: new Set(chosen), q: '' }, { keys: ['day', 'note', 'chosen'], isDirty: f => Boolean(f.prep) || JSON.stringify([f.day, f.note, [...f.chosen].sort()]) !== f.start }));
  A.form.start = JSON.stringify([A.form.day, A.form.note, [...A.form.chosen].sort()]);
}
registerSheet('outfit', () => drawOutfit());

function chip(g, on) {
  return `<button type="button" class="chip" data-action="outfit-toggle" data-id="${g.id}" aria-pressed="${on}">${esc(g.catalogue_id)} <span class="muted">${esc(g.name)}</span></button>`;
}

function drawOutfit() {
  const f = A.form, t = today();
  const photo = f.prep ? `<img class="outfit-pic" src="${f.prep.previewUrl}" alt="Today’s outfit">`
    : f.event?.asset_id ? (() => { const a = d().assets.find(x => x.id === f.event.asset_id); return a ? `<div class="outfit-pic">${photoImg(a.object_key, 'Outfit photo')}</div>` : ''; })() : '';
  const sugg = tagSuggestions(d(), t).filter(g => !f.chosen.has(g.id));
  const sets = f.event ? [] : recentSets(d(), 3);
  const n = f.chosen.size;
  const hasPhoto = Boolean(f.prep || f.event?.asset_id);
  const label = f.event ? (n ? `Save ${n} piece${n === 1 ? '' : 's'}` : 'Leave it to tag later')
    : n ? `Log ${n} piece${n === 1 ? '' : 's'} as worn ${f.day === t ? 'today' : fmtDate(f.day)}` : hasPhoto ? 'Save the photo, tag later' : 'Choose the pieces first';
  openSheet(`<div class="sheet">${sheetHead(f.event ? 'Tag the outfit' : hasPhoto ? 'Today’s outfit' : 'Worn today')}
    <div class="sheet-body">
      ${photo}
      <label class="f"><span>Day</span><input type="date" id="outfitDay" max="${t}" value="${esc(f.day)}" data-change="outfit-day" ${f.event ? 'disabled' : ''}></label>
      ${n ? `<div class="stack tight"><span class="flabel">In this outfit</span><div class="chips wrap" data-testid="outfit-chosen">${[...f.chosen].map(gById).filter(Boolean).map(g => chip(g, true)).join('')}</div></div>` : ''}
      ${sets.length ? `<div class="stack tight"><span class="flabel">Same as</span>${sets.map((s, i) => `<button type="button" class="btn small same-as" data-action="outfit-same" data-i="${i}">${esc(fmtDate(s.event.worn_on))} · ${esc(s.garmentIds.map(id => gById(id)?.catalogue_id).filter(Boolean).join(' + '))}</button>`).join('')}</div>` : ''}
      ${sugg.length ? `<div class="stack tight"><span class="flabel">Worn lately</span><div class="chips wrap">${sugg.map(g => chip(g, false)).join('')}</div></div>` : ''}
      <button type="button" class="btn" data-action="outfit-pick">${svg(ICON.search)} Choose pieces</button>
      <label class="f"><span>Note (optional)</span><input id="outfitNote" maxlength="200" value="${esc(f.note)}" data-input="outfit-note" placeholder="Dinner, rain, office"></label>
      ${hasPhoto ? '<p class="tiny muted">The photo is kept as an outfit photo; it never counts as how a piece fits.</p>' : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-action="outfit-save" ${!n && !hasPhoto && !f.event ? 'disabled' : ''}>${esc(label)}</button></div>
  </div>`);
  showPhotos(document.getElementById('dlg'));
}

actions['outfit-toggle'] = el => { const s = A.form.chosen; if (s.has(el.dataset.id)) s.delete(el.dataset.id); else s.add(el.dataset.id); A.form.q = ''; drawOutfit(); };
actions['outfit-same'] = el => { const s = recentSets(d(), 3)[Number(el.dataset.i)]; for (const id of s.garmentIds) if (gById(id) && !gById(id).deleted) A.form.chosen.add(id); drawOutfit(); };
changes['outfit-day'] = el => { if (el.value) A.form.day = el.value; drawOutfit(); };
inputs['outfit-note'] = el => { A.form.note = el.value; };
actions['outfit-pick'] = () => openPicker({
  title: 'What are you wearing?', selected: [...A.form.chosen],
  done: ids => { A.form.chosen = new Set(ids); drawOutfit(); },
});

actions['outfit-save'] = async () => {
  const f = A.form, ids = [...f.chosen];
  if (f.event) {
    const w = retagWrites(d(), f.event, ids, uuid);
    const noteChanged = (f.note.trim() || null) !== (f.event.note || null);
    const ok = await saveFromSheet(async () => {
      await A.repo.apply({ insert: w.insert, update: w.update.filter(u => u.table !== 'wear_events') });
      const ev = d().wear_events.find(e => e.id === f.event.id);
      const fields = { ...(w.update.find(u => u.table === 'wear_events')?.fields || {}), ...(noteChanged ? { note: f.note.trim().slice(0, 200) || null } : {}) };
      if (Object.keys(fields).length) await A.repo.apply({ update: [{ table: 'wear_events', id: ev.id, revision: ev.revision, fields }] });
    });
    if (!ok) return;
    if (A.form === f) closeSheet();
    if (f.event.asset_id) await clearPhotoToAdd(ids);
    render();
    toast(ids.length ? `Tagged ${ids.length} piece${ids.length === 1 ? '' : 's'}` : 'Left to tag later');
    return;
  }
  const id = uuid();
  const check = wearWrites({ id, worn_on: f.day, asset_id: f.prep ? 'pending' : null, garmentIds: ids, note: f.note, uid: uuid, today: today() });
  if (check.error) { failed(check.error); return; }
  closeSheet();
  let asset = null;
  if (f.prep) {
    toast('Saving the photo…');
    try { asset = await storeNewPhoto(f.prep, { type: 'outfit', source: 'My photo', captured_on: f.prep.capturedOn || f.day }); } catch { failed('The photo didn’t upload. Nothing was logged; try again.'); return; }
  }
  // The same clothes and shoes as a look: this day counts for that look (extras can differ).
  const match = matchLooks(d(), ids), look = match.same[0] || null;
  try { await A.repo.apply(wearWrites({ id, worn_on: f.day, asset_id: asset?.id || null, outfit_id: look?.id || null, garmentIds: ids, note: f.note, uid: uuid, today: today() })); } catch { failed('That didn’t save. Check your connection and try again.'); return; }
  if (asset) await clearPhotoToAdd(ids);
  render();
  if (look) { toast(`Logged as ${look.look_id} ${look.name}`); return; }
  const core = coreOf(ids, d());
  if (core.length >= 2) {
    const close = match.close[0]?.o;
    toast(`Logged ${ids.length} piece${ids.length === 1 ? '' : 's'} as worn`, () => openLookForm(null, { pieces: ids.map(gById).filter(Boolean), name: close ? `${close.name}, variation` : '', variantOf: close?.id || null }), 'Save as a look');
    return;
  }
  toast(ids.length ? `Logged ${ids.length} piece${ids.length === 1 ? '' : 's'} as worn` : 'Saved. It’s in “to tag” on the Closet');
};

/* ---------- To tag ---------- */
actions['open-to-tag'] = () => openChild({ kind: 'to-tag' }, drawToTag);
registerSheet('to-tag', () => drawToTag());
function drawToTag() {
  const list = toTag(d());
  openSheet(`<div class="sheet">${sheetHead('Outfit photos to tag')}
    <div class="sheet-body">${list.length ? `<div class="thumbs wrap-thumbs">${list.map(e => { const a = d().assets.find(x => x.id === e.asset_id);
      return `<button type="button" class="thumb" data-action="tag-event" data-id="${e.id}">${a ? photoImg(a.thumb_key, `Outfit ${e.worn_on}`) : ''}<span class="thumb-cap">${esc(fmtDate(e.worn_on))}</span></button>`; }).join('')}</div>`
      : '<p class="muted">All tagged.</p>'}</div></div>`);
  showPhotos(document.getElementById('dlg'));
}
actions['tag-event'] = el => openOutfit({ event: d().wear_events.find(e => e.id === el.dataset.id) });

/* ---------- Bits for other screens ---------- */
/** The Closet's line: what's waiting to be tagged, and how many recent days are logged. */
export function wearBanner() {
  const waiting = toTag(d()).length, c = coverage(d(), today(), 30);
  if (!waiting && !d().wear_events.some(e => !e.deleted)) return '';
  return `<section class="panel pad row between wear-banner" data-testid="wear-banner">
    <span class="small">Logged <b>${c.logged}</b> of the last ${c.days} days</span>
  </section>`;
}

/** The item page's line: worn how often, last when, and cost per wear when there's a price. */
export function wearLine(g) {
  const s = wearStats(d()).get(g.id);
  if (!s) return '<p class="small muted" data-testid="wear-line">Not logged as worn yet.</p>';
  // Cost per wear uses what it cost in all: price plus shipping, duties and fees.
  const price = totalCost(g) > 0 ? totalCost(g) : null;
  const cpw = price && s.count >= 3 ? ` · ${fmtMoney(Math.round(price / s.count))} a wear` : '';
  return `<p class="small" data-testid="wear-line">Worn <b>${s.count}</b> day${s.count === 1 ? '' : 's'} · last ${esc(fmtDate(s.last))}${cpw}</p>`;
}
