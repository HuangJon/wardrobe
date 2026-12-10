import test from 'node:test'; import assert from 'node:assert/strict';
import { planCatalogueImport, planReferenceImport, statusFrom, mapColumns } from '../../js/core/catalogue-import.js';

// Made-up items only. Never real wardrobe data in tests.
const CSV = `ID,Name,Category,Brand,Size,Colour,Status,Quantity,Price paid,Year,Key measurements,Alteration target,Product link,Notes,Season,Measurement source,Alteration status,Verification
TE-01,Plain test tee,Tee,Brand A,M,Black,Owned,2,$40,2026,"Length 27"", pit to pit 18.5""",Hem to 24in,,,,Listed,Proposed,Confirmed
TR-03,Test wide trousers,Trousers,Brand B,S,Charcoal,Arriving,,"$1,260.00",2026,,,,,FW,,,
KN-02,Test knit,Knit,,L,Oat,Sold,,,,,,,,,,,Unconfirmed
XX-09,Bad prefix,?,,,,Owned,,,,,,,,,,,
,No id,,,,,,,,,,,,,,,,
TE-01,Duplicate tee,,,,,Owned,,,,,,,,,,,
SH-05,Odd status,,,,,Maybe,1.5,cheap,soon,,,,,,,,`;

const empty = { garments: [], alterations: [], assets: [], garment_assets: [] };

test('columns are matched by name, whatever the case or spacing', () => {
  const { mapped, unmapped } = mapColumns(['ID', 'Item name', 'COLOR', 'Mystery'], { catalogue_id: ['id'], name: ['item name'], colour: ['colour', 'color'] });
  assert.deepEqual(mapped, { catalogue_id: 'ID', name: 'Item name', colour: 'COLOR' });
  assert.deepEqual(unmapped, ['Mystery']);
});

test('status words', () => {
  assert.equal(statusFrom('Have'), 'owned');
  assert.equal(statusFrom('on the way'), 'arriving');
  assert.equal(statusFrom('Wishlist'), 'wishlist');
  assert.equal(statusFrom('maybe'), null);
});

test('a first import: new items keep their IDs; bad rows are skipped and explained', () => {
  const plan = planCatalogueImport(CSV, empty);
  assert.deepEqual(plan.counts, { new: 3, changed: 0, same: 0, skipped: 4 });
  const ids = plan.writes.insert.garments.map(g => g.catalogue_id);
  assert.deepEqual(ids, ['TE-01', 'TR-03', 'KN-02']);
  const tee = plan.writes.insert.garments[0];
  assert.equal(tee.category, 'TE');
  assert.equal(tee.qty, 2);
  assert.equal(tee.price_cents, 4000);
  assert.equal(tee.raw_measurements_text, 'Length 27", pit to pit 18.5"', 'measurement text kept as written, not guessed');
  assert.equal(plan.writes.insert.garments[1].price_cents, 126000);
  assert.equal(plan.writes.insert.garments[1].status, 'arriving');
  assert.deepEqual(plan.writes.insert.alterations.map(a => [a.description, a.status]), [['Hem to 24in', 'proposed']], 'targets import as proposed, never done');
  const skipped = plan.items.filter(i => i.kind === 'skipped');
  assert.match(skipped[0].problems[0], /known prefix/);
  assert.match(skipped[1].problems[0], /No ID/);
  assert.match(skipped[2].problems[0], /twice/);
  assert.match(skipped[3].problems.join(), /whole number/);
  assert.equal(plan.unmapped.length, 0);
});

test('importing the same file again changes nothing; edits show as changes', () => {
  const first = planCatalogueImport(CSV, empty);
  const garments = first.writes.insert.garments.map(g => ({ ...g, revision: 1 }));
  const existing = { ...empty, garments, alterations: first.writes.insert.alterations };
  const again = planCatalogueImport(CSV, existing);
  assert.deepEqual(again.counts, { new: 0, changed: 0, same: 3, skipped: 4 });
  assert.equal(again.writes.insert.garments.length + again.writes.update.length + again.writes.insert.alterations.length, 0);
  const edited = planCatalogueImport(CSV.replace('Plain test tee,Tee,Brand A,M,Black', 'Plain test tee,Tee,Brand A,M,Navy'), existing);
  assert.deepEqual(edited.writes.update, [{ table: 'garments', id: garments[0].id, revision: 1, fields: { colour: 'Navy' } }]);
});

test('a file without an ID or name column is refused before anything else', () => {
  const plan = planCatalogueImport('Thing,Colour\nx,black', empty);
  assert.deepEqual(plan.missing, ['catalogue_id', 'name']);
  assert.equal(plan.writes.insert.garments.length, 0);
});

test('references: one photo record linked to every garment it shows, no duplicates on re-import', () => {
  const garments = [{ id: 'g-tr', catalogue_id: 'TR-03' }, { id: 'g-te', catalogue_id: 'TE-01' }];
  const refs = 'Reference ID,Garment IDs,Type,Path or URL,View\nREF-0001,TR-03; TE-01,Personal fit photo,photos/one.jpg,Front\nREF-0002,TE-01;ZZ-04,Official product photo,https://example.com/p.jpg,\nREF-0003,KN-99,Generated render,,\nbad,TE-01,,,';
  const plan = planReferenceImport(refs, { ...empty, garments });
  assert.deepEqual(plan.counts, { new: 2, changed: 0, same: 0, skipped: 2 });
  const [a, b] = plan.writes.insert.assets;
  assert.equal(a.ref_id, 'REF-0001'); assert.equal(a.type, 'fit'); assert.equal(a.ingestion_state, 'placeholder');
  assert.equal(b.type, 'product');
  const links = plan.writes.insert.garment_assets;
  assert.deepEqual(links.filter(l => l.asset_id === a.id).map(l => l.garment_id), ['g-tr', 'g-te'], 'one photo, two garments, stored once');
  assert.equal(links.find(l => l.asset_id === a.id).view, 'front');
  assert.match(plan.items.find(i => i.id === 'REF-0002').warnings[0], /ZZ-04/);
  const existing = { ...empty, garments, assets: plan.writes.insert.assets, garment_assets: links };
  const again = planReferenceImport(refs, existing);
  assert.equal(again.writes.insert.assets.length + again.writes.insert.garment_assets.length, 0);
});

test('tags, product codes and shops come in; a file without a column never clears it', async () => {
  const { planCatalogueImport: plan } = await import('../../js/core/catalogue-import.js');
  const empty = { garments: [], alterations: [] };
  const first = plan('ID,Name,Vibes,Product code,Bought from\nTE-01,Made-up tee,"Rockstar; boxy",AB-123,Made-up Shop', empty);
  const g = first.writes.insert.garments[0];
  assert.deepEqual(g.tags, ['rockstar', 'boxy']);
  assert.equal(g.product_code, 'AB-123');
  assert.equal(g.bought_from, 'Made-up Shop');
  const have = { garments: [{ ...g, revision: 1, notes: 'kept' }], alterations: [] };
  const again = plan('ID,Name\nTE-01,Made-up tee', have);
  assert.equal(again.counts.same, 1, 'no columns for tags, code, shop or notes: nothing changes');
  const retag = plan('ID,Name,Tags\nTE-01,Made-up tee,boxy', have);
  assert.deepEqual(retag.writes.update[0].fields, { tags: ['boxy'] });
});

test('suggestions (fill in only): empty facts are filled, yours are kept, and no piece is added', async () => {
  const { planCatalogueImport } = await import('../../js/core/catalogue-import.js');
  const existing = { garments: [{ id: 'g1', catalogue_id: 'TR-01', name: 'Made-up trousers', brand: 'Linea', colour: null, materials: null, revision: 3 }], alterations: [] };
  const plan = planCatalogueImport('ID,Brand,Colour,Materials\nTR-01,Other Co,Charcoal,100% Wool\nTR-02,Linea,Black,\n', existing, { fillOnly: true });
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.writes.update, [{ table: 'garments', id: 'g1', revision: 3, fields: { colour: 'Charcoal', materials: '100% Wool' } }]);
  assert.equal(plan.writes.insert.garments.length, 0);
  assert.match(plan.items[0].warnings.join(' '), /Kept your brand “Linea”; the reply said “Other Co”/);
  assert.match(plan.items[1].problems[0], /TR-02 isn’t in your closet/);
});

test('a file without a Status column never warns about status', async () => {
  const { planCatalogueImport } = await import('../../js/core/catalogue-import.js');
  const existing = { garments: [{ id: 'g1', catalogue_id: 'TR-01', name: 'Made-up trousers', status: 'arriving', revision: 2 }], alterations: [] };
  const plan = planCatalogueImport('ID,Name,Product name\nTR-01,Made-up trousers,MADE-UP WIDE TROUSERS\n', existing);
  assert.deepEqual(plan.items[0].warnings, []);
  assert.deepEqual(plan.writes.update[0].fields, { product_name: 'MADE-UP WIDE TROUSERS' }, 'status stays Arriving');
});

test('new catalogue IDs warn about existing and same-batch duplicates without merging variants', () => {
 const existing = {...empty, garments:[{id:'g', catalogue_id:'TE-01',category:'TE',name:'Test tee',brand:'Maker',size_label:'M',colour:'Black',product_code:'X1'}]};
 const plan = planCatalogueImport('ID,Name,Brand,Size,Colour,Product code\nTE-02,Test tee,Maker,M,Black,X1\nTE-03,Test tee,Maker,L,Black,X1\nTE-04,Test tee,Maker,M,White,X1\nTE-05,Test tee,Maker,M,White,X1',existing);
 assert.equal(plan.counts.new,4);
 assert.match(plan.items[0].warnings.join(' '), /Possible duplicate: TE-01/);
 assert.equal(plan.items[1].warnings.length,0);
 assert.equal(plan.items[2].warnings.length,0);
 assert.match(plan.items[3].warnings.join(' '), /Possible duplicate: TE-04/);
 assert.equal(plan.writes.update.length,0);
});
