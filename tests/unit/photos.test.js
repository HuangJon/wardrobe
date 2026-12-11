import test from 'node:test'; import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fitWithin, nextRefId, storageUsed, storageLevel, fmtBytes, sameFile, mainPhoto, dateFromFile, photoKeys, PHOTO } from '../../js/core/photos.js';
import { crc32, makeZip } from '../../js/core/zip.js';

test('photos keep their whole frame and are never enlarged', () => {
  assert.deepEqual(fitWithin(3024, 4032, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(4032, 3024, 400), { width: 400, height: 300 });
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
});

test('reference IDs continue from the highest ever used', () => {
  assert.equal(nextRefId([]), 'REF-0001');
  assert.equal(nextRefId([{ ref_id: 'REF-0009' }, { ref_id: 'REF-0002', deleted: true }, { ref_id: null }]), 'REF-0010');
});

test('storage counts every copy and uploads in progress, never placeholders or deleted photos', () => {
  const assets = [
    { ingestion_state: 'ready', viewing_bytes: 200000, thumb_bytes: 30000 },
    { ingestion_state: 'uploading', viewing_bytes: 100000, thumb_bytes: 20000 },
    { ingestion_state: 'placeholder' }, { ingestion_state: 'ready', viewing_bytes: 999, thumb_bytes: 1, deleted: true },
  ];
  assert.equal(storageUsed(assets), 350000);
  assert.equal(storageLevel(0), 'ok');
  assert.equal(storageLevel(PHOTO.warnBytes), 'warn');
  assert.equal(storageLevel(PHOTO.blockBytes), 'full');
  assert.equal(fmtBytes(230 * 1024), '230 KB');
  assert.equal(fmtBytes(174 * 1024 * 1024), '174 MB');
});

test('the same file is spotted, so it is stored once', () => {
  const assets = [{ id: 'a', original_sha256: 'abc' }, { id: 'b', original_sha256: 'def', deleted: true }];
  assert.equal(sameFile(assets, 'abc').id, 'a');
  assert.equal(sameFile(assets, 'def'), null, 'a deleted photo does not count');
});

test('the main photo is the front view, then on-me, of ready photos only', () => {
  const assets = [{ id: 'p1', ingestion_state: 'ready', created_at: '1' }, { id: 'p2', ingestion_state: 'ready', created_at: '2' }, { id: 'p3', ingestion_state: 'placeholder', created_at: '0' }];
  const links = [{ garment_id: 'g', asset_id: 'p1', view: 'detail' }, { garment_id: 'g', asset_id: 'p2', view: 'front' }, { garment_id: 'g', asset_id: 'p3', view: 'front' }];
  assert.equal(mainPhoto('g', links, assets).id, 'p2');
  assert.equal(mainPhoto('other', links, assets), null);
});

test('capture dates and storage paths', () => {
  assert.equal(dateFromFile(new Date(2026, 10, 3, 23, 30).getTime()), '2026-11-03');
  assert.equal(dateFromFile(0), null);
  assert.deepEqual(photoKeys('u1', 'a1'), { object_key: 'u1/a1.jpg', thumb_key: 'u1/a1-thumb.jpg' });
});

test('CRC-32 matches the standard', () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  assert.equal(crc32(new Uint8Array()), 0);
});

test('the backup .zip opens with standard tools and every checksum verifies', () => {
  const zip = makeZip([
    { name: 'manifest.json', data: JSON.stringify({ app: 'FORM', photos: 1 }) },
    { name: 'photos/REF-0001.jpg', data: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) },
    { name: 'notes/ünïcode.txt', data: 'made-up' },
  ]);
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  writeFileSync(join(dir, 'b.zip'), zip);
  const out = execFileSync('python3', ['-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print('|'.join(z.namelist())); print(z.read('manifest.json').decode())`, join(dir, 'b.zip')]).toString().trim().split('\n');
  assert.equal(out[0], 'manifest.json|photos/REF-0001.jpg|notes/ünïcode.txt');
  assert.deepEqual(JSON.parse(out[1]), { app: 'FORM', photos: 1 });
});

test('a piece’s photos fall into kinds the closet and the piece page share', async () => {
  const { photoGroups, hasPhotoKind } = await import('../../js/core/photos.js');
  const a = (id, type, state = 'ready') => ({ id, type, ingestion_state: state, deleted: false });
  const data = {
    assets: [a('p1', 'fit'), a('p2', 'product'), a('p3', 'retailer'), a('p4', 'model'), a('p5', 'flat_lay'), a('p6', 'outfit'), a('p7', 'product', 'placeholder'), a('p8', 'outfit'), a('p9', 'render')],
    garment_assets: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p9'].map((asset_id, i) => ({ id: `l${i}`, garment_id: 'g1', asset_id, deleted: false })),
    wear_events: [{ id: 'w1', asset_id: 'p8', deleted: false }],
    wear_event_garments: [{ id: 'x1', wear_event_id: 'w1', garment_id: 'g1', deleted: false }],
  };
  const g = photoGroups('g1', data);
  assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => x.id) : v])),
    { on_me: ['p1'], outfit: ['p6', 'p8'], shop: ['p2', 'p3'], model: ['p4'], my_product: ['p5'], waiting: 1 }, 'a render is never one of the piece’s photos');
  assert.ok(hasPhotoKind(g, 'outfit') && hasPhotoKind(g, 'waiting') && hasPhotoKind(g, 'any') && !hasPhotoKind(g, 'none'));
  const empty = photoGroups('g2', data);
  assert.ok(hasPhotoKind(empty, 'none') && !hasPhotoKind(empty, 'any'));
  assert.ok(!hasPhotoKind(g, 'not_on_me') && hasPhotoKind(empty, 'not_on_me'));
  const shopOnly = photoGroups('g3', { ...data, garment_assets: [{ id: 'l9', garment_id: 'g3', asset_id: 'p2', deleted: false }] });
  assert.ok(hasPhotoKind(shopOnly, 'not_on_me'), 'shop photos aren’t photos of me');
  const outfitOnly = photoGroups('g4', { ...data, garment_assets: [], wear_event_garments: [{ id: 'x2', wear_event_id: 'w1', garment_id: 'g4', deleted: false }] });
  assert.ok(!hasPhotoKind(outfitOnly, 'not_on_me'), 'an outfit photo I was tagged in counts');
});

test('a photo of me in a piece takes its "photo to add" mark off, and only that', async () => {
  const { photoAddedWrites, OF_ME } = await import('../../js/core/photos.js');
  assert.deepEqual(OF_ME, ['fit', 'outfit']);
  const gs = [{ id: 'a', revision: 3, photo_to_add: true }, { id: 'b', revision: 1, photo_to_add: false }, { id: 'c', revision: 2, photo_to_add: true }, { id: 'd', revision: 1, photo_to_add: true, deleted: true }];
  assert.deepEqual(photoAddedWrites(gs, ['a', 'b', 'd']), [{ table: 'garments', id: 'a', revision: 3, fields: { photo_to_add: false } }]);
  assert.deepEqual(photoAddedWrites(gs, []), []);
});

test('the same shop image at another size is one photo: linked, not added twice', async () => {
  const { linkKey, sameLink, photoLinkWrites } = await import('../../js/core/photos.js');
  const k = linkKey('https://cdn.shop.example/s/files/1/a/front_compact_cropped.jpg?v=17');
  assert.equal(k, linkKey('https://cdn.shop.example/s/files/1/a/front.jpg'));
  assert.equal(linkKey('https://www.shop.example/img/b.jpg?width=1920&id=4'), linkKey('https://shop.example/img/b_700x.jpg?id=4'));
  assert.notEqual(linkKey('https://shop.example/img/b.jpg?id=4'), linkKey('https://shop.example/img/b.jpg?id=5'), 'a different picture stays different');
  assert.notEqual(linkKey('https://shop.example/img/front.jpg'), linkKey('https://shop.example/img/back.jpg'));
  const data = { assets: [{ id: 'a1', ref_id: 'REF-0003', source_url: 'https://shop.example/img/b.jpg?width=600', deleted: false }], garment_assets: [{ id: 'l1', garment_id: 'g1', asset_id: 'a1', deleted: false }] };
  assert.equal(sameLink(data.assets, 'https://shop.example/img/b_1024x1024.jpg')?.ref_id, 'REF-0003');
  let n = 0;
  const onOther = photoLinkWrites('https://shop.example/img/b.jpg?width=1920', { garmentId: 'g2', data, newId: () => `n${n++}` });
  assert.deepEqual(onOther.ids, [], 'nothing new stored');
  assert.deepEqual(onOther.skipped.shared, 1);
  assert.deepEqual(onOther.writes.insert.garment_assets.map(l => [l.garment_id, l.asset_id]), [['g2', 'a1']], 'the stored photo is linked to the other piece');
  assert.equal(photoLinkWrites('https://shop.example/img/b_700x.jpg', { garmentId: 'g1', data, newId: () => 'x' }).skipped.already, 1, 'already on this piece');
});

test('links pasted for one piece become waiting photos, skipping non-links and repeats', async () => {
  const { photoLinkWrites } = await import('../../js/core/photos.js');
  const data = {
    assets: [{ id: 'a1', ref_id: 'REF-0007', source_url: 'https://shop.example/a.jpg', deleted: false }],
    garment_assets: [{ id: 'l1', garment_id: 'g1', asset_id: 'a1', deleted: false }],
  };
  let n = 0;
  const r = photoLinkWrites('https://shop.example/a.jpg\nhello\nhttps://shop.example/b.jpg https://shop.example/b.jpg\nhttps://www.other.example/c.png', { garmentId: 'g1', type: 'model', view: 'front', model_height_mm: 1800, size_shown: '2', data, newId: () => `n${n++}` });
  assert.deepEqual(r.skipped, { notLink: 1, already: 1, shared: 0 });
  assert.deepEqual(r.writes.insert.assets.map(a => [a.ref_id, a.source, a.type, a.model_height_mm, a.size_shown, a.ingestion_state]), [
    ['REF-0008', 'shop.example', 'model', 1800, '2', 'placeholder'], ['REF-0009', 'other.example', 'model', 1800, '2', 'placeholder']]);
  assert.deepEqual(r.writes.insert.garment_assets.map(l => [l.garment_id, l.view]), [['g1', 'front'], ['g1', 'front']]);
  assert.equal(photoLinkWrites('https://shop.example/a.jpg', { garmentId: 'g1', data, newId: () => 'x' }).writes, null, 'nothing new, nothing written');
  assert.equal(photoLinkWrites('https://x.example/p.jpg', { garmentId: 'g2', type: 'product', model_height_mm: 1800, data, newId: () => 'x' }).writes.insert.assets[0].model_height_mm, undefined, 'only model photos carry a height');
});

test('a photo knows everything that uses it, so deleting it can say so', async () => {
  const { photoUses, usesWords } = await import('../../js/core/photos.js');
  const data = {
    garments: [{ id: 'g1', catalogue_id: 'TE-01' }, { id: 'g2', catalogue_id: 'TR-01' }, { id: 'g3', catalogue_id: 'TR-02', deleted: true }],
    garment_assets: [{ asset_id: 'a1', garment_id: 'g1' }, { asset_id: 'a1', garment_id: 'g2' }, { asset_id: 'a1', garment_id: 'g3' }, { asset_id: 'a1', garment_id: 'g1', deleted: true }],
    outfits: [{ id: 'o1', look_id: 'LOOK-001', cover_asset_id: 'a1' }, { id: 'o2', look_id: 'LOOK-002' }, { id: 'o3', look_id: 'LOOK-003' }],
    asset_links: [{ asset_id: 'a1', outfit_id: 'o2' }, { asset_id: 'a1', outfit_id: 'o3', deleted: true }],
    wear_events: [{ id: 'w1', asset_id: 'a1' }],
    study_references: [{ study_id: 's1', asset_id: 'a1' }, { study_id: 's1', asset_id: 'a1' }],
    assets: [{ id: 'a1', canvas: false }, { id: 'a2' }],
  };
  const u = photoUses('a1', data);
  assert.deepEqual(u.pieces.map(g => g.catalogue_id), ['TE-01', 'TR-01'], 'removed links and deleted pieces don’t count');
  assert.deepEqual(u.looks.map(o => o.look_id), ['LOOK-001', 'LOOK-002']);
  assert.equal(usesWords(u), '2 pieces, LOOK-001, LOOK-002, 1 worn day, 1 study');
  assert.equal(usesWords(photoUses('a2', data)), '');
});

test('outfit photos are called photos of you, not shop photos', async () => {
  const { kindWords, OF_ME } = await import('../../js/core/photos.js');
  assert.equal(kindWords('outfit'), 'Outfit, on me');
  assert.equal(kindWords('fit'), 'On me');
  assert.equal(kindWords('model'), 'On a model');
  assert.equal(kindWords('product'), 'Shop product photo');
  assert.ok(OF_ME.includes('outfit'));
});

test('arranged photos come first in your order, and the first is the main photo', async () => {
  const { mainPhoto, piecePhotoOrder, arrangeWrites } = await import('../../js/core/photos.js');
  const assets = ['a1', 'a2', 'a3'].map((id, i) => ({ id, ingestion_state: 'ready', created_at: `2026-01-0${i + 1}` }));
  const links = [{ id: 'l1', garment_id: 'g', asset_id: 'a1', view: 'front' }, { id: 'l2', garment_id: 'g', asset_id: 'a2', view: 'back' }, { id: 'l3', garment_id: 'g', asset_id: 'a3', view: 'detail' }];
  assert.equal(mainPhoto('g', links, assets).id, 'a1', 'front first when nothing is arranged');
  const data = { assets, garment_assets: links };
  const w = arrangeWrites('g', ['a3', 'a1', 'a2'], data);
  assert.deepEqual(w.update.map(u => [u.id, u.fields.position]), [['l3', 0], ['l1', 1], ['l2', 2]]);
  const arranged = links.map(l => ({ ...l, position: w.update.find(u => u.id === l.id).fields.position }));
  assert.equal(mainPhoto('g', arranged, assets).id, 'a3');
  assert.deepEqual(piecePhotoOrder('g', { assets, garment_assets: arranged }).map(x => x.a.id), ['a3', 'a1', 'a2']);
  assert.equal(arrangeWrites('g', ['a3', 'a1', 'a2'], { assets, garment_assets: arranged }).update.length, 0, 'nothing to save when unchanged');
});

test('the preview’s sample photos are made up, marked SAMPLE, and only on example pieces', async () => {
  const { SAMPLE_PHOTOS, samplePhotoRows, samplePhotoBlob } = await import('../../js/data/sample-photos.js');
  const { exampleData } = await import('../../js/data/example.js');
  const ids = new Set(exampleData().insert.garments.map(g => g.id));
  const rows = samplePhotoRows();
  assert.equal(rows.assets.length, SAMPLE_PHOTOS.length);
  assert.ok(rows.garment_assets.every(l => ids.has(l.garment_id)), 'every link is to an example piece');
  assert.equal(new Set(rows.assets.map(a => a.ref_id)).size, rows.assets.length, 'reference IDs are unique');
  assert.equal(exampleData().insert.assets.length, 2, 'tests get no sample photos unless asked');
  assert.equal(exampleData({ samplePhotos: true }).insert.assets.length, 2 + SAMPLE_PHOTOS.length);
  const svg = await samplePhotoBlob('example/sx-1.svg').text();
  assert.match(svg, /SAMPLE · REF-0101/);
  assert.equal(samplePhotoBlob('someone/real.jpg'), null);
});
