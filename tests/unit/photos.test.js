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
