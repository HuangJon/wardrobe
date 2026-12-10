import test from 'node:test';
import assert from 'node:assert/strict';
import { sortParts, tableKind, pieceRows, matchPieces, planBringIn, photoRows } from '../../js/core/bringin.js';

// Made-up catalogue and a made-up handoff whose sender used its own IDs.
const G = (id, catalogue_id, extra) => ({ id, catalogue_id, category: catalogue_id.slice(0, 2), status: 'owned', revision: 1, deleted: false, ...extra });
const data = () => ({
  garments: [
    G('g1', 'JW-01', { name: 'Linea ball bracelet', brand: 'Linea Works' }),
    G('g4', 'JW-04', { name: 'Northfold R-20 ring', brand: 'Northfold' }),
    G('g5', 'JW-05', { name: 'Northfold R-30 ring', brand: 'Northfold' }),
    G('g6', 'TR-01', { name: 'Wide trousers', brand: 'Field & Co.' }),
    G('g9', 'JW-02', { name: 'Old idea', brand: 'X', deleted: true }),
  ],
  measurements: [], alterations: [], assets: [{ id: 'a1', ref_id: 'REF-0009', source_url: 'https://shop.example/r30.jpg', deleted: false }],
  garment_assets: [{ id: 'l1', garment_id: 'g5', asset_id: 'a1', deleted: false }],
});
const inventory = `id,name,brand,size,listed_item_price_usd,material,product_url,product_image_url,notes,status
JW-01,R-30 Fusion,NORTHFOLD,JP 20,317,sterling silver,,https://shop.example/r30.jpg,Order price,owned
JW-02,R-20,Northfold,JP 18,274,,,,,owned
JW-03,Sword necklace,Etsy seller unknown,20 inches,48,stainless steel,,,,owned
WT-01,Digital watch,Casiolike,,15,,,,,owned
TR-01,,,,,,,https://shop.example/tr.jpg,,
`;

test('what arrived is sorted into tables, photos, notes and a study reply', () => {
  const s = sortParts([
    { name: 'pack/inventory.csv', text: inventory }, { name: 'pack/inventory.json', text: '[]' }, { name: 'pack/SHA256SUMS.txt', text: 'x' },
    { name: 'pack/README.md', text: '# Notes\nSome words.\n```csv\nID,Problem,Suggested fix,How sure\nTR-01,Odd,Check,low\n```' },
    { name: 'pack/photos/JW-01 on me.jpeg', file: 'blob1' }, { name: '__MACOSX/._x', text: '' },
    { name: 'Pasted', text: 'Here.\n```json\n{"schema_version":1,"study_code":"ST-20261203-01","observations":[]}\n```' },
  ]);
  assert.equal(s.pieces.length, 1, 'the JSON twin of a table is skipped');
  assert.equal(s.findings.length, 1);
  assert.equal(s.notes.length, 1);
  assert.equal(s.images.length, 1);
  assert.equal(s.study.length, 1);
  assert.equal(tableKind(['ID', 'Measurement', 'Value', 'Unit']), 'measurements');
  assert.equal(tableKind(['Pieces', 'Kind', 'View', 'File or link']), 'photos');
});

test('pieces are matched to yours even when the sender made up its own IDs', () => {
  const d = data();
  const rows = pieceRows([{ name: 'inv', text: inventory }]);
  const m = Object.fromEntries(matchPieces(rows, d.garments).map(x => [rows.find(r => r.key === x.key).raw_id, x]));
  assert.equal(m['JW-01'].decision, 'match');
  assert.equal(m['JW-01'].target, 'g5', 'its JW-01 is your JW-05 (same name and brand), not your bracelet');
  assert.equal(m['JW-01'].clash, 'g1');
  assert.equal(m['JW-02'].target, 'g4', 'a retired ID is never reused; the R-20 is found by name');
  assert.equal(m['JW-03'].decision, 'new');
  assert.equal(m['JW-03'].category, 'JW');
  assert.equal(m['WT-01'].decision, 'new');
  assert.equal(m['WT-01'].category, 'JW', 'a watch goes under jewellery');
  assert.equal(m['TR-01'].target, 'g6', 'a row that only adds a link fills in your TR-01');
});

test('bringing it in fills, adds with real IDs, and never trusts the sender’s numbers', () => {
  const d = data();
  const sorted = sortParts([
    { name: 'inv.csv', text: inventory },
    { name: 'measurements.csv', text: 'ID,Measurement,Value,Unit,Method,Listed or mine,From\nJW-03,length,20,in,other,Listed,Listing\nJW-01,width,9,mm,other,Listed,Order\n' },
    { name: 'photos.csv', text: 'Pieces,Kind,View,File or link,Model height cm,Size shown,Notes\nJW-03,On me,front,neck.jpeg,,,\nJW-01,Model,front,https://shop.example/r30-model.jpg,180,20,\n' },
    { name: 'photos/neck.jpeg', file: 'blob-neck' }, { name: 'photos/JW-02 on me.jpeg', file: 'blob-ring' },
  ]);
  const rows = pieceRows(sorted.pieces);
  const decisions = Object.fromEntries(matchPieces(rows, d.garments).map(x => [x.key, x]));
  const plan = planBringIn(sorted, rows, decisions, d);
  assert.deepEqual(plan.summary.newPieces.map(p => p.id), ['JW-06', 'JW-07'], 'new pieces take the next free IDs; retired JW-02 isn’t reused');
  assert.equal(plan.summary.newPieces[0].name, 'Sword necklace');
  const filled = Object.fromEntries(plan.summary.filled.map(f => [f.id, f.fields]));
  assert.deepEqual(filled['JW-05'].sort(), ['materials', 'notes', 'price_cents', 'size_label'], 'your JW-05 gets what it was missing, and keeps its own name');
  assert.ok(!plan.writes.update.some(u => u.id === 'g1'), 'your real JW-01 is left alone');
  assert.equal(plan.summary.measurements, 2);
  const ms = plan.writes.insert.measurements;
  assert.ok(ms.some(x => x.garment_id === 'g5' && x.dimension === 'width'), 'its JW-01 measurement lands on your JW-05');
  const newNecklace = plan.writes.insert.garments.find(g => g.name === 'Sword necklace');
  assert.ok(ms.some(x => x.garment_id === newNecklace.id), 'and its JW-03 on the new necklace');
  // Links: the model photo gets a fresh REF; the image already on JW-05 isn't added again; TR-01 gets its link.
  assert.deepEqual(plan.writes.insert.assets.map(a => a.ref_id), ['REF-0010', 'REF-0011']);
  assert.equal(plan.writes.insert.assets[0].type, 'model');
  assert.equal(plan.writes.insert.assets[0].model_height_mm, 1800);
  assert.ok(plan.writes.insert.garment_assets.some(l => l.garment_id === 'g6'));
  // Files: one from the photos table, one by its name, both translated.
  const byEntry = Object.fromEntries(plan.files.map(f => [f.entry.file, f]));
  assert.deepEqual(byEntry['blob-neck'].garmentIds, [newNecklace.id]);
  assert.equal(byEntry['blob-neck'].type, 'fit');
  assert.deepEqual(byEntry['blob-ring'].garmentIds, ['g4'], '“JW-02 on me” follows its JW-02 to your JW-04');
});

test('skipping a piece leaves out everything that points at it', () => {
  const d = data();
  const sorted = sortParts([{ name: 'inv.csv', text: inventory }, { name: 'm.csv', text: 'ID,Measurement,Value,Unit,Method,Listed or mine\nJW-03,length,20,in,other,Listed\n' }]);
  const rows = pieceRows(sorted.pieces);
  const decisions = Object.fromEntries(matchPieces(rows, d.garments).map(x => [x.key, x]));
  const key = rows.find(r => r.raw_id === 'JW-03').key;
  decisions[key] = { decision: 'skip' };
  const plan = planBringIn(sorted, rows, decisions, d);
  assert.ok(!plan.summary.newPieces.some(p => p.name === 'Sword necklace'));
  assert.equal(plan.summary.measurements, 0);
  assert.match(plan.summary.skipped.join(' '), /1 measurement for pieces left out/);
});

test('photo tables read model height from a column or the notes', () => {
  const rows = photoRows([{ name: 'p', text: 'Reference ID,Garment IDs,Type,Path or URL,View,Notes\nREF-0104,TR-06,Model photo,https://x.example/a.jpg,side,"model 180 cm 60 kg size 48"\n' }]);
  assert.equal(rows[0].kind, 'model');
  assert.equal(rows[0].model_height_mm, 1800);
  assert.equal(rows[0].view, 'side');
});

test('a shared ID and brand alone isn’t enough; accents and word endings don’t get in the way', () => {
  const garments = [
    G('h', 'JW-06', { name: 'Kumo Studio Hyōga ring', brand: 'Kumo Studio' }),
    G('f', 'JW-12', { name: 'Kumo Studio Fuboku chain bracelet', brand: 'Kumo Studio' }),
    G('b', 'JW-13', { name: 'Black bead bracelet', brand: null }),
  ];
  const rows = pieceRows([{ name: 'inv', text: 'id,name,brand\nJW-06,Fuboku Chain Bracelet,Kumo Studio\nJW-07,Hyoga Ring,Kumo Studio\nJW-09,Black beaded bracelet,\n' }]);
  const m = matchPieces(rows, garments).map(x => x.target);
  assert.deepEqual(m, ['f', 'h', 'b']);
});

test('a photo listed as an outfit stays an outfit photo, not "on me"', async () => {
  const { photoRows } = await import('../../js/core/bringin.js');
  const { typeFrom } = await import('../../js/core/catalogue-import.js');
  const rows = photoRows([{ name: 'photos.csv', text: 'Pieces,Kind,View,File or link\nTE-01+TR-01,Outfit,front,photos/a.jpg\nTE-01,On me,,photos/b.jpg\nTE-01,Fit photo,,photos/c.jpg' }]);
  assert.deepEqual(rows.map(r => r.kind), ['outfit', 'fit', 'fit']);
  assert.equal(typeFrom('Outfit photo'), 'outfit');
  assert.equal(typeFrom('Fit check'), 'fit');
});

test('known variants are not automatically matched, even with the same product code', () => {
 const g = G('g', 'TE-01', { name: 'Test tee', brand: 'Maker', product_code: 'X1', colour: 'Black', size_label: 'M' });
 const rows = pieceRows([{name:'inv',text:'ID,Name,Brand,Product code,Size,Colour\nTE-02,Test tee,Maker,X1,L,Black\nTE-03,Test tee,Maker,X1,M,White\nTE-04,Test tee,Maker,X1,M,Black'}]);
 assert.deepEqual(matchPieces(rows,[g]).map(x=>x.decision), ['new','new','match']);
});

test('the same ID with a corrected size or colour is still that piece', () => {
  const g = G('g', 'HW-01', { name: 'Logo cap', brand: 'Maker', colour: 'Teal', size_label: 'One size' });
  const rows = pieceRows([{ name: 'inv', text: 'ID,Name,Brand,Colour,Size\nHW-01,Logo cap,Maker,Forest green,Adjustable' }]);
  assert.deepEqual(matchPieces(rows, [g]).map(x => [x.decision, x.target]), [['match', 'g']]);
});
