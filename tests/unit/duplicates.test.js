import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateCandidates } from '../../js/core/duplicates.js';
test('advisory candidates omit retired pieces, self, and known variants', () => {
 const row={id:'self',category:'TE',name:'Test tee',brand:'Maker',size_label:'M',colour:'Black',product_code:'X1'};
 const g=(id,extra={})=>({...row,id,catalogue_id:id,...extra});
 assert.deepEqual(duplicateCandidates(row,[g('self'),g('TE-01'),g('TE-02',{size_label:'L'}),g('TE-03',{colour:'White'}),g('TE-04',{deleted:true})]).map(x=>x.garment.id),['TE-01']);
});
