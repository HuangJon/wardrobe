/** Small shared helpers for building and updating the page. */
import { A } from './state.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const svg = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const val = id => document.getElementById(id)?.value ?? '';

export const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  ruler: '<rect x="3" y="8" width="18" height="8" rx="1.500"/><path d="M7 8v3M11 8v4M15 8v3M19 8v2"/>',
  scissors: '<circle cx="6" cy="7" r="2.500"/><circle cx="6" cy="17" r="2.500"/><path d="M8 8.500L20 18M8 15.500L20 6"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.800"/><path d="M21 16l-5-5-9 8"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.5"/>',
  spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M6 18l3-3M15 9l3-3"/>',
  shirt: '<path d="M8 4.500l3 1.500h2l3-1.500 4.500 3.500-2.500 3-2-1.200V20H8V9.800L6 11 3.500 8z"/>',
  looks: '<rect x="4" y="3" width="11" height="15" rx="1.500"/><path d="M18 6.500l2 .6-3.600 13.400-8-2.200"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
};
/** Simple garment outlines, drawn while a piece has no photo yet. */
export const SHAPE = {
  tops: '<path d="M8 4.500l3 1.500h2l3-1.500 4.500 3.500-2.500 3-2-1.200V20H8V9.800L6 11 3.500 8z"/>',
  outer: '<path d="M8.500 3.500L12 6l3.500-2.500L20 6l1 14H3L4 6zM12 6v14"/>',
  bottoms: '<path d="M7 3.500h10l1.500 17h-4L12 9l-2.500 11.500h-4z"/>',
  shoes: '<path d="M3 16v-4.500c3 0 5.500-1 7-3h3c1.500 3 4.500 4.500 7.500 5 .5.300.5 1 .5 2.500z"/>',
  bags: '<path d="M5 9h14l1 11H4zM9 9a3 3 0 0 1 6 0"/>',
  acc: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.500"/>',
};

export const fmtDate = d => {
  const x = new Date(`${d}T12:00:00`);
  return Number.isNaN(+x) ? esc(d) : x.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
};

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};


/* ---------- Sheets and messages ---------- */
const sheet = () => document.getElementById('dlg');
const toastEl = () => document.getElementById('toast');
const parkToast = () => { const t = toastEl(); if (t.parentElement !== document.body) document.body.appendChild(t); };

export function openSheet(html) {
  const d = sheet(), t = toastEl();
  // A message showing over this popup (with its Undo) stays put through a redraw: everything else
  // is replaced around it, so it never leaves the page and never ends up hidden behind the popup.
  const keepToast = d.open && !t.hidden && t.parentElement === d;
  if (!keepToast) parkToast();
  // Redrawing the same popup (new data arrived) keeps its scroll position.
  const before = d.open ? { title: d.querySelector('.sheet-head h2')?.textContent, top: d.querySelector('.sheet-body')?.scrollTop || 0 } : null;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  // On a phone the footer steps aside for the keyboard; a small copy of its button waits in the header.
  const foot = tpl.content.querySelector('.sheet-foot .btn.primary'), right = tpl.content.querySelector('.sheet-right');
  if (foot && right && !right.children.length) right.innerHTML = `<button type="button" class="btn small primary head-save" data-action="head-save"${foot.disabled ? ' disabled' : ''}>${foot.textContent.length > 12 ? 'Save' : esc(foot.textContent)}</button>`;
  for (const child of [...d.childNodes]) if (child !== t) child.remove();
  d.prepend(tpl.content);
  if (!d.open) d.showModal();
  else if (before && d.querySelector('.sheet-head h2')?.textContent === before.title) {
    const body = d.querySelector('.sheet-body');
    if (body) body.scrollTop = before.top;
  }
}
/**
 * Redraws part of the page without losing what the person was doing there: anything typed or
 * picked but not saved yet, and where their cursor is. New data can arrive at any moment.
 */
const isBox = el => el.type === 'checkbox' || el.type === 'radio';
const shown = el => (isBox(el) ? el.defaultChecked : el.tagName === 'SELECT' ? [...el.options].filter(o => o.defaultSelected).map(o => o.value).join() : el.defaultValue);
const current = el => (isBox(el) ? el.checked : el.value);
const changedByPerson = el => (el.tagName === 'SELECT' ? [...el.options].some(o => o.selected !== o.defaultSelected) : current(el) !== shown(el));
/**
 * The box being typed in always keeps its text. Other changed boxes keep theirs only while the
 * saved value underneath is unchanged, so a save (or someone else's edit) shows through.
 */
export function redrawKeeping(box, draw) {
  const active = document.activeElement;
  const kept = [...box.querySelectorAll('input[id], textarea[id], select[id]')]
    .filter(el => el === active || changedByPerson(el))
    .map(el => ({ id: el.id, focused: el === active, was: shown(el), value: current(el) }));
  const focus = active && box.contains(active) && active.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
  draw();
  for (const k of kept) {
    const el = document.getElementById(k.id);
    if (!el || !box.contains(el) || (!k.focused && shown(el) !== k.was)) continue;
    if (isBox(el)) el.checked = k.value;
    else if (el.tagName !== 'SELECT' || [...el.options].some(o => o.value === k.value)) el.value = k.value;
  }
  const el = focus && document.getElementById(focus.id);
  if (el && box.contains(el) && document.activeElement !== el) {
    el.focus({ preventScroll: true });
    try { if (focus.start != null) el.setSelectionRange(focus.start, focus.end); } catch { /* not a text box */ }
  }
}
/** Redraws the open popup with the latest data. */
const LIVE = ['import', 'photo', 'overview', 'to-tag', 'restore', 'focused', 'intake', 'intake-step'];
export function refreshOpenSheet() {
  const d = sheet();
  if (!d.open || !A.sheet || !LIVE.includes(A.sheet.kind) || !drawers[A.sheet.kind]) return;
  redrawKeeping(d, drawers[A.sheet.kind]);
}
// Only forms that opt in with protect() are guarded against being closed by accident.
const SKIP = new Set(['initialDraft', 'draftKeys', 'saving', 'saveError', 'isDirty']);
// Saved rows stand in by their id, so fresh data arriving underneath doesn't look like an edit.
const plain = (k, v) => (v instanceof Set ? [...v].sort() : v instanceof Map ? [...v.keys()] : v && typeof v === 'object' && 'revision' in v && v.id ? v.id : v);
const snapshot = (f, keys) => JSON.stringify((keys || Object.keys(f).filter(k => !SKIP.has(k)).sort()).map(k => [k, f[k]]), plain);
/**
 * Guards a popup's form: Back, Escape, tapping outside, leaving the screen or closing the tab ask
 * before throwing away what was typed. keys: only these count as edits; isDirty: a custom test.
 */
export function protect(form, { keys = null, isDirty = null } = {}) {
  form.draftKeys = keys;
  if (isDirty) form.isDirty = isDirty;
  form.initialDraft = snapshot(form, keys);
  return form;
}
function protectedForms(all) {
  return [...new Set([A.form, ...(all ? (A.sheetStack || []).map(s => s.form) : [])])]
    .filter(f => typeof f?.initialDraft === 'string');
}
function draftDirty(f) {
  if (f.isDirty) return Boolean(f.isDirty(f));
  return snapshot(f, f.draftKeys) !== f.initialDraft;
}
export function hasUnsavedDraft() {
  return protectedForms(true).some(f => f.saving || draftDirty(f));
}
export function canDismissDraft(all = false) {
  const forms = protectedForms(all);
  if (forms.some(f => f.saving)) {
    toast('Still saving. Keep this form open until it finishes.');
    return false;
  }
  return !forms.some(draftDirty) || window.confirm('Discard your unsaved changes?');
}
export function closeSheet() {
  const d = sheet();
  A.form = null;
  A.sheet = null;
  A.sheetStack = [];
  parkToast();
  if (d.open) d.close();
  d.innerHTML = '';
}

/*
 * Popups opened from another popup remember where they came from, so the back arrow returns
 * there (a category, then Add spending, then back to the category). Each kind of popup
 * registers how to draw itself.
 */
const drawers = {};
export const registerSheet = (kind, draw) => { drawers[kind] = draw; };
/** Opens a popup on top of the one showing now, if any, so Back returns to it. */
export function openChild(next, draw, form) {
  if (A.sheet && sheet().open) A.sheetStack = [...(A.sheetStack || []), { sheet: A.sheet, form: A.form }];
  // The new popup's state is set only after the one underneath has been put aside, so Back finds it intact.
  if (form !== undefined) A.form = form;
  A.sheet = next;
  draw();
}
/** Back to the popup underneath, or closed when there isn't one. */
export function sheetBack() {
  const prev = (A.sheetStack || []).at(-1);
  if (!prev || !drawers[prev.sheet.kind]) { closeSheet(); return; }
  A.sheetStack = A.sheetStack.slice(0, -1);
  A.sheet = prev.sheet;
  A.form = prev.form;
  drawers[prev.sheet.kind]();
}
/** After saving: back to where this popup was opened from, or closed. */
export const finishSheet = () => ((A.sheetStack || []).length ? sheetBack() : closeSheet());

const BACK = '<path d="M15 5l-7 7 7 7"/>';
/** Every popup has a back arrow on the left: to the popup underneath, or out to the screen. */
/**
 * The in-app trail of screens, newest last, so a screen's ← goes back to where you came from (a
 * piece opened from a look goes back to the look), and to its section's main page when opened directly.
 */
const trail = [];
export function noteScreen(hash) {
  const h = hash || '#closet';
  if (trail.length > 1 && trail[trail.length - 2] === h) trail.pop(); // went back
  else if (trail[trail.length - 1] !== h) trail.push(h);
  if (trail.length > 50) trail.splice(0, trail.length - 50);
}
/** Where ← leads: the screen before, if it was in the app, else this section's main page. */
export const backTarget = fallback => (trail.length > 1 ? trail[trail.length - 2] : fallback);
/** A screen's ←: names where it leads, and steps back through the browser so Forward still works. */
export function backButton(fallback, fallbackLabel) {
  const to = backTarget(fallback);
  const label = to === fallback ? fallbackLabel : `Back to ${placeName(to)}`;
  return `<a class="icon-btn" href="${esc(to)}" data-action="nav-back" data-fallback="${esc(fallback)}" aria-label="${esc(label)}" data-testid="nav-back">${svg(ICON.back)}</a>`;
}
const placeName = h => { const m = /^#(g|look|st)-(.+)$/.exec(h); return m ? m[2] : ({ '#looks': 'the lookbook', '#studio': 'Studio', '#settings': 'Settings' }[h] || 'the closet'); };
export function goBack(fallback) {
  if (trail.length > 1) history.back();
  else location.hash = fallback;
}

export const sheetHead = (title, right = '') => `<div class="sheet-head"><button type="button" class="btn small back-btn" data-action="sheet-back" aria-label="Back">${svg(BACK)}<span>Back</span></button><h2>${esc(title)}</h2><div class="sheet-right">${right}</div></div>`;

let toastTimer;
/** A short message; with a function, it gets a button (Undo, or another label like Report). */
export function toast(message, undo, label = 'Undo') {
  const el = toastEl(), d = sheet();
  el.innerHTML = `<span>${esc(message)}</span>${undo ? `<button type="button" data-action="undo">${esc(label)}</button>` : ''}`;
  el.hidden = false;
  A.undo = undo || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; A.undo = null; }, undo ? 7000 : 3500);
  if (d.open) d.appendChild(el); else parkToast();
}

/** Runs a write without waiting. Offline writes stay open until reconnecting, so only failure is reported. */
export const whyFailed = e => (e?.code === 'conflict' ? 'That changed somewhere else, so your change wasn’t saved. The latest version is showing; try again.'
  : e?.code === '42501' || e?.code === 'permission-denied' ? 'That change was refused. Check that you’re signed in.'
  : 'That change didn’t save. Check your connection and try again.');
export function send(promise) {
  return promise.catch(e => failed(whyFailed(e)));
}
/**
 * Saves with the popup still open: its button says Saving… and ignores more taps, and if the save
 * fails the popup stays with everything typed and says why. Resolves true when it saved.
 */
export async function saveFromSheet(write) {
  const f = A.form;
  if (!f || f.saving) return false;
  const btn = () => sheet().querySelector('.sheet-foot .btn.primary');
  const b = btn(), label = b?.textContent;
  f.saving = true; f.saveError = '';
  if (b) { b.disabled = true; b.textContent = 'Saving…'; }
  try { await write(); return true; }
  catch (e) {
    f.saveError = `${whyFailed(e)} What you typed is still here.`;
    failed(f.saveError);
    return false;
  } finally {
    f.saving = false;
    const now = btn();
    if (A.form === f && now && now.textContent === 'Saving…') { now.disabled = false; now.textContent = label; }
  }
}

/** Saves a text file to the phone or computer. The preview can't save files, so it says so. */
export function downloadFile(name, text, type = 'text/csv') {
  if (A.preview) { toast('Saving files works in the real app.'); return; }
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Something didn't work: say so, with a Report button that opens Send feedback already saying
 * what failed. The feedback popup registers itself here, so this file doesn't depend on it.
 */
export function failed(message) {
  toast(message, A.openFeedback ? () => A.openFeedback({ about: message }) : undefined, 'Report');
}
