import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePhotoName } from '../../js/core/photo-names.js';

test('file names say which piece, which view and what kind', () => {
  assert.deepEqual(parsePhotoName('TR-05_front.jpg'), { garmentIds: ['TR-05'], refId: null, view: 'front', type: null });
  assert.deepEqual(parsePhotoName('CG-05+SH-04 on me.png'), { garmentIds: ['CG-05', 'SH-04'], refId: null, view: 'fit', type: 'fit' });
  assert.deepEqual(parsePhotoName('te01 label 2.jpeg').garmentIds, ['TE-01']);
  assert.equal(parsePhotoName('te01 label 2.jpeg').view, 'label');
  assert.deepEqual(parsePhotoName('FW-02 product side.webp'), { garmentIds: ['FW-02'], refId: null, view: 'side', type: 'product' });
  assert.deepEqual(parsePhotoName('REF-0011.jpg'), { garmentIds: [], refId: 'REF-0011', view: null, type: null });
  assert.equal(parsePhotoName('KN-01_flatlay_back.jpg').type, 'flat_lay');
});

test('names without an ID give nothing to go on, and unknown prefixes are ignored', () => {
  assert.deepEqual(parsePhotoName('IMG_0246.jpeg').garmentIds, []);
  assert.deepEqual(parsePhotoName('ZZ-01 front.jpg').garmentIds, []);
  assert.deepEqual(parsePhotoName('photo.jpg'), { garmentIds: [], refId: null, view: null, type: null });
});
