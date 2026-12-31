import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readDraftSlots,newDraftSlot,readDraftMaterial} from './src/frontend/components/builder/draftSlots.js';
const root='lesson-draft:teacher-a:new';
const alt=newDraftSlot(root,'lesson-1234567890abcdef');
function memory(values){
  const map=new Map(Object.entries(values));
  return {get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,setItem(){throw Error('must not write or duplicate data');},removeItem(){throw Error('must not delete');}};
}
test('legacy raw JSON, ID, backup and progressive checkpoint are never moved or duplicated for another slot',()=>{
  const raw='malformed raw JSON',backup='{"title":"Old backup"}',staged='opaque signed checkpoint';
  const s=memory({[root]:raw,[root+':id']:'lesson-old12345678',[root+':before-json']:backup,[root+':progressive-v1']:staged,[alt]:'{"title":"Another lesson"}',[alt+':id']:'lesson-alternate1234','lesson-draft:teacher-b:new':'{"title":"another owner"}'});
  assert.deepEqual(readDraftSlots(root,()=>s),{slots:[{key:root,title:'Old backup'},{key:alt,title:'Another lesson'}],unavailable:false});
  assert.equal(readDraftMaterial(root,()=>s),raw);assert.equal(readDraftMaterial(alt,()=>s),'{"title":"Another lesson"}');
  assert.equal(s.getItem(root+':before-json'),backup);assert.equal(s.getItem(root+':progressive-v1'),staged);assert.equal(s.getItem(root+':id'),'lesson-old12345678');
});
test('progressive-only, backup-only, empty raw drafts survive reload; orphan ID is not a displayed draft',()=>{
  const backupSlot=newDraftSlot(root,'lesson-backup12345');
  const checkpointSlot=newDraftSlot(root,'lesson-staged12345');
  const emptySlot=newDraftSlot(root,'lesson-empty123456');
  const orphanSlot=newDraftSlot(root,'lesson-orphan12345');
  const s=memory({[backupSlot+':before-json']:'{"title":"Recoverable backup"}',[checkpointSlot+':progressive-v1']:'opaque',[emptySlot]:'',[orphanSlot+':id']:'lesson-orphan12345',[root+':slot:wrong:before-json']:'{"title":"not a slot"}'});
  assert.deepEqual(readDraftSlots(root,()=>s).slots,[{key:backupSlot,title:'Recoverable backup'},{key:checkpointSlot,title:'Поэтапный черновик'},{key:emptySlot,title:'Черновик без названия'}]);
  assert.equal(readDraftMaterial(backupSlot,()=>s),'{"title":"Recoverable backup"}');assert.equal(readDraftMaterial(emptySlot,()=>s),'');
});
test('storage access failure has explicit warning, does not imply old material deleted',()=>{
  const fail=()=>{throw new Error('SecurityError');};
  assert.deepEqual(readDraftSlots(root,fail),{slots:[],unavailable:true});
  assert.equal(readDraftMaterial(root,fail),null);
  assert.deepEqual(readDraftSlots(null,fail),{slots:[],unavailable:false});
});
