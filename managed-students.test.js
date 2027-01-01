import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFileSync } from 'node:fs';
import { signJWT, verifyJWT, getManagedStudentJwtSecret } from './src/api/auth.js';

const secret='synthetic-managed-students-jwt-secret';
const teacher={id:'usr_teacher_a',role:'teacher',name:'Teacher'};
const other={id:'usr_teacher_b',role:'teacher',name:'Other'};
const legacy={id:'usr_legacy_pupil',role:'student',name:'Same'};
const master={id:'master_owner',role:'admin',isMaster:true,name:'Owner'};
const compatibilityDate=readFileSync(new URL('./wrangler.toml',import.meta.url),'utf8').match(/^compatibility_date\s*=\s*"([^"\n]+)"/m)[1];

test('actual local workerd/D1: roster, invite, assignment, legacy and cross-account isolation',async t=>{
  // The actual Worker and pinned runtime, in-memory D1 only, no remote access.
  const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker.js',modulesRoot:'.',compatibilityDate,
    d1Databases:{DB:'synthetic-managed-student-db'},bindings:{JWT_SECRET:secret},
    outboundService:()=>{throw Error('No external network in test');}});
  try {
    const db=await mf.getD1Database('DB');
    const tA=await signJWT(teacher,secret),tB=await signJWT(other,secret),tLegacy=await signJWT(legacy,secret),tMaster=await signJWT(master,secret);
    const route=async(path,token,body,ip='192.0.2.10')=>{
      const r=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',
        headers:{'Content-Type':'application/json','cf-connecting-ip':ip,...(token?{Authorization:'Bearer '+token}:{})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
    };
    const ok=async(...args)=>{const a=await route(...args);assert.equal(a.status,200,JSON.stringify(a.data));return a.data;};
    const deleteRoute=async(id,token)=>{
      const r=await mf.dispatchFetch('http://localhost/api/lessons/'+id,{method:'DELETE',headers:{Authorization:'Bearer '+token}});
      return {status:r.status,data:await r.json()};
    };
    const sql=(q,...p)=>db.prepare(q).bind(...p);
    const roster='/api/teacher/students', invite='/api/auth/student-invite', assignments='/api/teacher/assignments', mine='/api/student/assignments';
    await ok('/api/auth/me',tA); // schema
    await sql("INSERT INTO users (id,role,email,password_hash,name) VALUES (?,?,?,?,?)",legacy.id,'student','legacy@example.test','synthetic-hash',legacy.name).run();
    await sql("INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)",'one',teacher.id,'One','{"pages":[{"id":"p","blocks":[{"id":"q","type":"multiple_choice","correct":0}]}]}').run();
    await sql("INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)",'two',other.id,'Two','{"pages":[]}').run();
    await sql("INSERT INTO book_lessons VALUES (?,?,?,?,?,?,?,?)",'b1','Book','B1',1,'Section',1,'Book lesson','{}').run();
    await sql("INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers) VALUES (?,?,?,?,?,?,?)",'old-guest','one','stu_old1','Same',1,1,'{}').run();
    await sql("INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers) VALUES (?,?,?,?,?,?,?)",'old-user','one',legacy.id,'Same',1,1,'{}').run();
    await sql("INSERT INTO dictionary (id,student_id,word) VALUES (?,?,?)",'old-dict',legacy.id,'legacy').run();

    let a,b,c,issued,tokenA,tokenB,as;
    await t.test('teacher-only stable cards; names do not merge and owner isolation',async()=>{
      assert.equal((await route(roster)).status,403);
      assert.equal((await route(roster,tLegacy)).status,403);
      assert.equal((await route(roster,tA,{name:'   '})).status,400);
      a=(await ok(roster,tA,{name:'Same',id:legacy.id,teacher_id:other.id})).id;
      b=(await ok(roster,tA,{name:'Same'})).id;
      c=(await ok(roster,tB,{name:'Same'})).id;
      assert.match(a,/^usr_managed_/);assert.notEqual(a,b);assert.notEqual(a,legacy.id);
      assert.deepEqual((await ok(roster,tA)).map(x=>x.id).sort(),[a,b].sort());
      assert.deepEqual((await ok(roster,tB)).map(x=>x.id),[c]);
      assert.deepEqual(await ok(roster,tMaster),[]);
      for(const action of ['rename','archive','restore','invite'])assert.equal((await route(roster+'/'+a+'/'+action,tB,{name:'Evil'})).status,404);
      assert.equal((await route(roster+'/'+a+'/assignments',tB)).status,404);
      await ok(roster+'/'+a+'/rename',tA,{name:'Same renamed'});
      assert.equal((await ok(roster,tA)).find(x=>x.id===a).name,'Same renamed');
    });
    await t.test('hashed invite, one-time atomic consume, expiry, no secret or ID access',async()=>{
      issued=await ok(roster+'/'+a+'/invite',tA,{});
      const row=await sql('SELECT invite_hash,invite_expires_at FROM managed_students WHERE id=?',a).first();
      assert.match(issued.token,/^[a-f0-9]{64}$/);assert.equal(issued.expiresAt,row.invite_expires_at);
      assert.notEqual(row.invite_hash,issued.token);assert.match(row.invite_hash,/^[a-f0-9]{64}$/);
      assert.doesNotMatch(JSON.stringify(await ok(roster,tA)),/invite_hash|session_version|invite_expires_at/);
      assert.equal((await route(invite,null,{token:a})).status,400);
      assert.equal((await route('/api/dictionary?studentId='+a)).status,403);
      const two=await Promise.all([route(invite,null,{token:issued.token}),route(invite,null,{token:issued.token})]);
      assert.deepEqual(two.map(r=>r.status).sort(),[200,401]);const successful=two.find(r=>r.status===200);tokenA=successful.data.token;
      assert.equal(successful.cache,'no-store');assert.equal(successful.data.user.id,a);
      // The old release's JWT verifier must reject the new session even if
      // the application is rolled back; the new signing domain can't mint an admin.
      assert.equal((await verifyJWT(tokenA,secret)).valid,false);
      const managedPayload=(await verifyJWT(tokenA,await getManagedStudentJwtSecret({JWT_SECRET:secret}))).payload;
      assert.equal(managedPayload.exp-managedPayload.iat,30*24*60*60);

      const managedSecret=await getManagedStudentJwtSecret({JWT_SECRET:secret});
      assert.equal((await route(roster,await signJWT(master,managedSecret))).status,403);
      assert.equal((await ok('/api/auth/me',tokenA)).user.name,'Same renamed');
      assert.equal((await sql('SELECT invite_hash FROM managed_students WHERE id=?',a).first()).invite_hash,null);
      const expired=await ok(roster+'/'+b+'/invite',tA,{});
      await sql('UPDATE managed_students SET invite_expires_at=unixepoch()-1 WHERE id=?',b).run();
      assert.equal((await route(invite,null,{token:expired.token})).status,401);
      const fresh=await ok(roster+'/'+b+'/invite',tA,{});
      tokenB=(await ok(invite,null,{token:fresh.token})).token;
      assert.equal((await route('/api/auth/me',await signJWT({id:a,role:'student'},secret))).status,401);
      assert.equal((await route(roster,tokenA)).status,403);
    });
    await t.test('assignment server checks owner/lesson, id is not credential, no view by other users',async()=>{
      assert.equal((await route(assignments,tB,{studentId:a,lessonId:'two'})).status,404);
      assert.equal((await route(assignments,tA,{studentId:a,lessonId:'two'})).status,404);
      assert.equal((await route(assignments,tA,{studentId:legacy.id,lessonId:'one'})).status,400);
      assert.equal((await route(assignments,tokenA,{studentId:a,lessonId:'one'})).status,403);
      as=(await ok(assignments,tA,{studentId:a,lessonId:'one',title:'fake',status:'submitted'})).id;
      assert.equal((await ok(assignments,tA,{studentId:a,lessonId:'one'})).id,as);
      assert.equal((await ok(mine+'/'+as,tokenA)).title,'One');
      assert.equal((await route(mine+'/'+as)).status,401);
      assert.equal((await route(mine+'/'+as,tokenB)).status,404);
      assert.equal((await route(mine+'/'+as,tLegacy)).status,404);
      assert.deepEqual(await ok(mine,tokenB),[]);
      assert.deepEqual(await ok(mine,tLegacy),[]);
      // The public legacy content link remains available; it doesn't grant assignment access.
      assert.equal((await route('/api/lessons/one')).status,200);
      // A pending assignment protects the lesson even before any answer exists.
      assert.equal((await deleteRoute('one',tA)).status,409);
      assert.equal((await route('/api/lessons/one')).status,200);
      assert.equal((await ok(mine+'/'+as,tokenA)).status,'assigned');

    });
    await t.test('only exact authenticated assigned submission changes state; replay and guest remain separate',async()=>{
      const record={assignmentId:as,lessonId:'one',studentId:b,studentName:'Wrong',answers:{q:{selected:0}}};
      assert.equal((await route('/api/homework/submit',null,record)).status,401);
      assert.equal((await route('/api/homework/submit',tokenB,record)).status,404);
      assert.equal((await route('/api/homework/submit',tokenA,{...record,lessonId:'two'})).status,404);
      const guest=await ok('/api/homework/submit',null,{lessonId:'one',studentId:a,studentName:'Same',answers:{}});
      assert.equal((await sql('SELECT student_id FROM homework_submissions WHERE id=?',guest.id).first()).student_id,'');
      await ok('/api/homework/submit',tokenA,{lessonId:'one',answers:{}});
      assert.equal((await ok(mine+'/'+as,tokenA)).status,'assigned');
      const two=await Promise.all([route('/api/homework/submit',tokenA,record),route('/api/homework/submit',tokenA,record)]);
      assert.deepEqual(two.map(r=>r.status).sort(),[200,409]);
      const sub=two.find(r=>r.status===200).data;assert.equal(sub.score,1);assert.equal(sub.total_questions,1);
      const stored=await sql('SELECT student_id,student_name FROM homework_submissions WHERE id=?',sub.id).first();
      assert.equal(stored.student_id,a);assert.equal(stored.student_name,'Same renamed');
      assert.equal((await ok(mine+'/'+as,tokenA)).status,'submitted');
      assert.equal((await ok(roster+'/'+a+'/assignments',tA))[0].score,1);
      const denied=await deleteRoute('one',tA);assert.equal(denied.status,409);assert.equal(denied.data.code,'assignment_retention');
      // Deliberately skip the new precheck to model an old Worker or a
      // concurrent assignment that appears just before D1 deletion.
      await assert.rejects(db.batch([sql('DELETE FROM homework_submissions WHERE lesson_id=?','one'),sql('DELETE FROM lessons WHERE id=?','one')]),/managed_assignment_retention/);
      assert.equal((await sql('SELECT id FROM homework_submissions WHERE id=?',sub.id).first()).id,sub.id);
      assert.equal((await ok(mine+'/'+as,tokenA)).status,'submitted');

      assert.equal((await ok(roster,tA)).find(x=>x.id===a).submitted,1);
      assert.equal((await ok('/api/student/history',tokenA)).length,2);
      assert.deepEqual(await ok('/api/student/history',tokenB),[]);
      assert.equal((await ok('/api/student/history',tLegacy))[0].id,'old-user');
      const fresh=await ok(assignments,tA,{studentId:a,lessonId:'one'});assert.notEqual(fresh.id,as);
    });
    await t.test('dictionary, revocation/reinvite, archive/restore and old data preserved',async()=>{
      await ok('/api/dictionary/add',tokenA,{studentId:b,word:'Private word'});
      assert.equal((await ok('/api/dictionary?studentId='+b,tokenA))[0].word,'Private word');
      assert.deepEqual(await ok('/api/dictionary?studentId='+a,tokenB),[]);
      const newLink=await ok(roster+'/'+a+'/invite',tA,{});
      assert.equal((await route('/api/auth/me',tokenA)).status,401);
      assert.equal((await route('/api/dictionary?studentId=guest',tokenA)).status,401);
      assert.equal((await route(invite,null,{token:issued.token})).status,401);
      tokenA=(await ok(invite,null,{token:newLink.token})).token;
      await ok(roster+'/'+a+'/archive',tA,{});
      assert.equal((await route('/api/auth/me',tokenA)).status,401);
      assert.equal((await route(roster+'/'+a+'/invite',tA,{})).status,404);
      assert.equal((await route(assignments,tA,{studentId:a,lessonId:'one'})).status,404);
      assert.equal((await ok(roster+'/'+a+'/assignments',tA)).length,2);
      await ok(roster+'/'+a+'/restore',tA,{});
      assert.equal((await route('/api/auth/me',tokenA)).status,401);
      tokenA=(await ok(invite,null,{token:(await ok(roster+'/'+a+'/invite',tA,{})).token})).token;
      assert.equal((await ok('/api/dictionary',tokenA))[0].word,'Private word');
      assert.equal((await ok(mine,tokenA)).length,2);
      assert.equal((await sql('SELECT COUNT(*) AS n FROM users').first()).n,1);
      assert.equal((await sql('SELECT COUNT(*) AS n FROM book_lessons').first()).n,1);
      assert.equal((await sql('SELECT COUNT(*) AS n FROM lessons').first()).n,2);
      assert.equal((await sql('SELECT student_id FROM homework_submissions WHERE id=?','old-guest').first()).student_id,'stu_old1');
      assert.equal((await ok('/api/dictionary',tLegacy))[0].word,'legacy');
    });
    await t.test('legacy deletion still works and concurrent assign/delete never orphans an assignment',async()=>{
      await sql("INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)",'unassigned',teacher.id,'Unassigned','{"pages":[]}').run();
      await sql("INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers) VALUES (?,?,?,?,?,?,?)",'unrelated-old','unassigned','stu_old1','Same',1,1,'{}').run();
      assert.equal((await deleteRoute('unassigned',tA)).status,200);
      assert.equal(await sql('SELECT id FROM homework_submissions WHERE id=?','unrelated-old').first(),null);
      assert.equal((await route('/api/lessons/unassigned')).status,404);
      await sql("INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)",'racer',teacher.id,'Race','{"pages":[]}').run();
      const [creation,deletion]=await Promise.all([route(assignments,tA,{studentId:b,lessonId:'racer'}),deleteRoute('racer',tA)]);
      if(creation.status===200){
        assert.equal(deletion.status,409);
        assert.equal((await route('/api/lessons/racer')).status,200);
        assert.equal((await ok(mine+'/'+creation.data.id,tokenB)).status,'assigned');
      }else{
        assert.equal(creation.status,404);
        assert.equal(deletion.status,200);
        assert.equal((await route('/api/lessons/racer')).status,404);
      }
    });
  } finally {await mf.dispose();}
});

test('private invite fragment and assignment draft keys never reuse guest or other-account drafts',async()=>{
  const {inviteFromHash,studentInviteUrl,studentAssignmentUrl}=await import('./src/frontend/utils/managedStudentLinks.js');
  const {roomDraftKey}=await import('./src/frontend/utils/classroomMode.js');
  const token='0'.repeat(64),origin='https://example.test';
  const link=new URL(studentInviteUrl(origin,token));
  assert.equal(link.search,'');assert.equal(inviteFromHash(link.hash),token);
  assert.equal(inviteFromHash('#student-invite=usr_managed_id'),null);
  assert.equal(studentAssignmentUrl(origin,'asn_a'),'https://example.test/?assignment=asn_a');
  assert.notEqual(roomDraftKey('assigned','asn_a','student-a'),roomDraftKey('assigned','asn_a','student-b'));
  assert.notEqual(roomDraftKey('assigned','asn_a','student-a'),roomDraftKey('homework','asn_a','student-a'));
});
