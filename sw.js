/**
 * Offline support for the app itself only: its own files, the fonts and the pinned database
 * library. Wardrobe data and photos are never stored here (they come from Supabase, which this
 * never touches), so nothing private stays on the device after signing out.
 * When you add a file under css/ or js/, add it to APP_FILES (a unit test checks this), and bump
 * CACHE together with APP_VERSION in js/config/app.js for every live release.
 */
const CACHE = 'form-v15';
const APP_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
  './js/main.js',
  './css/base.css',
  './css/screens.css',
  './css/tokens.css',
  './js/config/app.js',
  './js/config/supabase.js',
  './js/core/activity.js',
  './js/core/catalogue-import.js',
  './js/core/completeness.js',
  './js/core/csv.js',
  './js/core/duplicates.js',
  './js/core/evidence.js',
  './js/core/focused.js',
  './js/core/handoff.js',
  './js/core/ids.js',
  './js/core/looks.js', './js/core/look-match.js', './js/core/study-compare.js', './js/core/fit-reference.js', './js/core/attempts.js', './js/core/wear-notes.js',
  './js/core/measure.js',
  './js/core/measurement-import.js',
  './js/core/overview.js',
  './js/core/photo-names.js',
  './js/core/photos.js',
  './js/core/restore.js',
  './js/core/search.js',
  './js/core/tags.js',
  './js/core/units.js',
  './js/core/wear.js',
  './js/core/intake.js',
  './js/core/merge.js',
  './js/core/closet.js',
  './js/core/wishlist.js',
  './js/core/audit.js',
  './js/core/bringin.js',
  './js/core/zip.js',
  './js/data/backend-local.js', './js/data/sample-photos.js',
  './js/data/backend-supabase.js',
  './js/data/example.js',
  './js/data/repository.js',
  './js/data/tables.js',
  './js/ui/account.js',
  './js/ui/alteration-form.js',
  './js/ui/backup.js',
  './js/ui/closet.js',
  './js/ui/consent.js',
  './js/ui/dom.js',
  './js/ui/focused.js',
  './js/ui/garment-form.js',
  './js/ui/images.js',
  './js/ui/import.js',
  './js/ui/item.js',
  './js/ui/looks.js',
  './js/ui/measure-form.js',
  './js/ui/photos.js', './js/ui/drop.js', './js/ui/arrange.js', './js/ui/sortable.js',
  './js/ui/picker.js',
  './js/ui/prefs.js',
  './js/ui/restore.js',
  './js/ui/settings.js',
  './js/ui/sheets.js',
  './js/ui/state.js',
  './js/ui/studio.js',
  './js/ui/updates.js',
  './js/ui/wear.js',
  './js/ui/intake.js',
  './js/ui/merge.js',
  './js/ui/lightbox.js',
  './js/ui/bringin.js',
];
/** Public code and fonts from other sites that the app needs offline. Never the database. */
const isPublicCdn = url => (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@supabase/'))
  || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  const mine = url.origin === self.location.origin;
  // Anything else, above all the database and photos, goes straight to the network and is never kept.
  if (request.method !== 'GET' || !(mine || isPublicCdn(url))) return;
  const saved = () => caches.match(request, { ignoreSearch: mine }).then(hit => hit || (mine ? caches.match('./index.html') : Response.error()));
  event.respondWith(
    fetch(request)
      .then(response => {
        if (!response.ok && response.type !== 'opaque') return saved().then(hit => hit || response);
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
        return response;
      })
      .catch(saved),
  );
});
