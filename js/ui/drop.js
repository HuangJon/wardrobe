/*
 * Drag and drop for every upload. While files are dragged over the app, each upload button on
 * screen (in the open popup, or on the page when none is open) is marked "Drop here". Dropping
 * on one does what tapping it and choosing those files would. Dropping anywhere else uses the only
 * upload button in sight, or opens Bring things in when there are none or several.
 */
import { actions, changes } from './state.js';
import { toast } from './dom.js';

/** The buttons and boxes that take files, and what each accepts. */
const TARGETS = {
  'pick-photos': 'image', 'outfit-photo': 'image', 'pick-renders': 'image', 'variant-renders': 'image',
  'bi-pick': 'any', 'restore-pick': 'zip',
};
const SELECTOR = [...Object.keys(TARGETS).map(a => `[data-action="${a}"]`), 'input[type=file][data-change]:not([hidden])'].join(',');
const IMAGE = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;
const fits = (kind, f) => kind === 'any' || (kind === 'zip' ? /\.zip$/i.test(f.name) : kind === 'image' ? f.type.startsWith('image/') || IMAGE.test(f.name) : true);

let pending = null;
/**
 * Opens the file chooser for an upload, unless files were just dropped on it: then those files go
 * straight in, as if chosen. Every upload uses this instead of input.click().
 */
export function chooseFiles(input) {
  if (pending) {
    const dt = new DataTransfer();
    for (const f of pending) dt.items.add(f);
    pending = null;
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  input.click();
}

const scope = () => (document.getElementById('dlg')?.open ? document.getElementById('dlg') : document.getElementById('app'));
const visible = el => el.offsetParent !== null || el.getClientRects().length > 0;
const targets = () => [...scope().querySelectorAll(SELECTOR)].filter(el => visible(el) && !el.disabled);
const kindOf = el => (el.matches('input') ? 'any' : TARGETS[el.dataset.action]);
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');

let depth = 0;
function mark(on) {
  document.body.classList.toggle('dragging-files', on);
  for (const el of document.querySelectorAll('.drop-ready')) el.classList.remove('drop-ready', 'drop-over');
  if (on) for (const el of targets()) el.classList.add('drop-ready');
}
document.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); if (depth++ === 0) mark(true); });
document.addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; mark(false); } });
document.addEventListener('dragover', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  const over = e.target.closest?.(SELECTOR);
  for (const el of document.querySelectorAll('.drop-over')) if (el !== over) el.classList.remove('drop-over');
  if (over?.classList.contains('drop-ready')) over.classList.add('drop-over');
});
document.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  const files = [...(e.dataTransfer.files || [])];
  const list = targets();
  mark(false);
  if (!files.length) return;
  const on = e.target.closest?.(SELECTOR);
  const target = on && list.includes(on) ? on : list.length === 1 ? list[0] : null;
  if (!target) {
    // Nothing on screen takes files, or several do and the drop wasn't on one: Bring things in sorts them.
    actions['bring-in']?.();
    const input = document.getElementById('biFile');
    if (input) { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); input.files = dt.files; changes[input.dataset.change]?.(input); }
    return;
  }
  const kind = kindOf(target), ok = files.filter(f => fits(kind, f));
  if (!ok.length) { toast(kind === 'zip' ? 'Drop a backup .zip here.' : 'Only photos can go here.'); return; }
  if (ok.length < files.length) toast(`${files.length - ok.length} file${files.length - ok.length === 1 ? '' : 's'} left out: not a photo.`);
  const input = target.matches('input') ? target : null;
  if (input) { const dt = new DataTransfer(); ok.forEach(f => dt.items.add(f)); input.files = dt.files; changes[input.dataset.change]?.(input); return; }
  pending = target.dataset.multiple === '0' ? ok.slice(0, 1) : ok;
  actions[target.dataset.action]?.(target);
  pending = null;
});
