/** Settings: units, importing, exporting everything, and signing out. */
import { A, actions } from './state.js';
import { esc, svg, ICON, downloadFile, today, toast } from './dom.js';
import { unit, setUnit } from './prefs.js';
import { openImport } from './import.js';
import { APP_VERSION, SCHEMA_VERSION } from '../config/app.js';
import { exampleData } from '../data/example.js';

export function settingsScreen() {
  const u = unit();
  const d = A.repo.data;
  return `<header class="screen-head"><div><span class="label">${esc(A.user?.email || '')}</span><h1>Settings</h1></div></header>
    <section class="panel pad stack">
      <h2>Units</h2>
      <div class="seg" role="group" aria-label="Units"><button type="button" data-action="unit" data-u="in" aria-pressed="${u === 'in'}">Inches</button><button type="button" data-action="unit" data-u="cm" aria-pressed="${u === 'cm'}">Centimetres</button></div>
      <p class="tiny muted">How lengths show on this device. Everything is stored the same way, so switching changes nothing saved.</p>
    </section>
    <section class="panel pad stack">
      <h2>Bring your catalogue in</h2>
      <p class="small">Import the catalogue first, then the reference index. Each shows a dry run before anything is saved.</p>
      <div class="row wrap gap8"><button type="button" class="btn" data-action="open-import" data-kind="catalogue">${svg(ICON.upload)} Import catalogue</button>
        <button type="button" class="btn" data-action="open-import" data-kind="references" ${d.garments.length ? '' : 'disabled'}>${svg(ICON.upload)} Import reference index</button></div>
      ${d.garments.length ? '' : '<p class="tiny muted">The reference index links photos to pieces, so it needs the catalogue first.</p>'}
    </section>
    <section class="panel pad stack">
      <h2>Export everything</h2>
      <p class="small">A file with every record: ${d.garments.length} pieces, ${d.measurements.length} measurements, ${d.alterations.length} changes, ${d.assets.length} photo records. Save it to Google Drive as a backup.</p>
      <button type="button" class="btn" data-action="export-json">Download the data file</button>
      <p class="tiny muted">Photos join this backup when photo upload arrives in the next update.</p>
    </section>
    ${A.preview ? `<section class="panel pad stack"><h2>Preview</h2><p class="small">This preview uses made-up pieces and keeps changes on this device only.</p><button type="button" class="btn" data-action="preview-reset">Start over with the example pieces</button></section>`
      : '<button type="button" class="btn" data-action="sign-out">Sign out</button>'}
    <p class="tiny muted center">Version ${esc(APP_VERSION)}</p>`;
}

actions['open-import'] = el => openImport(el.dataset.kind);
actions['export-json'] = () => {
  const d = A.repo.data;
  const file = { app: 'FORM', schema_version: SCHEMA_VERSION, app_version: APP_VERSION, exported_at: new Date().toISOString(), tables: d };
  downloadFile(`form-backup-${today()}.json`, JSON.stringify(file, null, 1), 'application/json');
};
actions['preview-reset'] = () => { A.backend.reset(exampleData()); A.repo.load(); location.hash = '#closet'; toast('Back to the example pieces'); };
actions['sign-out'] = async () => {
  try { await A.repo.auth.signOut(); } finally {
    // A fresh page drops every private record and photo held in memory.
    location.replace(location.pathname);
  }
};
