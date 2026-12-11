/** Adding a new piece (it gets the next free ID in its category) or editing one. IDs never change. */
import { A, actions, inputs, changes } from './state.js';
import { esc, openSheet, openChild, registerSheet, protect, sheetHead, finishSheet, toast, failed } from './dom.js';
import { duplicateCandidates } from '../core/duplicates.js';
import { PREFIXES, GROUPS } from '../core/ids.js';
import { parseMoney, fmtMoney, totalCost } from '../core/units.js';

const toForm = c => (Number.isInteger(c) ? String(c / 100) : '');
const centsForm = g => ({ shipping: toForm(g.shipping_cents), duties: toForm(g.duties_cents), other: toForm(g.other_costs_cents) });
/** "Total $402.96" from what's typed so far. */
function totalLine(f) {
  const c = v => (v ? parseMoney(v) : null);
  const t = totalCost({ price_cents: c(f.price), shipping_cents: c(f.shipping), duties_cents: c(f.duties), other_costs_cents: c(f.other) });
  return t == null ? 'The total adds these to the price.' : `Total ${fmtMoney(t)}`;
}
import { STATUSES, LIMITS } from '../config/app.js';
import { cleanTags, allTags } from '../core/tags.js';

const TEXT = ['name', 'product_name', 'brand', 'size_label', 'colour', 'season', 'materials', 'product_url', 'product_code', 'bought_from', 'notes', 'verification'];

export function openGarmentForm({ id = null, category = null } = {}) {
  const g = id ? A.repo.data.garments.find(x => x.id === id) : null;
  const form = g
    ? { ...Object.fromEntries(TEXT.map(k => [k, g[k] || ''])), category: g.category, status: g.status, qty: String(g.qty || 1), price: g.price_cents != null ? String(g.price_cents / 100) : '', ...centsForm(g), year: g.year ? String(g.year) : '', tags: (g.tags || []).join(', ') }
    : { ...Object.fromEntries(TEXT.map(k => [k, ''])), category: category || 'TE', status: 'owned', qty: '1', price: '', shipping: '', duties: '', other: '', year: String(new Date().getFullYear()), verification: '', tags: '' };
  form.startRevision = g?.revision ?? null;
  protect(form, { keys: Object.keys(form) });
  openChild({ kind: 'garment', id: g?.id || null }, draw, form);
}

function problems() {
  const f = A.form, out = [];
  if (!f.name.trim()) out.push('Give it a name.');
  const q = Number(f.qty);
  if (!Number.isInteger(q) || q < 1 || q > LIMITS.maxQty) out.push('Quantity is a whole number.');
  if (f.price && parseMoney(f.price) == null) out.push('The price isn’t an amount.');
  for (const [k, l] of [['shipping', 'Shipping'], ['duties', 'Duties'], ['other', 'Other costs']]) if (f[k] && parseMoney(f[k]) == null) out.push(`${l} isn’t an amount.`);
  if (f.year && !/^\d{4}$/.test(f.year)) out.push('The year has four digits.');
  if (f.product_url && !/^https?:\/\//i.test(f.product_url)) out.push('The product link starts with https://.');
  return out;
}
function label() {
  const f = A.form, name = f.name.trim();
  if (A.sheet.id) return `Save ${A.repo.data.garments.find(g => g.id === A.sheet.id).catalogue_id}`;
  const id = A.repo.nextCatalogueId(f.category);
  if (warned()) return `Add ${id} anyway, as a separate piece`.slice(0, 44);
  return `Add ${id}${name ? ` ${name}` : ''}`.slice(0, 44);
}
/** Pieces this new one may already be (advisory: it can still be added, on purpose). */
function nearNow() {
  const f = A.form;
  if (A.sheet.id) return [];
  return duplicateCandidates({ ...Object.fromEntries(TEXT.map(k => [k, f[k].trim() || null])), category: f.category }, A.repo.data.garments).slice(0, 5);
}
const nearKey = list => list.map(x => x.garment.id).join(',');
/** The warning is showing for exactly these candidates (typing something that changes them clears it). */
const warned = () => Boolean(A.form.dupKey) && A.form.dupKey === nearKey(nearNow());
function dupNote() {
  if (!warned()) return '';
  const list = nearNow();
  return `<div class="notice stack tight" data-testid="gf-duplicate" role="status"><span class="small"><b>You may already have this.</b> It looks like ${list.map(x => `${esc(x.garment.catalogue_id)} ${esc(x.garment.name)}${[x.garment.size_label, x.garment.colour].filter(Boolean).length ? ` (${esc([x.garment.size_label, x.garment.colour].filter(Boolean).join(' · '))})` : ''}`).join(', ')}.</span>
    <span class="tiny muted">If it's a second one of the same thing, add it anyway: it gets its own ID. Otherwise go back and change the one you have.</span></div>`;
}
function updateFoot() {
  const btn = document.getElementById('gfSave'), why = document.getElementById('gfWhy');
  if (!btn) return;
  const p = problems();
  const body = btn.closest('.sheet')?.querySelector('.sheet-body');
  if (body) body.inert = Boolean(A.form.saving);
  btn.textContent = A.form.saving ? 'Saving…' : label(); btn.disabled = Boolean(A.form.saving) || p.length > 0; why.textContent = p.join(' ') || A.form.saveError || '';
  const note = document.getElementById('gfDup');
  if (note) note.innerHTML = dupNote();
}

function draw() {
  const f = A.form, editing = Boolean(A.sheet.id);
  const g = editing ? A.repo.data.garments.find(x => x.id === A.sheet.id) : null;
  const text = (field, lab, opts = '') => `<label class="f"><span>${lab}</span><input id="gf-${field}" value="${esc(f[field])}" data-input="gf" data-field="${field}" ${opts}></label>`;
  const p = problems();
  openSheet(`<div class="sheet">${sheetHead(editing ? `Edit ${g.catalogue_id}` : 'New piece')}
    <div class="sheet-body" ${f.saving ? 'inert' : ''}>
      ${editing ? `<p class="small muted">${esc(g.catalogue_id)} · ${esc(PREFIXES[g.category])}. IDs never change, so the category stays.</p>`
        : `<label class="f"><span>Category</span><select id="gfCat" data-change="gf-cat">${GROUPS.map(gr => `<optgroup label="${gr.label}">${gr.prefixes.map(px => `<option value="${px}" ${px === f.category ? 'selected' : ''}>${esc(PREFIXES[px])} (${px})</option>`).join('')}</optgroup>`).join('')}</select>
          <span class="tiny muted" id="gfNextId">It will be ${esc(A.repo.nextCatalogueId(f.category))}.</span></label>`}
      ${text('name', 'Name', `maxlength="${LIMITS.name}" placeholder="Wide pleated trousers" autocomplete="off"`)}
      <span class="tiny muted">What you call it. Short names are easier to pick from a list.</span>
      <div class="grid2">${text('brand', 'Brand <span class="optional">(optional)</span>', `maxlength="${LIMITS.brand}" autocomplete="off"`)}${text('size_label', 'Size on label', `maxlength="${LIMITS.size}" autocomplete="off"`)}</div>
      <div class="grid2">${text('colour', 'Colour', `maxlength="${LIMITS.colour}"`)}${text('season', 'Season <span class="optional">(optional)</span>', `maxlength="${LIMITS.season}" placeholder="26FW"`)}</div>
      <label class="f"><span>Status</span><select id="gfStatus" data-change="gf-status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${k === f.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="grid3">${text('qty', 'Quantity', 'inputmode="numeric"')}${text('price', 'Price', 'inputmode="decimal" placeholder="$"')}${text('year', 'Year', 'inputmode="numeric"')}</div>
      <details class="cost-edit" ${f.shipping || f.duties || f.other ? 'open' : ''}><summary class="small">Shipping, duties and other costs</summary>
        <div class="grid3">${text('shipping', 'Shipping', 'inputmode="decimal" placeholder="$"')}${text('duties', 'Duties', 'inputmode="decimal" placeholder="$"')}${text('other', 'Other', 'inputmode="decimal" placeholder="$"')}</div>
        <p class="tiny muted" id="gfTotal">${esc(totalLine(f))}</p></details>
      <label class="f"><span>What it’s made of <span class="optional">(optional)</span></span><textarea id="gf-materials" rows="2" maxlength="500" data-input="gf" data-field="materials" placeholder="Shell: 48% cotton, 26% wool, 15% nylon, 11% acrylic. Lining: 100% cotton">${esc(f.materials)}</textarea></label>
      ${tagField(f)}
      <div class="stack tight"><span class="flabel">Where it’s from</span>
        <div class="grid2">${text('bought_from', 'Bought from', 'maxlength="120" placeholder="Shop or seller"')}${text('product_code', 'Product code', 'maxlength="120" placeholder="Style no. or SKU"')}</div>
        ${text('product_name', 'Official product name', 'maxlength="300" autocomplete="off" placeholder="Exactly as the brand or shop lists it"')}
        ${text('product_url', 'Product page', `type="url" inputmode="url" maxlength="${LIMITS.url}" placeholder="https://"`)}</div>
      <label class="f"><span>Notes <span class="optional">(optional)</span></span><textarea id="gf-notes" maxlength="${LIMITS.notes}" data-input="gf" data-field="notes">${esc(f.notes)}</textarea></label>
      <label class="f"><span>Checked against the real piece?</span><input id="gf-verification" maxlength="${LIMITS.source}" value="${esc(f.verification)}" data-input="gf" data-field="verification" list="verifyChoices">
        <datalist id="verifyChoices"><option value="Confirmed"><option value="To confirm"></datalist>
        <span class="tiny muted">Type “Confirmed” once you’ve checked it against the piece in hand; until then it shows as “To confirm”.</span></label>
      <div id="gfDup">${dupNote()}</div>
    </div>
    <div class="sheet-foot"><p class="why tiny" id="gfWhy" aria-live="polite">${esc(p.join(' ') || f.saveError || '')}</p><button type="button" class="btn primary" id="gfSave" data-action="gf-save" ${f.saving || p.length ? 'disabled' : ''}>${esc(f.saving ? 'Saving…' : label())}</button></div>
  </div>`);
}

registerSheet('garment', draw);
inputs.gf = el => { A.form[el.dataset.field] = el.value; updateFoot(); const t = document.getElementById('gfTotal'); if (t) t.textContent = totalLine(A.form); };
/** Vibe tags: typed with commas, or tapped from the ones already in use. */
function tagField(f) {
  const have = cleanTags(f.tags), used = allTags(A.repo.data).map(x => x.tag).filter(t => !have.includes(t)).slice(0, 16);
  return `<label class="f"><span>Vibes <span class="optional">(optional, separated by commas)</span></span><input id="gf-tags" value="${esc(f.tags)}" data-input="gf" data-field="tags" maxlength="400" placeholder="rockstar, quiet tailoring" autocomplete="off"></label>
    ${used.length ? `<div class="chips scroll" aria-label="Vibes you use">${used.map(t => `<button type="button" class="chip small-chip" data-action="gf-tag" data-tag="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div>` : ''}`;
}
actions['gf-tag'] = el => { A.form.tags = [...cleanTags(A.form.tags), el.dataset.tag].join(', '); draw(); };
changes['gf-cat'] = el => { A.form.category = el.value; document.getElementById('gfNextId').textContent = `It will be ${A.repo.nextCatalogueId(el.value)}.`; updateFoot(); };
changes['gf-status'] = el => { A.form.status = el.value; };
actions['gf-save'] = async () => {
  if (A.form.saving || problems().length) return;
  const f = A.form, s = A.sheet;
  const fields = {
    ...Object.fromEntries(TEXT.map(k => [k, f[k].trim() || null])), tags: cleanTags(f.tags),
    status: f.status, qty: Number(f.qty), price_cents: f.price ? parseMoney(f.price) : null, year: f.year ? Number(f.year) : null,
    shipping_cents: f.shipping ? parseMoney(f.shipping) : null, duties_cents: f.duties ? parseMoney(f.duties) : null, other_costs_cents: f.other ? parseMoney(f.other) : null,
  };
  if (!s.id) {
    // A likely duplicate: say so in the form first; the next press adds it, on purpose.
    const near = nearNow();
    if (near.length && !warned()) { f.dupKey = nearKey(near); updateFoot(); document.getElementById('gfDup')?.scrollIntoView({ block: 'nearest' }); return; }
  }
  f.saving = true;
  f.saveError = '';
  updateFoot();
  try {
    if (s.id) {
      await A.repo.apply({ update: [{ table: 'garments', id: s.id, revision: f.startRevision, fields }] });
      if (A.form === f) { f.saving = false; finishSheet(); }
      toast('Saved');
    } else {
      const g = await A.repo.addGarment({ ...fields, category: f.category });
      if (A.form === f) { f.saving = false; finishSheet(); location.hash = `#g-${g.catalogue_id}`; }
      toast(`Added ${g.catalogue_id}`);
    }
  } catch (e) {
    f.saveError = e?.code === 'conflict' ? 'This piece changed elsewhere. Your draft is still here; copy your edits before reopening the latest version.' : 'That didn’t save. Your draft is still here; check your connection and retry.';
    failed(f.saveError);
  } finally {
    f.saving = false;
    if (A.form === f) updateFoot();
  }
};
