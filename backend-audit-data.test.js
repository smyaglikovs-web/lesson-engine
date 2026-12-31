import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {ensureTables} from './src/db/schema.js';
import {getSingleLesson,saveLesson,getLessons,createFolder,deleteFolder} from './src/api/lessons.js';
import {submitHomework,getStudentsDirectory} from './src/api/homework.js';

// Real SQL in memory, no production data, no network. Capture SELECTs to show
// owner filtering occurs in the database, rather than reading other teachers.
const db=new DatabaseSync(':memory:'),queries=[];
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...values){params=values;return this;},run(){return stmt.run(...params);},first(){queries.push([sql,...params]);return stmt.get(...params);},all(){queries.push([sql,...params]);return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const env={DB,JWT_SECRET:'synthetic-audit-data-secret'};
const teacher={role:'teacher',id:'usr_audit_teacher',name:'Synthetic teacher'},other={role:'teacher',id:'usr_audit_other',name:'Synthetic other'},master={role:'admin',id:'master_owner',isMaster:true};
async function call(path,actor,payload,method=payload===undefined?'GET':'POST'){
 const token=actor?await signJWT(actor,env.JWT_SECRET):null;
 const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),env);return{status:r.status,data:await r.json()};
}

test('homework never grades null, empty string, false or array as correct zero index; numeric legacy strings still work',async()=>{
  const blocks=[{id:'quiz',type:'multiple_choice',question:'Which?',options:['A','B'],correct:0},{id:'sort',type:'categorization',categories:['A','B'],items:[{id:'item',text:'Value',categoryIndex:0},{id:'legacy-missing',text:'Unkeyed',categoryIndex:null}]}];
  await saveLesson(env,{id:'audit-grading',teacher_id:teacher.id,blocks});
  for(const invalid of [null,'','   ',false,[],[0],undefined,{}]){
    const result=await submitHomework(env,{lessonId:'audit-grading',studentName:'Synthetic learner',answers:{quiz:{selected:invalid},sort:{placements:{item:invalid,'legacy-missing':0}}}});
    assert.equal(result.score,0,JSON.stringify(invalid));assert.equal(result.total_questions,2);assert.equal(result.breakdown.sort.max,1);
  }
  for(const valid of [0,'0',' 0 ']){
    const result=await submitHomework(env,{lessonId:'audit-grading',studentName:'Synthetic learner',answers:{quiz:{selected:valid},sort:{placements:{item:valid,'legacy-missing':0}}}});
    assert.equal(result.score,2);assert.equal(result.total_questions,2);
  }
});

test('directory does not fabricate possible points or marks for ungraded learners; legacy display name cannot merge signed user ID',async()=>{
  await saveLesson(env,{id:'audit-ungraded',teacher_id:other.id,blocks:[{id:'open',type:'open_input',prompt:'Answer in your own words.'}]});
  await submitHomework(env,{lessonId:'audit-ungraded',studentId:'usr_audit_student',studentName:'Named student',answers:{open:{text:'My view'}}});
  await submitHomework(env,{lessonId:'audit-ungraded',studentId:'',studentName:'usr_audit_student',answers:{}});
  const rows=await getStudentsDirectory(env,other.id);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.totalSubmissions===1&&r.possiblePoints===0&&r.accuracyPercentage===null));
});

test('lesson list enforces existing teacher scope inside one SQL query, keeps master all/my and old null owner',async()=>{
  await saveLesson(env,{id:'audit-own',teacher_id:teacher.id,title:'Own lesson'});
  await saveLesson(env,{id:'audit-other',teacher_id:other.id,title:'Other lesson'});
  await saveLesson(env,{id:'audit-master',teacher_id:'master_owner',title:'Master lesson'});
  db.prepare('INSERT INTO lessons(id,teacher_id,title,data) VALUES(?,NULL,?,?)').run('audit-null','Null lesson','{"pages":[]}');
  queries.length=0;const mine=await call('/api/lessons',teacher);assert.equal(mine.status,200);assert.ok(mine.data.every(l=>l.teacher_id===teacher.id));
  assert.equal(queries.filter(([sql])=>/SELECT .* FROM lessons WHERE/.test(sql)).length,1);assert.ok(queries.some(([sql,...args])=>sql.includes('AND teacher_id = ?')&&args.includes(teacher.id)));
  const own=await call('/api/lessons?scope=my',master);assert.ok(own.data.some(l=>l.id==='audit-null'));assert.ok(own.data.some(l=>l.id==='audit-master'));assert.ok(own.data.every(l=>l.teacher_id===null||l.teacher_id==='master_owner'));
  const all=await call('/api/lessons',master);assert.ok(all.data.some(l=>l.id==='audit-other'));
  // Atomic guard blocks a conflicting write even if a separate read was
  // stale, but preserves the previous explicitly permitted legacy NULL row.
  const denied=await saveLesson(env,{id:'audit-other',teacher_id:teacher.id,title:'Forbidden'},{restrictOwner:true});assert.equal(denied.code,'owner_mismatch');assert.equal((await getSingleLesson(env,'audit-other')).title,'Other lesson');
  const legacy=await saveLesson(env,{id:'audit-null',teacher_id:teacher.id,title:'Existing legacy edit'},{restrictOwner:true});assert.equal(legacy.success,true);
});

test('server rejects oversized UTF-8 new lesson/work without replacing old content; large legacy may save without growth',async()=>{
  await saveLesson(env,{id:'audit-save',teacher_id:teacher.id,title:'Original',blocks:[{id:'read',type:'text',text:'Original reading'}]});
  const oversized='я'.repeat(910000); // >1.8MB UTF-8, not 910KB characters
  const rejected=await call('/api/lessons',teacher,{id:'audit-save',title:'Replacement',blocks:[{id:'read',type:'text',text:oversized}]});assert.equal(rejected.status,400);assert.match(rejected.data.error,/1,8 МБ/);assert.equal((await getSingleLesson(env,'audit-save')).title,'Original');
  const stored={id:'audit-large-legacy',teacher_id:teacher.id,title:'Legacy large',level:'B1',topic:'General',description:'',folder_name:'',pages:[{id:'p1',title:'Part 1',blocks:[{id:'read',type:'text',text:'x'.repeat(1830000)}]}]};
  db.prepare('INSERT INTO lessons(id,teacher_id,title,data) VALUES(?,?,?,?)').run(stored.id,teacher.id,stored.title,JSON.stringify(stored));
  assert.equal((await saveLesson(env,stored,{restrictOwner:true})).success,true);const grown=structuredClone(stored);grown.pages[0].blocks[0].text+='more';assert.match((await saveLesson(env,grown,{restrictOwner:true})).error,/1,8 МБ/);
  // Actual old data may be just below the D1 maximum but inside our margin.
  // The headroom must never prevent an unchanged old record from being saved.
  const near=structuredClone(stored);near.id='audit-near-hard-limit';near.pages[0].blocks[0].text='x'.repeat(1998800);
  const nearJson=JSON.stringify(near),size=new TextEncoder().encode(nearJson).length;
  assert.ok(size<2000000&&size+1024>2000000,size);
  db.prepare('INSERT INTO lessons(id,teacher_id,title,data) VALUES(?,?,?,?)').run(near.id,teacher.id,near.title,nearJson);
  assert.equal((await saveLesson(env,near,{restrictOwner:true})).success,true);
  const impossible=structuredClone(near);impossible.pages[0].blocks[0].text+='x'.repeat(2000);assert.match((await saveLesson(env,impossible,{restrictOwner:true})).error,/слишком большой/);
  const work=await call('/api/homework/submit',null,{lessonId:'audit-save',studentName:'Synthetic',answers:{read:{text:oversized}}});assert.equal(work.status,422);assert.match(work.data.error,/слишком большая/);
  assert.equal(db.prepare('SELECT count(*) n FROM homework_submissions WHERE lesson_id=?').get('audit-save').n,0);
});

test('deleted folder stays cleared on read without changing legacy blocks',async()=>{
  const folder=await createFolder(env,'Synthetic folder');
  const content={id:'audit-folder-lesson',teacher_id:teacher.id,folder_name:folder.name,blocks:[{id:'old',type:'text',text:'Keep exact',customLegacy:'unchanged'}]};
  await saveLesson(env,content);const before=(await getSingleLesson(env,content.id)).pages;
  assert.equal((await deleteFolder(env,folder.id)).success,true);const after=await getSingleLesson(env,content.id);assert.equal(after.folder_name,'');assert.deepEqual(after.pages,before);
  const raw=JSON.parse(db.prepare('SELECT data FROM lessons WHERE id=?').get(content.id).data);assert.equal(raw.folder_name,'');assert.equal(raw.blocks,undefined,'blocks-only legacy import stored once as native pages');assert.equal(raw.pages[0].blocks[0].customLegacy,'unchanged');
});

test('new catalog chapter over actual D1 2MB row limit is reported before any batch write',async()=>{
  const chapter={id:'audit-big-chapter',book:'Synthetic book',title:'Large chapter',level:'C1',section:'Reading',unit:1,pos:1,pages:[{blocks:[{type:'text',text:'я'.repeat(1000000)}]}]};
  const r=await call('/api/books/import',master,[chapter]);assert.equal(r.status,400);assert.match(r.data.error,/2 МБ/);assert.equal(db.prepare('SELECT count(*) n FROM book_lessons WHERE id=?').get(chapter.id).n,0);
});
