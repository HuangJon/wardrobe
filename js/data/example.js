/**
 * Made-up wardrobe for the preview and tests. Invented brands, sizes and prices only: never real
 * wardrobe data here (this file is public).
 */
const G = (n, catalogue_id, name, extra = {}) => ({ id: `ex-g${n}`, catalogue_id, category: catalogue_id.slice(0, 2), name, status: 'owned', qty: 1, verification: 'Confirmed', ...extra });
const M = (n, garment_id, dimension, value_mm, method, evidence = 'physical', extra = {}) => ({ id: `ex-m${n}`, garment_id, dimension, value_mm, method, evidence, measured_on: '2026-11-20', ...extra });

import { samplePhotoRows } from './sample-photos.js';

/** samplePhotos: add the made-up photos (the preview does; automated tests leave them out to keep their counts). */
export function exampleData({ samplePhotos = false } = {}) {
  const garments = [
    G(1, 'CT-01', 'Long wool coat', { tags: ['quiet tailoring', 'dramatic'], bought_from: 'Made-up Store', product_code: 'AG-CT-100', brand: 'Atelier Grey', size_label: '2', colour: 'Charcoal', price_cents: 42000, year: 2025, season: 'Winter' }),
    G(2, 'TL-01', 'Soft single-breasted blazer', { brand: 'Northfold', size_label: 'S', colour: 'Black', price_cents: 29900, year: 2026, status: 'arriving' }),
    G(3, 'JK-01', 'Washed denim jacket', { brand: 'Field & Co.', size_label: 'M', colour: 'Light blue', price_cents: 8000, year: 2024 }),
    G(4, 'TE-01', 'Fitted heavy tee', { brand: 'Linea Works', size_label: 'M', colour: 'Black', qty: 2, price_cents: 4500, year: 2026 }),
    G(5, 'TE-02', 'Boxy cotton tee', { tags: ['boxy'], brand: 'Linea Works', size_label: 'L', colour: 'Off-white', price_cents: 5200, year: 2026 }),
    G(6, 'TE-03', 'Faded band-style tee', { brand: 'Unbranded', size_label: 'M', colour: 'Washed black', verification: 'Unconfirmed: which print?' }),
    G(7, 'KN-01', 'Textured short knit', { brand: 'Northfold', size_label: 'M', colour: 'Graphite', price_cents: 13500, year: 2026, status: 'arriving' }),
    G(8, 'SH-01', 'Open-collar short-sleeve shirt', { brand: 'Field & Co.', size_label: 'M', colour: 'Black', price_cents: 6000, year: 2025, season: 'Summer' }),
    G(9, 'TR-01', 'Wide pleated trousers', { brand: 'Northfold', size_label: '2', colour: 'Black', price_cents: 26000, year: 2026 }),
    G(10, 'TR-02', 'Extra-wide gabardine trousers', { brand: 'Atelier Grey', size_label: 'S', colour: 'Black', price_cents: 32500, year: 2026 }),
    G(11, 'DN-01', 'Straight selvedge jeans', { brand: 'Field & Co.', size_label: '30', colour: 'Indigo', status: 'arriving', raw_measurements_text: 'Waist about 30", rise 12", inseam 28.5"' }),
    G(12, 'CG-01', 'Technical cargo trousers', { brand: 'Linea Works', size_label: '32', colour: 'Olive', price_cents: 11000, year: 2024 }),
    G(13, 'FW-01', 'Leather derby', { brand: 'Field & Co.', size_label: 'EU 41', colour: 'Black', price_cents: 32600, year: 2026 }),
    G(14, 'BG-01', 'Nylon crossbody', { brand: 'Linea Works', colour: 'Black', price_cents: 5500, year: 2026 }),
    G(15, 'HW-01', 'Ribbed beanie', { brand: 'Unbranded', colour: 'Black' }),
    G(16, 'BG-02', 'Black leather tote', { brand: 'Atelier Grey', colour: 'Black', status: 'wishlist' }),
    G(17, 'SW-01', 'Grey hoodie', { brand: 'Unbranded', size_label: 'L', colour: 'Grey', status: 'donated' }),
  ];
  const measurements = [
    M(1, 'ex-g4', 'chest_flat', 470, 'flat'), M(2, 'ex-g4', 'length', 686, 'high_point_shoulder'), M(3, 'ex-g4', 'shoulder', 406, 'seam_to_seam'),
    M(4, 'ex-g5', 'chest_flat', 597, 'flat'), M(5, 'ex-g5', 'length', 737, 'high_point_shoulder', 'listed', { source: 'Product page' }), M(6, 'ex-g5', 'length', 730, 'high_point_shoulder'),
    M(7, 'ex-g9', 'waist', 395, 'flat'), M(8, 'ex-g9', 'rise', 355, 'crotch_seam'), M(9, 'ex-g9', 'thigh', 380, 'flat'), M(10, 'ex-g9', 'leg_opening', 315, 'flat'), M(11, 'ex-g9', 'inseam', 760, 'crotch_seam'),
    M(12, 'ex-g10', 'waist', 390, 'flat', 'listed', { source: 'Retailer chart' }), M(13, 'ex-g10', 'rise', 360, 'crotch_seam', 'listed', { source: 'Retailer chart' }), M(14, 'ex-g10', 'thigh', 390, 'flat', 'listed', { source: 'Retailer chart' }), M(15, 'ex-g10', 'leg_opening', 330, 'flat', 'listed', { source: 'Retailer chart' }), M(16, 'ex-g10', 'inseam', 770, 'crotch_seam', 'listed', { source: 'Retailer chart' }),
    M(17, 'ex-g1', 'shoulder', 480, 'seam_to_seam', 'listed'), M(18, 'ex-g1', 'chest_flat', 600, 'flat', 'listed'), M(19, 'ex-g1', 'length', 1050, null, 'listed', { source: 'Product page' }),
    M(20, 'ex-g2', 'shoulder', 520, 'seam_to_seam', 'listed'), M(21, 'ex-g2', 'chest_flat', 600, 'flat', 'listed'), M(22, 'ex-g2', 'length', 800, 'back_collar', 'listed'), M(23, 'ex-g2', 'sleeve', 630, 'shoulder_seam', 'listed'),
    M(24, 'ex-g13', 'insole_length', 265, 'inside', 'listed'),
  ];
  const alterations = [
    { id: 'ex-a1', garment_id: 'ex-g4', description: 'Hem to 23.5″ (one kept long for tucking)', dimension: 'length', original_mm: 686, target_mm: 597, method: 'high_point_shoulder', status: 'proposed' },
    { id: 'ex-a2', garment_id: 'ex-g5', description: 'Hem to 24″', dimension: 'length', original_mm: 730, target_mm: 610, method: 'high_point_shoulder', status: 'scheduled' },
    { id: 'ex-a3', garment_id: 'ex-g2', description: 'Shorten sleeves 5–7 cm', dimension: 'sleeve', status: 'proposed' },
  ];
  const assets = [
    { id: 'ex-p1', ref_id: 'REF-0001', type: 'fit', ingestion_state: 'placeholder', source: 'My photo' },
    { id: 'ex-p2', ref_id: 'REF-0002', type: 'product', ingestion_state: 'placeholder', source_url: 'https://example.com/product' },
  ];
  const garment_assets = [
    { id: 'ex-l1', garment_id: 'ex-g12', asset_id: 'ex-p1', view: 'fit', confirmed: true },
    { id: 'ex-l2', garment_id: 'ex-g8', asset_id: 'ex-p1', view: 'fit', confirmed: true },
    { id: 'ex-l3', garment_id: 'ex-g10', asset_id: 'ex-p2', view: 'front', confirmed: true },
  ];
  const extra = {};
  if (samplePhotos) { const sp = samplePhotoRows(); assets.push(...sp.assets); garment_assets.push(...sp.garment_assets); Object.assign(extra, { outfits: sp.outfits, outfit_items: sp.outfit_items, asset_links: sp.asset_links }); }
  return { insert: { garments, measurements, alterations, assets, garment_assets, ...extra } };
}

/** A small made-up catalogue CSV, for trying the import in the preview. */
export const EXAMPLE_CSV = `ID,Name,Brand,Size,Colour,Status,Quantity,Price paid,Year,Key measurements,Alteration target,Notes,Verification
TE-04,Striped tee,Linea Works,M,Navy stripe,Owned,1,$38,2025,"Length 27"", pit to pit 20""",Hem to 24in,,Confirmed
TE-01,Fitted heavy tee,Linea Works,M,Black,Owned,2,$45,2026,,,"Now with a note",Confirmed
KN-02,Lambswool crew,Northfold,3,Oat,Owned,1,$120,2024,,,,Unconfirmed
XX-01,Not a real category,,,,Owned,,,,,,,`;
