/** Merging two entries for one real piece, and the "might be the same piece" prompt on a piece. */
import { A, actions, changes, render } from './state.js';
import { esc, openSheet, openChild, sheetHead, closeSheet, toast, send, failed, registerSheet } from './dom.js';
import { compareIds } from '../core/ids.js';
import { planMerge, undoMerge, describeMerge, possibleDuplicates, pairKey, FILL } from '../core/merge.js';
import { notSamePairs, addNotSame } from './prefs.js';

const gById = id => A.repo.data.garments.find(g => g.id === id);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const FACT_NAMES = { brand: 'brand', size_label: 'size', colour: 'colour', season: 'season', materials: 'materials', product_url: 'product link', product_code: 'product code', product_name: 'product name', bought_from: 'where bought', price_cents: 'price', shipping_cents: 'shipping', duties_cents: 'duties', other_costs_cents: 'other costs', year: 'year', verification: 'checked' };

/** Pieces that might be the same as this one, with why. */
export const sameAsThis = g => possibleDuplicates(A.repo.data.garments, notSamePairs()).filter(p => p.a.id === g.id || p.b.id === g.id).map(p => ({ other: p.a.id === g.id ? p.b : p.a, why: p.why }));

/** The prompt on a piece's page. */
export function samePrompt(g) {
  if (g.deleted) return '';
  return sameAsThis(g).slice(0, 2).map(({ other, why }) => `<div class="notice note-row" data-testid="same-prompt">
    <span>Might be the same piece as <b>${esc(other.catalogue_id)}</b> ${esc(other.name)}. <span class="tiny muted">${esc(why)}.</span></span>
    <span class="row gap6"><button type="button" class="btn small" data-action="not-same" data-a="${g.id}" data-b="${other.id}">Not the same</button>
    <button type="button" class="btn small primary" data-action="merge-open" data-id="${g.id}" data-other="${other.id}">Compare</button></span></div>`).join('');
}
actions['not-same'] = el => {
  const a = gById(el.dataset.a), b = gById(el.dataset.b);
  addNotSame(pairKey(a, b));
  toast(`Kept ${a.catalogue_id} and ${b.catalogue_id} as two pieces`);
  render();
};

export function openMerge(id, other = '') {
  const g = gById(id);
  // Start with the older ID kept: it's the one already used in notes and chats.
  const o = other && gById(other);
  const keep = o && compareIds(o.catalogue_id, g.catalogue_id) < 0 ? o.id : g.id;
  openChild({ kind: 'merge' }, drawMerge, { here: g.id, other: o ? o.id : '', keep });
}
actions['merge-open'] = el => openMerge(el.dataset.id, el.dataset.other);

function choices(g) {
  const sugg = new Set(sameAsThis(g).map(x => x.other.id));
  const rest = A.repo.data.garments.filter(x => !x.deleted && x.id !== g.id && x.category === g.category);
  return rest.sort((a, b) => (sugg.has(b.id) - sugg.has(a.id)) || compareIds(a.catalogue_id, b.catalogue_id)).map(x => ({ x, sugg: sugg.has(x.id) }));
}

function side(g, label) {
  const d = A.repo.data;
  const n = (rows, f = () => true) => rows.filter(r => !r.deleted && r.garment_id === g.id && f(r)).length;
  return `<div class="panel pad stack tight merge-side" data-testid="merge-side">
    <span class="tiny label">${esc(label)}</span>
    <b>${esc(g.catalogue_id)}</b><span class="small">${esc(g.name)}</span>
    <span class="tiny muted">${esc([g.brand, g.size_label, g.colour].filter(Boolean).join(' · ') || 'No brand, size or colour')}</span>
    <span class="tiny muted">${plural(n(d.garment_assets), "photo")} · ${plural(n(d.measurements), "measurement")}</span>
  </div>`;
}

function drawMerge() {
  const f = A.form, here = gById(f.here);
  const other = f.other && gById(f.other);
  let plan = null, problem = '';
  if (other) {
    const into = f.keep === other.id ? other : here, from = into === here ? other : here;
    try { plan = planMerge(from.id, into.id, A.repo.data); } catch (e) { problem = e.message; }
  }
  const list = choices(here);
  openSheet(`<div class="sheet">${sheetHead('Merge two entries')}
    <div class="sheet-body stack">
      <p class="small muted">For when two entries are really one piece. Everything attached to one moves onto the other, and its ID is retired, never reused.</p>
      <label class="field"><span>The same piece as</span>
        <select id="mergeOther" data-change="merge-other" data-testid="merge-other">
          <option value="">Pick a piece…</option>
          ${list.map(({ x, sugg }) => `<option value="${x.id}" ${x.id === f.other ? 'selected' : ''}>${esc(x.catalogue_id)} ${esc(x.name)}${sugg ? ' (might be the same)' : ''}</option>`).join('')}
        </select></label>
      ${!list.length ? '<p class="small muted">There’s no other piece of this kind to merge with.</p>' : ''}
      ${other ? `<div class="merge-pair">${side(here, 'This one')}${side(other, 'The other')}</div>
        <fieldset class="stack tight"><legend class="small">Which ID stays?</legend>
          ${[here, other].map(x => `<label class="check small"><input type="radio" name="mergeKeep" data-change="merge-keep" value="${x.id}" ${f.keep === x.id ? 'checked' : ''}> Keep ${esc(x.catalogue_id)}</label>`).join('')}
        </fieldset>` : ''}
      ${plan ? `<p class="small" data-testid="merge-summary">${esc(plan.from.catalogue_id)} is retired. Moving to ${esc(plan.into.catalogue_id)}: ${esc(describeMerge(plan.summary))}.${plan.summary.facts.length ? ` Filled in on ${esc(plan.into.catalogue_id)}: ${esc(plan.summary.facts.map(k => FACT_NAMES[k] || k).join(', '))}.` : ''} You can undo this.</p>` : ''}
      ${problem ? `<p class="small nudge">${esc(problem)}</p>` : ''}
    </div>
    <div class="sheet-foot"><button type="button" class="btn primary block" data-action="merge-save" ${plan ? '' : 'disabled'} data-testid="merge-save">${plan ? `Merge ${esc(plan.from.catalogue_id)} into ${esc(plan.into.catalogue_id)}` : 'Pick the other piece first'}</button></div>
  </div>`);
}
changes['merge-other'] = el => { A.form.other = el.value; const o = el.value && gById(el.value), h = gById(A.form.here); A.form.keep = o && compareIds(o.catalogue_id, h.catalogue_id) < 0 ? o.id : h.id; drawMerge(); };
changes['merge-keep'] = el => { A.form.keep = el.value; drawMerge(); };

actions['merge-save'] = async () => {
  const f = A.form, here = gById(f.here), other = gById(f.other);
  const into = f.keep === other.id ? other : here, from = into === here ? other : here;
  let plan;
  try { plan = planMerge(from.id, into.id, A.repo.data); } catch (e) { failed(e.message); return; }
  closeSheet();
  location.hash = `#g-${into.catalogue_id}`;
  try { await A.repo.apply(plan.writes); } catch (e) { failed('The merge didn’t go through. Nothing changed.'); return; }
  toast(`Merged ${from.catalogue_id} into ${into.catalogue_id}`, () => send(A.repo.apply(undoMerge(plan.undo, A.repo.data)).then(() => toast(`${from.catalogue_id} is back as its own piece`))));
};

// Facts the merge copies are listed for the summary; keep the two lists in step.
for (const k of FILL) if (!FACT_NAMES[k]) throw new Error(`No name for ${k}`);
registerSheet('merge', drawMerge);
