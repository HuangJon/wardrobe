/** Starts the app: picks the backend, follows the link, keeps data fresh and draws the screens. */
import { A, actions, inputs, changes, setRender } from './ui/state.js';
import { esc, svg, ICON, closeSheet, sheetBack, canDismissDraft, hasUnsavedDraft, refreshOpenSheet, redrawKeeping, noteScreen, goBack } from './ui/dom.js';
import { closetScreen } from './ui/closet.js';
import { itemScreen } from './ui/item.js';
import { settingsScreen } from './ui/settings.js';
import { studioScreen, studyScreen } from './ui/studio.js';
import './ui/focused.js';
import './ui/wear.js';
import './ui/intake.js';
import './ui/restore.js';
import './ui/bringin.js';
import { pendingConsent, startConsent, consentView } from './ui/consent.js';
import { lookbookScreen, lookScreen } from './ui/looks.js';
import { signInView } from './ui/account.js';
import { openGarmentForm } from './ui/garment-form.js';
import { openAddMenu } from './ui/photos.js';
import { showPhotos } from './ui/images.js';
import { watchForUpdates } from './ui/updates.js';
import { createLocalBackend } from './data/backend-local.js';
import { createSupabaseBackend, loadSupabaseSdk } from './data/backend-supabase.js';
import { createRepository } from './data/repository.js';
import { samplePhotoRows } from './data/sample-photos.js';
import { exampleData } from './data/example.js';
import { APP_NAME } from './config/app.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_JS_VERSION } from './config/supabase.js';

// The preview build runs on this device only, with made-up pieces; the real site uses Supabase.
A.preview = Boolean(globalThis.__FORM_PREVIEW__);
const app = document.getElementById('app'), tabs = document.getElementById('tabs');

/* ---------- Routes ---------- */
function readRoute() {
  const item = /^#g-([A-Z]{2}-\d{2,4})$/.exec(location.hash);
  const study = /^#st-(ST-\d{8}-\d{2})$/.exec(location.hash);
  const look = /^#look-(LOOK-\d{3,5})$/.exec(location.hash);
  A.route = item ? { name: 'item', id: item[1] } : study ? { name: 'study', id: study[1] } : look ? { name: 'look', id: look[1] }
    : location.hash === '#looks' ? { name: 'looks' }
    : location.hash === '#settings' ? { name: 'settings' } : location.hash === '#studio' ? { name: 'studio' } : { name: 'closet' };
}
// Remember list browsing position without dropping the protected draft.
const listScroll = new Map();
const listRoutes = new Set(['closet', 'looks', 'studio', 'settings']);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
addEventListener('hashchange', e => {
  if (!canDismissDraft(true)) {
    if (e.oldURL) history.pushState(history.state, '', e.oldURL);
    return;
  }
  if (listRoutes.has(A.route.name)) listScroll.set(A.route.name, window.scrollY);
  closeSheet();
  readRoute();
  noteScreen(location.hash);
  render();
  scrollTo(0, listRoutes.has(A.route.name) ? (listScroll.get(A.route.name) || 0) : 0);
});
readRoute();
noteScreen(location.hash);
actions['nav-back'] = el => goBack(el.dataset.fallback);

/* ---------- Drawing ---------- */
function drawTabs() {
  if (A.status !== 'ready') { tabs.hidden = true; return; }
  tabs.hidden = false;
  const here = A.route.name === 'settings' ? 'settings' : ['studio', 'study'].includes(A.route.name) ? 'studio' : ['looks', 'look'].includes(A.route.name) ? 'looks' : 'closet';
  tabs.innerHTML = `<div class="tabs-in">
    <a class="tab" href="#closet" ${here === 'closet' ? 'aria-current="page"' : ''}>${svg(ICON.grid)}<span>Closet</span></a>
    <a class="tab" href="#looks" ${here === 'looks' ? 'aria-current="page"' : ''}>${svg(ICON.looks)}<span>Looks</span></a>
    <button type="button" class="tab add-tab" data-action="add-garment" aria-label="Add photos or a piece">${svg(ICON.plus)}<span>Add</span></button>
    <a class="tab" href="#studio" ${here === 'studio' ? 'aria-current="page"' : ''}>${svg(ICON.spark)}<span>Studio</span></a>
    <a class="tab" href="#settings" ${here === 'settings' ? 'aria-current="page"' : ''}>${svg(ICON.gear)}<span>Settings</span></a>
  </div>`;
}

let lastDrawn = null;
function drawScreen() {
  if (A.route.name === 'item') { document.title = `${A.route.id} · ${APP_NAME}`; app.innerHTML = itemScreen(A.route.id); }
  else if (A.route.name === 'studio') { document.title = `Studio · ${APP_NAME}`; app.innerHTML = studioScreen(); }
  else if (A.route.name === 'study') { document.title = `${A.route.id} · ${APP_NAME}`; app.innerHTML = studyScreen(A.route.id); }
  else if (A.route.name === 'looks') { document.title = `Lookbook · ${APP_NAME}`; app.innerHTML = lookbookScreen(); }
  else if (A.route.name === 'look') { document.title = `${A.route.id} · ${APP_NAME}`; app.innerHTML = lookScreen(A.route.id); }
  else if (A.route.name === 'settings') { document.title = `Settings · ${APP_NAME}`; app.innerHTML = settingsScreen(); }
  else { document.title = APP_NAME; app.innerHTML = closetScreen(); }
}
function render() {
  if (A.status === 'signed-out') { document.title = APP_NAME; app.innerHTML = signInView(); lastDrawn = null; drawTabs(); return; }
  if (A.status !== 'ready') return;
  if (A.consent) { document.title = `Allow access · ${APP_NAME}`; app.innerHTML = consentView(); tabs.hidden = true; lastDrawn = null; return; }
  const where = `${A.route.name}:${A.route.id || ''}`;
  // New data can arrive while someone is typing (a search). Redrawing the same screen keeps what
  // they typed and their cursor; a different screen starts fresh.
  if (where !== lastDrawn) { lastDrawn = where; drawScreen(); }
  else redrawKeeping(app, drawScreen);
  drawTabs();
  refreshOpenSheet();
  showPhotos(app);
}
setRender(render);
A.redraw = () => { lastDrawn = null; render(); };

/* ---------- Starting ---------- */
async function startData() {
  A.repo.onChange(() => render());
  await A.repo.load();
  A.status = 'ready';
  const consentId = A.repo.oauth && pendingConsent();
  if (consentId) startConsent(consentId);
  render();
}

/**
 * A preview started before the sample photos existed gets them once, on the example pieces it
 * still has. Remembered, so deleting them doesn't bring them back.
 */
async function addSamplePhotos() {
  if (navigator.webdriver) return;
  const seen = (() => { try { return localStorage.getItem('form:samplePhotos') === '1'; } catch { return false; } })();
  const d = A.repo.data;
  if (seen || d.assets.some(a => a.id === 'sx-1')) return;
  const have = new Set(d.garments.filter(g => !g.deleted).map(g => g.id));
  const rows = samplePhotoRows();
  const links = rows.garment_assets.filter(l => have.has(l.garment_id));
  if (!links.length) return;
  const assets = rows.assets.filter(a => a.type === 'body' || links.some(l => l.asset_id === a.id));
  const outfits = rows.outfits.filter(o => rows.outfit_items.filter(i => i.outfit_id === o.id).every(i => have.has(i.garment_id)) && !d.outfits.some(x => x.look_id === o.look_id));
  const ids = new Set(outfits.map(o => o.id)), keep = new Set(assets.map(a => a.id));
  try {
    await A.repo.apply({ insert: { assets, garment_assets: links, outfits, outfit_items: rows.outfit_items.filter(i => ids.has(i.outfit_id)), asset_links: rows.asset_links.filter(l => ids.has(l.outfit_id) && keep.has(l.asset_id)) } });
    try { localStorage.setItem('form:samplePhotos', '1'); } catch { /* not remembered */ }
    render();
  } catch { /* the preview still works without them */ }
}

async function boot() {
  if (A.preview) {
    const backend = createLocalBackend();
    const keptEmpty = (() => { try { return localStorage.getItem('form:previewEmpty') === '1'; } catch { return false; } })();
    if (backend.isEmpty() && !keptEmpty) backend.reset(exampleData({ samplePhotos: !navigator.webdriver }));
    A.backend = backend;
    A.repo = createRepository(backend);
    A.user = backend.auth.current();
    await startData();
    await addSamplePhotos();
    return;
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    app.innerHTML = '<section class="panel empty"><h2>Not set up yet</h2><p class="muted">The database address hasn’t been added to js/config/supabase.js.</p></section>';
    return;
  }
  try {
    const sdk = await loadSupabaseSdk(SUPABASE_JS_VERSION);
    const backend = createSupabaseBackend({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY }, sdk);
    A.backend = backend;
    A.repo = createRepository(backend);
    A.user = await backend.start();
    backend.auth.onChange(user => {
      // Signed out here or elsewhere: a fresh page drops every private record held in memory.
      if (A.user && !user) { location.replace(location.pathname); return; }
      if (!A.user && user) { A.user = user; startData().catch(showOffline); }
    });
    pendingConsent();
    if (!A.user) { A.status = 'signed-out'; render(); return; }
    await startData();
  } catch (e) { showOffline(e); }
}
function showOffline() {
  app.innerHTML = '<section class="panel empty"><h2>Can’t reach your wardrobe</h2><p class="muted">Check your connection, then reload. Nothing private is kept on this device, so it needs to be online.</p><button type="button" class="btn" data-action="reload">Reload</button></section>';
}

/* ---------- Events ---------- */
actions.reload = () => { if (canDismissDraft(true)) { closeSheet(); location.reload(); } };
actions['sheet-back'] = () => { if (canDismissDraft(false)) sheetBack(); };
actions['close-sheet'] = () => { if (canDismissDraft(true)) closeSheet(); };
actions['add-garment'] = () => openAddMenu();
actions['add-garment-form'] = () => { closeSheet(); openGarmentForm(); };
// The header's Save (shown while typing on a phone) presses the footer's button.
actions['head-save'] = el => el.closest('dialog')?.querySelector('.sheet-foot .btn.primary')?.click();
document.addEventListener('pointerdown', e => { if (e.target.closest?.('.head-save')) e.preventDefault(); });
actions.undo = () => { const u = A.undo; A.undo = null; document.getElementById('toast').hidden = true; u?.(); };

// Tapping the tab you're already on takes you to the top of it, like most apps.
tabs.addEventListener('click', e => {
  const a = e.target.closest('a.tab');
  if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(el, e);
});
document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el) inputs[el.dataset.input]?.(el, e); });
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el) changes[el.dataset.change]?.(el, e); });
const dlg = document.getElementById('dlg');
// The footer is the source of truth, including changes after validation.
function syncHeaderSave() {
  const foot = dlg.querySelector('.sheet-foot .btn.primary');
  const head = dlg.querySelector('.head-save');
  if (!foot || !head) return;
  const label = foot.textContent.length > 12 ? 'Save' : foot.textContent;
  if (head.disabled !== foot.disabled) head.disabled = foot.disabled;
  if (head.textContent !== label) head.textContent = label;
}
new MutationObserver(syncHeaderSave).observe(dlg, {
  subtree: true, childList: true, characterData: true,
  attributes: true, attributeFilter: ['disabled'],
});

dlg.addEventListener('click', e => { if (e.target === dlg && canDismissDraft(true)) closeSheet(); });
// Escape: close straight away (not when the browser gets round to it), so nothing still thinks a draft is open.
dlg.addEventListener('cancel', e => { e.preventDefault(); if (canDismissDraft(true)) closeSheet(); });
addEventListener('beforeunload', e => {
  if (hasUnsavedDraft()) { e.preventDefault(); e.returnValue = ''; }
});
dlg.addEventListener('close', () => { if (dlg.open) return; A.sheet = null; A.form = null; A.sheetStack = []; });
/** On a phone, tapping away from a box closes the keyboard, which brings the save button back. */
document.addEventListener('pointerdown', ev => {
  const typing = document.activeElement;
  if (!matchMedia('(pointer:coarse)').matches || !typing?.closest?.('dialog') || !typing.matches('input,textarea')) return;
  if (ev.target.closest?.('input,textarea,select,label')) return;
  // On a button, close the keyboard only once the tap is done: closing it brings the bottom bar
  // back, which would move the button out from under the finger and the tap would miss.
  if (ev.target.closest?.('button,a,[data-action]')) { ev.preventDefault(); const done = () => typing.blur(); document.addEventListener('click', done, { once: true }); setTimeout(done, 600); return; }
  typing.blur();
});
// Back on screen: pick up changes made on another device.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && A.status === 'ready' && !A.preview) A.repo.load().catch(() => {}); });

boot();

if (!A.preview && 'serviceWorker' in navigator) {
  watchForUpdates({
    sw: navigator.serviceWorker, doc: document, win: window,
    onUpdate: () => {
      if (document.getElementById('updateBar')) return;
      const bar = document.createElement('div');
      bar.id = 'updateBar'; bar.className = 'update-bar'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>A new version is ready.</span><button type="button" class="btn small primary" data-action="reload">Update</button>';
      document.body.appendChild(bar);
    },
  });
}
export { esc };
