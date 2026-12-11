/*
 * Made-up photos for the preview, so photo features can be tried without uploading anything.
 * Drawn on the fly as simple pictures (a garment outline, or a figure wearing the colours), each
 * marked SAMPLE. Never real photos; never stored on a server.
 */
const SHAPES = {
  tops: 'M8 4.5l3 1.5h2l3-1.5 4.5 3.5-2.5 3-2-1.2V20H8V9.8L6 11 3.5 8z',
  outer: 'M8.5 3.5L12 6l3.5-2.5L20 6l1 14H3L4 6zM12 6v14',
  bottoms: 'M7 3.5h10l1.5 17h-4L12 9l-2.5 11.5h-4z',
  shoes: 'M3 16v-4.5c3 0 5.5-1 7-3h3c1.5 3 4.5 4.5 7.5 5 .5.3.5 1 .5 2.5z',
};
const SCENE = { product: ['#f4f2ee', '#e9e6df'], flat_lay: ['#ece7dd', '#ddd5c6'], fit: ['#dfe3e6', '#c9ced3'], outfit: ['#e6e1da', '#cfc7bc'], model: ['#c9c6c1', '#aeaaa4'], body: ['#e2e2e2', '#cfcfcf'], render: ['#ece9f2', '#d7d2e3'] };

/** The made-up photos: what each shows, drawn from these facts. */
export const SAMPLE_PHOTOS = [
  { id: 'sx-1', ref: 'REF-0101', type: 'product', pieces: [['ex-g4', 'front']], draw: { shape: 'tops', colour: '#1e1e1e' }, date: '2026-11-02' },
  { id: 'sx-2', ref: 'REF-0102', type: 'product', pieces: [['ex-g4', 'back']], draw: { shape: 'tops', colour: '#2a2a2a', back: true }, date: '2026-11-02' },
  { id: 'sx-3', ref: 'REF-0103', type: 'fit', pieces: [['ex-g4', 'fit'], ['ex-g9', 'fit']], draw: { figure: ['#1e1e1e', '#232323', '#111'] }, date: '2026-12-01' },
  { id: 'sx-4', ref: 'REF-0104', type: 'flat_lay', pieces: [['ex-g4', 'label']], draw: { label: true }, date: '2026-11-20' },
  { id: 'sx-5', ref: 'REF-0105', type: 'product', pieces: [['ex-g10', 'front']], draw: { shape: 'bottoms', colour: '#202020' }, date: '2026-10-15' },
  { id: 'sx-6', ref: 'REF-0106', type: 'model', pieces: [['ex-g10', 'front']], draw: { figure: ['#e9e5dc', '#202020', '#111'], tall: true }, date: '2026-10-15', model: { model_height_mm: 1860, size_shown: 'M', match: 'other_size' } },
  { id: 'sx-7', ref: 'REF-0107', type: 'outfit', pieces: [['ex-g5', null], ['ex-g9', null], ['ex-g13', null]], draw: { figure: ['#efe9dc', '#1c1c1c', '#0f0f0f'] }, date: '2026-12-05' },
  { id: 'sx-8', ref: 'REF-0108', type: 'fit', pieces: [['ex-g3', 'fit']], draw: { figure: ['#9db4cf', '#2b2b2b', '#151515'], jacket: true }, date: '2026-12-07' },
  { id: 'sx-9', ref: 'REF-0109', type: 'product', pieces: [['ex-g3', 'front']], draw: { shape: 'outer', colour: '#9db4cf' }, date: '2026-09-01' },
  { id: 'sx-10', ref: 'REF-0110', type: 'product', pieces: [['ex-g1', 'front']], draw: { shape: 'outer', colour: '#3b3b3d' }, date: '2026-09-01' },
  { id: 'sx-11', ref: 'REF-0111', type: 'outfit', pieces: [['ex-g1', null], ['ex-g4', null], ['ex-g10', null]], draw: { figure: ['#3b3b3d', '#202020', '#111'], coat: true }, date: '2026-12-09' },
  { id: 'sx-12', ref: 'REF-0112', type: 'body', pieces: [], draw: { figure: ['#d9d4cc', '#d9d4cc', '#d9d4cc'], body: true }, date: '2026-11-01', canvas: true },
];

/** Rows to add to the example data for these photos. */
export function samplePhotoRows() {
  const assets = SAMPLE_PHOTOS.map(p => ({
    id: p.id, ref_id: p.ref, type: p.type, ingestion_state: 'ready', source: p.type === 'product' ? 'Made-up shop' : p.type === 'model' ? 'Made-up shop' : 'My photo',
    object_key: `example/${p.id}.svg`, thumb_key: `example/${p.id}.svg`, mime: 'image/svg+xml', width: 800, height: 1000, captured_on: p.date,
    notes: 'Sample photo for the preview', ...(p.canvas ? { canvas: true } : {}), ...(p.model || {}),
  }));
  const garment_assets = SAMPLE_PHOTOS.flatMap(p => p.pieces.map(([garment_id, view], i) => ({ id: `${p.id}-l${i}`, garment_id, asset_id: p.id, view, confirmed: true })));
  // Two looks built from the outfit photos, so the Lookbook has something to try (tags, cover, arrange).
  const outfits = [
    { id: 'sx-o1', look_id: 'LOOK-001', name: 'Sample: tonal off-white and black', occasion: 'Everyday', status: 'real', cover_asset_id: 'sx-7' },
    { id: 'sx-o2', look_id: 'LOOK-002', name: 'Sample: long coat over black', occasion: 'Evening', status: 'real', cover_asset_id: 'sx-11' },
  ];
  const outfit_items = [
    ['sx-o1', 'ex-g5', 'base'], ['sx-o1', 'ex-g9', 'trousers'], ['sx-o1', 'ex-g13', 'footwear'],
    ['sx-o2', 'ex-g1', 'outer'], ['sx-o2', 'ex-g4', 'base'], ['sx-o2', 'ex-g10', 'trousers'],
  ].map(([outfit_id, garment_id, role], i) => ({ id: `sx-oi${i}`, outfit_id, garment_id, role, layer_order: 0 }));
  const asset_links = [{ id: 'sx-al1', asset_id: 'sx-7', outfit_id: 'sx-o1' }, { id: 'sx-al2', asset_id: 'sx-3', outfit_id: 'sx-o2' }, { id: 'sx-al3', asset_id: 'sx-11', outfit_id: 'sx-o2' }];
  return { assets, garment_assets, outfits, outfit_items, asset_links };
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function figure([top, bottom, shoes], { tall = false, jacket = false, coat = false, body = false } = {}) {
  const s = tall ? 1.06 : 1;
  return `<g transform="translate(400 120) scale(${s}) translate(-400 -120)" stroke="none">
    <circle cx="400" cy="190" r="58" fill="#cdb8a3"/>
    <path d="M330 270 Q400 250 470 270 L500 540 L300 540 Z" fill="${top}"/>
    <path d="M300 280 L250 520 L285 528 L330 330 Z M500 280 L550 520 L515 528 L470 330 Z" fill="${body ? top : top}"/>
    ${coat ? `<path d="M318 270 L482 270 L520 760 L280 760 Z" fill="${top}" opacity=".96"/><path d="M400 280 V760" stroke="#00000033" stroke-width="4"/>` : ''}
    ${jacket ? `<path d="M318 270 L482 270 L500 560 L300 560 Z" fill="${top}"/><path d="M400 280 V560" stroke="#00000040" stroke-width="4"/>` : ''}
    <path d="M305 540 L495 540 L515 900 L420 900 L400 640 L380 900 L285 900 Z" fill="${bottom}"/>
    <path d="M270 900 h120 v26 h-130 z M410 900 h120 l10 26 h-130 z" fill="${shoes}"/>
  </g>`;
}
/** An SVG picture for a sample photo's storage key, or null if the key isn't one. */
export function samplePhotoBlob(key) {
  const p = SAMPLE_PHOTOS.find(x => key === `example/${x.id}.svg`);
  if (!p) return null;
  const [c1, c2] = SCENE[p.type] || SCENE.product, d = p.draw;
  const subject = d.figure ? figure(d.figure, d)
    : d.label ? `<rect x="250" y="330" width="300" height="200" rx="10" fill="#fff" stroke="#bbb" stroke-width="3"/><text x="400" y="410" font-size="40" text-anchor="middle" fill="#333" font-family="sans-serif">MADE-UP</text><text x="400" y="470" font-size="32" text-anchor="middle" fill="#666" font-family="sans-serif">SIZE M · 100% COTTON</text>`
    : `<g transform="translate(100 140) scale(25)"><path d="${SHAPES[d.shape]}" fill="${d.colour}" stroke="#00000022" stroke-width=".08" stroke-linejoin="round"/>${d.back ? '' : '<path d="M11 6.2 Q12 7.4 13 6.2" fill="none" stroke="#ffffff33" stroke-width=".1"/>'}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <rect width="800" height="1000" fill="url(#bg)"/>${d.figure ? '<rect y="900" width="800" height="100" fill="#00000010"/>' : ''}
    ${subject}
    <text x="24" y="976" font-size="24" fill="#00000066" font-family="sans-serif">SAMPLE · ${esc(p.ref)}</text></svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}
