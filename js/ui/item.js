/** One piece: its facts, photos, measurements (with how each was taken), comparisons and planned changes. */
import { A, actions, changes, render } from './state.js';
import { esc, svg, ICON, SHAPE, toast, send } from './dom.js';
import { groupOf, PREFIXES, compareIds } from '../core/ids.js';
import { DIMENSIONS, METHODS, dimsFor, keyDimsFor, readings, compare } from '../core/measure.js';
import { fmtLength, fmtDelta, fmtMoney } from '../core/units.js';
import { gapsFor, GAPS } from '../core/completeness.js';
import { ctx } from './closet.js';
import { STATUSES, ALTERATION_STATUSES } from '../config/app.js';
import { unit, setUnit } from './prefs.js';
import { openMeasureForm } from './measure-form.js';
import { openAlterationForm } from './alteration-form.js';
import { openGarmentForm } from './garment-form.js';

const TYPE_LABEL = { product: 'Product photo', retailer: 'Retailer photo', fit: 'Fit photo', flat_lay: 'Flat lay', outfit: 'Outfit photo', body: 'Body photo', inspiration: 'Inspiration', render: 'Render' };

function photos(g) {
  const links = A.repo.data.garment_assets.filter(l => l.garment_id === g.id && !l.deleted);
  const assets = links.map(l => ({ l, a: A.repo.data.assets.find(x => x.id === l.asset_id) })).filter(x => x.a && !x.a.deleted);
  const others = ({ a }) => A.repo.data.garment_assets.filter(l => l.asset_id === a.id && l.garment_id !== g.id && !l.deleted)
    .map(l => A.repo.data.garments.find(x => x.id === l.garment_id)?.catalogue_id).filter(Boolean);
  return `<div class="pic-hero tone-${esc(groupOf(g.category))}">${svg(SHAPE[groupOf(g.category)])}<span class="tiny">No photo yet</span></div>
    ${assets.length ? `<div class="stack tight refs">
      ${assets.map(x => `<div class="ref-row"><span class="tag">${esc(x.a.ref_id || 'Photo')}</span><span class="grow small">${esc(TYPE_LABEL[x.a.type] || x.a.type)}${x.l.view ? ` · ${esc(x.l.view.replace('_', ' '))}` : ''}${others(x).length ? ` · also shows ${others(x).map(id => `<a href="#g-${esc(id)}">${esc(id)}</a>`).join(', ')}` : ''}</span><span class="tiny muted">${x.a.ingestion_state === 'placeholder' ? 'File not added yet' : ''}</span></div>`).join('')}
    </div>` : ''}`;
}

function facts(g) {
  const rows = [
    ['Brand', g.brand], ['Size on label', g.size_label], ['Colour', g.colour], ['Quantity', g.qty > 1 ? String(g.qty) : null],
    ['Season', g.season], ['Bought', [g.year, g.price_cents != null ? fmtMoney(g.price_cents) : null].filter(Boolean).join(' · ') || null],
    ['Measurements from', g.measurement_source],
  ].filter(([, v]) => v);
  return `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}
    ${g.product_url ? `<div><dt>Product page</dt><dd><a href="${esc(/^https?:\/\//i.test(g.product_url) ? g.product_url : '#')}" target="_blank" rel="noopener noreferrer">Open</a></dd></div>` : ''}
  </dl>${g.notes ? `<p class="small notes">${esc(g.notes)}</p>` : ''}`;
}

function measurementCell(m, u, dim, evidence, g) {
  if (!m) return `<button type="button" class="mcell empty" data-action="add-measure" data-dim="${dim}" data-evidence="${evidence}" data-id="${g.id}" aria-label="Add ${evidence === 'listed' ? 'listed' : 'your'} ${esc(DIMENSIONS[dim])}">+</button>`;
  return `<button type="button" class="mcell" data-action="edit-measure" data-id="${m.id}">
    <b>${esc(fmtLength(m.value_mm, u, m.original_unit ? { value: m.original_value, unit: m.original_unit } : null))}</b>
    <span class="tiny ${m.method ? 'muted' : 'nudge'}">${m.method ? esc(METHODS[m.method]) : 'How was it measured?'}</span>
  </button>`;
}

function measurements(g) {
  const u = unit();
  const r = readings(A.repo.data.measurements, g.id);
  const keys = keyDimsFor(g.catalogue_id);
  const dims = [...new Set([...dimsFor(g.catalogue_id), ...Object.keys(r)])];
  const raw = g.raw_measurements_text ? `<div class="notice">From your catalogue: “${esc(g.raw_measurements_text)}”. Add these below with how each was measured, so they can be compared.</div>` : '';
  return `<section class="stack" aria-labelledby="mh">
    <div class="row between"><h2 id="mh">Measurements</h2>
      <div class="seg mini" role="group" aria-label="Units"><button type="button" data-action="unit" data-u="in" aria-pressed="${u === 'in'}">in</button><button type="button" data-action="unit" data-u="cm" aria-pressed="${u === 'cm'}">cm</button></div></div>
    ${raw}
    ${dims.length ? `<div class="mtable panel" role="table" aria-label="Measurements">
      <div class="mrow mhead" role="row"><span role="columnheader">What</span><span role="columnheader">Listed</span><span role="columnheader">Measured by me</span></div>
      ${dims.map(d => `<div class="mrow" role="row"><span role="cell" class="mdim">${esc(DIMENSIONS[d] || d)}${keys.includes(d) && !r[d] ? '<span class="tiny nudge block">Needed</span>' : ''}</span>
        <span role="cell">${measurementCell(r[d]?.listed, u, d, 'listed', g)}</span><span role="cell">${measurementCell(r[d]?.physical, u, d, 'physical', g)}</span></div>`).join('')}
    </div>` : '<p class="small muted">Nothing to measure on this kind of piece. You can still add a measurement.</p>'}
    <button type="button" class="btn" data-action="add-measure" data-id="${g.id}">${svg(ICON.ruler)} Add a measurement</button>
  </section>`;
}

function comparison(g) {
  const group = groupOf(g.category);
  const mine = new Set(A.repo.data.measurements.filter(m => !m.deleted).map(m => m.garment_id));
  const options = A.repo.data.garments.filter(x => x.id !== g.id && !x.deleted && groupOf(x.category) === group && mine.has(x.id)).sort((a, b) => compareIds(a.catalogue_id, b.catalogue_id));
  if (!options.length || !mine.has(g.id)) return '';
  const other = options.find(x => x.id === A.compareWith[g.id]);
  const u = unit();
  const rows = other ? compare(A.repo.data.measurements, g.id, other.id) : [];
  return `<section class="stack" aria-labelledby="ch">
    <h2 id="ch">Compare</h2>
    <label class="f"><span>Compare ${esc(g.catalogue_id)} with</span>
      <select id="compareWith" data-change="compare-with" data-id="${g.id}"><option value="">Pick a piece</option>${options.map(o => `<option value="${o.id}" ${o.id === other?.id ? 'selected' : ''}>${esc(o.catalogue_id)} ${esc(o.name)}</option>`).join('')}</select></label>
    ${other ? `<div class="panel list">${rows.map(r => `<div class="crow"><span class="grow">${esc(DIMENSIONS[r.dim] || r.dim)}</span>
      ${r.comparable ? `<b>${esc(fmtDelta(r.delta, u))}</b>` : `<span class="tiny muted">${esc(r.why)}</span>`}</div>`).join('')}</div>
      <p class="tiny muted">How much ${esc(g.catalogue_id)} differs from ${esc(other.catalogue_id)}. Your own measurements are used over listed ones, and only readings taken the same way are compared.</p>` : ''}
  </section>`;
}

function alterations(g) {
  const list = A.repo.data.alterations.filter(a => a.garment_id === g.id && !a.deleted);
  const u = unit();
  return `<section class="stack" aria-labelledby="ah">
    <h2 id="ah">Changes</h2>
    ${list.length ? `<div class="panel list">${list.map(a => `<button type="button" class="tap" data-action="edit-alteration" data-id="${a.id}">
      <span class="grow"><b class="block">${esc(a.description)}</b><span class="tiny muted">${a.target_mm ? `Target ${esc(fmtLength(a.target_mm, u))}${a.original_mm ? ` from ${esc(fmtLength(a.original_mm, u))}` : ''}${a.method ? ` · ${esc(METHODS[a.method])}` : ''}` : 'No target length yet'}</span></span>
      <span class="pill ${a.status === 'done' || a.status === 'validated' ? 'good' : ''}">${esc(ALTERATION_STATUSES[a.status])}</span></button>`).join('')}</div>`
      : '<p class="small muted">No changes planned.</p>'}
    <button type="button" class="btn" data-action="add-alteration" data-id="${g.id}">${svg(ICON.scissors)} Plan a change</button>
  </section>`;
}

export function itemScreen(catalogueId) {
  const g = A.repo.garmentByCatalogueId(catalogueId);
  if (!g) return `<section class="panel empty"><h2>${esc(catalogueId)} isn’t in your closet</h2><a class="btn" href="#closet">Back to the closet</a></section>`;
  const gaps = gapsFor(g, ctx());
  return `<header class="topbar">
      <a class="icon-btn" href="#closet" aria-label="Back to the closet">${svg(ICON.back)}</a>
      <span class="grow label">${esc(g.catalogue_id)} · ${esc(PREFIXES[g.category])}</span>
      <button type="button" class="btn small" data-action="edit-garment" data-id="${g.id}">Edit</button>
    </header>
    ${g.deleted ? `<div class="notice note-row"><span>This piece was deleted. Its ID stays reserved.</span><button type="button" class="btn small" data-action="restore-garment" data-id="${g.id}">Bring it back</button></div>` : ''}
    ${photos(g)}
    <div class="stack tight">
      <h1 class="detail-title">${esc(g.name)}</h1>
      <div class="row wrap gap6"><span class="pill">${esc(STATUSES[g.status])}</span>${gaps.map(k => `<span class="pill warn">${esc(GAPS[k])}</span>`).join('')}</div>
      ${/unconfirm|to confirm|unsure|unknown|\?/i.test(g.verification || '') ? `<p class="small nudge">${esc(g.verification)}</p>` : ''}
    </div>
    ${facts(g)}
    ${measurements(g)}
    ${comparison(g)}
    ${alterations(g)}
    ${g.deleted ? '' : `<button type="button" class="btn danger" data-action="remove-garment" data-id="${g.id}">Delete ${esc(g.catalogue_id)}</button>
    <p class="tiny muted">Use Delete only for entries that were never real. For pieces you’ve sold or given away, change the status instead, so the history stays.</p>`}`;
}

actions.unit = el => { setUnit(el.dataset.u); render(); };
actions['add-measure'] = el => openMeasureForm({ garmentId: el.dataset.id, dimension: el.dataset.dim, evidence: el.dataset.evidence });
actions['edit-measure'] = el => openMeasureForm({ id: el.dataset.id });
actions['add-alteration'] = el => openAlterationForm({ garmentId: el.dataset.id });
actions['edit-alteration'] = el => openAlterationForm({ id: el.dataset.id });
actions['edit-garment'] = el => openGarmentForm({ id: el.dataset.id });
changes['compare-with'] = el => { A.compareWith[el.dataset.id] = el.value; render(); };
actions['remove-garment'] = el => {
  const g = A.repo.data.garments.find(x => x.id === el.dataset.id);
  send(A.repo.removeGarment(g.id));
  location.hash = '#closet';
  toast(`Deleted ${g.catalogue_id}`, () => send(A.repo.restoreGarment(g.id).then(() => { location.hash = `#g-${g.catalogue_id}`; })));
};
actions['restore-garment'] = el => send(A.repo.restoreGarment(el.dataset.id));
