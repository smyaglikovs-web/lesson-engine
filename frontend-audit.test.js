import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editorIndex,reorderEditorItems,removeEditorPage,removeEditorBlock,moveEditorBlock} from './src/frontend/components/builder/editorIdentity.js';
import {updateBuilderBlock} from './src/frontend/components/builder/builderAi.js';
import {parseWordBankText} from './src/wordBank.js';
import {submitHomework} from './src/api/homework.js';
import {createRoomStorage} from './src/frontend/utils/roomStorage.js';
import {studentAccuracy,averageAccuracy,compareAccuracy} from './src/frontend/utils/studentProgress.js';
import {apiFetch} from './src/frontend/utils/api.js';
import {createDraftWriteGuard} from './src/frontend/components/builder/draftSlots.js';

const blocks=[{id:'dup',type:'text',text:'Original one'},{id:'dup',type:'text',text:'Original two'},{id:'other',type:'text',text:'Keep unchanged'}];
const pages=[{id:'page',title:'One',blocks},{id:'page',title:'Two',blocks:[{id:'dup',type:'text',text:'Different page'}]}];
test('legacy duplicate IDs: selected page/block deletion and update preserve every sibling byte-for-byte',()=>{
 const lesson={title:'Old lesson',pages};assert.equal(editorIndex(pages,{id:'page'}),-1);assert.equal(editorIndex(blocks,{id:'dup'}),-1);
 assert.deepEqual(removeEditorPage(lesson,pages[0]).pages,[pages[1]]);assert.equal(removeEditorPage(lesson,{id:'page'}),lesson);
 const removed=removeEditorBlock(lesson,pages[0],blocks[1]);assert.deepEqual(removed.pages[0].blocks,[blocks[0],blocks[2]]);assert.equal(removed.pages[1],pages[1]);
 const edited=updateBuilderBlock(lesson,'page','dup',blocks[1],{...blocks[1],text:'Edited'},pages[0]);assert.deepEqual(edited.pages[0].blocks,[blocks[0],{...blocks[1],text:'Edited'},blocks[2]]);assert.equal(edited.pages[1],pages[1]);
 assert.equal(removeEditorBlock(lesson,pages[0],{id:'dup'}),lesson);
});
test('malformed drag indices never create/remove pages; exact selected block moves with stable IDs',()=>{
 for(const value of [NaN,Infinity,-1,3,'0',.5,null,undefined])assert.equal(reorderEditorItems(blocks,value,0),blocks);
 for(const value of [NaN,Infinity,-1,4,'0',.5,null,undefined])assert.equal(moveEditorBlock({pages},pages[0],blocks[0],value).pages,pages);
 const moved=moveEditorBlock({pages},pages[0],blocks[1],0);assert.deepEqual(moved.pages[0].blocks,[blocks[1],blocks[0],blocks[2]]);assert.equal(moved.pages[1],pages[1]);
 assert.deepEqual(moveEditorBlock({pages},pages[0],blocks[0],3,'divider').pages[0].blocks,[blocks[1],blocks[2],blocks[0]]);
});
test('bank parser aligns real gaps with their actual position and reserves old ? ordinal without grading it',()=>{
 const x=parseWordBankText('A [___] B [cat] C [?] D [dog|hound] E [] End');
 assert.deepEqual(x.segments.map(s=>s.kind),['text','manual','text','key','text','manual','text','key','text','manual','text']);
 assert.deepEqual(x.keys.map(k=>[k.slotIndex,k.answer]),[[0,'cat'],[2,'dog|hound']]);assert.equal(x.manualCount,3);
 assert.deepEqual(parseWordBankText('A [red] B [blue]').keys.map(k=>[k.slotIndex,k.answer]),[[0,'red'],[1,'blue']]);
});
test('actual homework grade preserves known old bank ordinals and excludes unknown keys',async()=>{
 const raw={title:'Legacy bank',pages:[{id:'p',blocks:[{id:'b',type:'gap_fill_bank',text:'A [___] B [cat] C [?] D [dog|hound] E []'}]}]};
 const {DatabaseSync}=await import('node:sqlite');const {ensureTables}=await import('./src/db/schema.js');const db=new DatabaseSync(':memory:');
 const env={DB:{prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...args){params=args;return this;},run:()=>stmt.run(...params),first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)})};},batch(stmts){db.exec('BEGIN');try{const result=stmts.map(stmt=>stmt.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
 await ensureTables(env);db.prepare('INSERT INTO lessons (id,title,level,topic,data) VALUES (?,?,?,?,?)').run('legacy','Legacy','B1','Bank',JSON.stringify(raw));
 const answer={placedSlots:{0:{id:'w-0-cat',text:'cat'},1:{id:'w-1-?',text:'?'},2:{id:'w-2-dog',text:'hound'}},manualAnswers:{0:'teacher review',1:'maybe',2:'another'},submitted:true};
 const result=await submitHomework(env,{lessonId:'legacy',studentId:'stu_a',studentName:'Synthetic',answers:{b:answer}});
 assert.equal(result.success,true);assert.equal(result.score,2);assert.equal(result.total_questions,2);assert.deepEqual(result.breakdown.b,{earned:2,max:2,isFullyCorrect:true});
 const saved=db.prepare('SELECT answers FROM homework_submissions').get();assert.deepEqual(JSON.parse(saved.answers).userAnswers.b,answer);db.close();
});
test('room storage denial/quota does not throw, report failure and preserve established keys',()=>{
 let count=0;const bad=createRoomStorage(()=>{throw Error('denied');},()=>count++);assert.equal(bad.getItem('ls_ans_room'),null);assert.equal(bad.setItem('ls_ans_room','{}'),false);assert.equal(bad.removeItem('ls_ans_room'),false);assert.equal(count,3);
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};const safe=createRoomStorage(()=>storage,()=>assert.fail());assert.equal(safe.setItem('ls_ans_room','{}'),true);assert.equal(safe.getItem('ls_ans_room'),'{}');assert.equal(safe.removeItem('ls_ans_room'),true);
});
test('manual-only progress does not count as zero accuracy; genuine zero remains scored',()=>{
 const ungraded={possiblePoints:0,accuracyPercentage:null},zero={possiblePoints:2,accuracyPercentage:0},good={possiblePoints:4,accuracyPercentage:100};assert.equal(studentAccuracy(ungraded),null);assert.equal(studentAccuracy(zero),0);assert.equal(averageAccuracy([ungraded,zero,good]),50);assert.equal(averageAccuracy([ungraded]),null);assert.deepEqual([ungraded,zero,good].sort(compareAccuracy),[good,zero,ungraded]);
});
test('API invalid successful JSON, timed-out response body and explicit cancellation are never false success',async t=>{
 let mode='invalid';t.mock.method(globalThis,'fetch',async(_url,options)=>mode==='invalid'?new Response('<html>bad proxy</html>',{status:200}):{ok:true,status:200,json:()=>new Promise((resolve,reject)=>{if(options.signal.aborted)reject(new DOMException('Aborted','AbortError'));else options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});})});
 await assert.rejects(apiFetch('/api/test',{auth:false,timeoutMs:1000}),/некорректный ответ/);mode='hang';await assert.rejects(apiFetch('/api/test',{auth:false,timeoutMs:20}),/Превышено время/);
 const controller=new AbortController();const result=apiFetch('/api/test',{auth:false,signal:controller.signal,timeoutMs:1000});controller.abort();await assert.rejects(result,/отменён/);
});
test('another tab cannot silently overwrite or remove newer draft raw/backup/ID bundle',()=>{
 const data=new Map(),s={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};const a=createDraftWriteGuard('draft',()=>s),b=createDraftWriteGuard('draft',()=>s);
 assert.equal(a.current(),true);assert.equal(b.current(),true);a.write('draft:id','first');a.write('draft','first material');assert.equal(a.current(),true);assert.equal(b.current(),false);assert.equal(data.get('draft'),'first material');
 assert.equal(b.acceptLatest(),true);b.write('draft:before-json','backup');b.write('draft','second material');assert.equal(a.current(),false);assert.equal(b.current(),true);assert.equal(data.get('draft'),'second material');
});


test('legacy numeric-string placements are visible and grade like numeric indices; invalid choices stay unplaced',async()=>{
 const {numericChoiceIndex,categoryExpectedIndex,categoryPlacementIndex}=await import('./src/frontend/utils/grading.js');
 assert.equal(numericChoiceIndex(' 0 '),0);assert.equal(numericChoiceIndex('1'),1);for(const v of ['',false,null,[],{},-1,1.5,'1.2'])assert.equal(numericChoiceIndex(v),null);
 assert.equal(categoryExpectedIndex({categoryIndex:'0'},['First','Second']),0);assert.equal(categoryExpectedIndex({categoryIndex:'9'},['First','Second']),null);assert.equal(categoryExpectedIndex({categoryIndex:null},['First']),null);
 const placements={cat:'0',dog:1,unknown:null,invalid:'4',stale:0};assert.equal(categoryPlacementIndex(placements,'cat',2),0);assert.equal(categoryPlacementIndex(placements,'dog',2),1);assert.equal(categoryPlacementIndex(placements,'unknown',2),null);assert.equal(categoryPlacementIndex(placements,'invalid',2),null);assert.equal(categoryPlacementIndex(placements,'missing',2),null);
});
