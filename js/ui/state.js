/** The screen's shared state and the services every screen uses, filled in by main.js. */
export const A = {
  repo: null, preview: false, user: null,
  status: 'loading',              // loading | signed-out | ready
  route: { name: 'closet' },      // closet | item | settings
  closet: { tab: 'owned', group: 'all', gap: 'all', q: '', photo: '', tag: '', brand: '' }, select: null, shownIds: [],
  photoKind: {},                  // garment id -> which kind of photo the grid shows
  compareWith: {},                // garment id -> garment id to compare with
  form: null, sheet: null, sheetStack: [], undo: null,
};
let renderFn = () => {};
export const setRender = fn => { renderFn = fn; };
export const render = () => renderFn();

/** Handlers for data-action buttons, data-input boxes and data-change pickers, registered by each screen. */
export const actions = {};
export const inputs = {};
export const changes = {};
