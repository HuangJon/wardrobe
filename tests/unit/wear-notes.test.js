import test from 'node:test'; import assert from 'node:assert/strict';
import { notesOnPhoto, notesOnPiece, wearNoteWrites, briefLines } from '../../js/core/wear-notes.js';

const data = {
  assets: [{ id: 'p1', ref_id: 'REF-0101', captured_on: '2026-12-07' }, { id: 'p2', ref_id: 'REF-0102', captured_on: '2026-12-09' }, { id: 'p3', ref_id: 'REF-0103', deleted: true }],
  observations: [
    { id: 'o1', asset_id: 'p1', about: 'waist', text: 'Sat at my hips with the belt', garment_refs: ['TR-01'], created_at: '1' },
    { id: 'o2', asset_id: 'p2', about: 'hem', text: 'Pooled on the shoe', garment_refs: ['TR-01', 'FW-01'], created_at: '2' },
    { id: 'o3', asset_id: 'p3', about: 'hem', text: 'On a deleted photo', garment_refs: ['TR-01'] },
    { id: 'o4', study_id: 's', text: 'A study finding', garment_refs: ['TR-01'] },
  ],
};

test('notes belong to a photo and to the pieces they name, newest photo first', () => {
  assert.deepEqual(notesOnPhoto('p1', data).map(o => o.id), ['o1']);
  assert.deepEqual(notesOnPiece({ catalogue_id: 'TR-01' }, data).map(x => x.o.id), ['o2', 'o1'], 'deleted photos and study findings left out');
  assert.deepEqual(notesOnPiece({ catalogue_id: 'FW-01' }, data).map(x => x.o.id), ['o2']);
});

test('a note is yours, from wearing it, and needs words', () => {
  const w = wearNoteWrites({ id: 'n', assetId: 'p1', about: 'length', text: '  Ends at the hip  ', pieces: ['JK-03', 'JK-03'] });
  const row = w.insert.observations[0];
  assert.deepEqual([row.text, row.garment_refs, row.author, row.evidence_type], ['Ends at the hip', ['JK-03'], 'me', 'physical_fitting']);
  assert.ok(wearNoteWrites({ id: 'n', assetId: 'p1', text: ' ' }).error);
  assert.ok(wearNoteWrites({ id: 'n', assetId: 'p1', about: 'vibes', text: 'x' }).error);
});

test('briefs carry notes as observations, never as measurements', () => {
  assert.match(briefLines({ catalogue_id: 'TR-01' }, data)[0], /Hem and break: Pooled on the shoe \(worn 2026-12-09, REF-0102; an observation, not a measurement\)/);
});
