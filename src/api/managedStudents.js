import { checkRateLimit, getJwtSecret, getManagedStudentJwtSecret, signJWT, telegramAccessGuard } from './auth.js';

const TTL = 24 * 60 * 60;
const SESSION_TTL = 30 * TTL;
const now = () => Math.floor(Date.now()/1000);
const missing = 'Не найдено или нет доступа.';
const teacherId = user => user?.role==='admin'||user?.isMaster ? 'master_owner' : user?.role==='teacher' && user.id;
const validName = name => typeof name==='string' && name.trim().length>0 && name.trim().length<=120;
const validId = id => typeof id==='string' && id.length>0 && id.length<=200;
const validStudentId = id => /^usr_managed_[a-f0-9-]{36}$/.test(id||'');
const changes = result => Number(result?.meta?.changes ?? result?.changes ?? 0);
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const hash = async token => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))));
const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const badInvite = {error:'Приглашение недействительно, уже использовано или истекло. Попросите преподавателя выдать новое.'};

// Each teacher sees only their own explicitly created learner cards. Prior
// guest submissions and registered accounts remain separate; no name matching.
export async function listManagedStudents(db, owner) {
  const {results}=await db.prepare(`
    SELECT m.id,m.name,m.created_at,m.archived_at,m.activated_at,
      CASE WHEN m.invite_expires_at>? AND m.invite_hash IS NOT NULL THEN 1 ELSE 0 END AS invite_pending,
      (SELECT COUNT(*) FROM student_assignments a WHERE a.student_id=m.id AND a.teacher_id=m.teacher_id) AS assignments,
      (SELECT COUNT(*) FROM student_assignments a WHERE a.student_id=m.id AND a.teacher_id=m.teacher_id AND a.submission_id IS NOT NULL) AS submitted
    FROM managed_students m WHERE m.teacher_id=? ORDER BY m.archived_at IS NOT NULL,m.name,m.id
  `).bind(now(),owner).all();
  return results||[];
}

const assignmentFields = `
  a.id,a.lesson_id,a.title,a.level,a.created_at,a.submitted_at,
  CASE WHEN a.submission_id IS NOT NULL THEN 'submitted'
       WHEN l.id IS NULL THEN 'unavailable' ELSE 'assigned' END AS status
`;
export async function getStudentAssignment(db, student, assignmentId, guard=null) {
  if(!validId(assignmentId))return null;
  return db.prepare(`
    SELECT ${assignmentFields}
    FROM student_assignments a JOIN managed_students m ON m.id=a.student_id AND m.teacher_id=a.teacher_id
    LEFT JOIN lessons l ON l.id=a.lesson_id AND (a.teacher_id='master_owner' OR l.teacher_id=a.teacher_id)
    WHERE a.id=? AND a.student_id=? AND m.archived_at IS NULL ${guard?'AND '+guard.sql:''}
  `).bind(assignmentId,student,...(guard?.params||[])).first();
}
export async function getStudentAssignments(db, student, guard=null) {
  const {results}=await db.prepare(`
    SELECT ${assignmentFields}
    FROM student_assignments a JOIN managed_students m ON m.id=a.student_id AND m.teacher_id=a.teacher_id
    LEFT JOIN lessons l ON l.id=a.lesson_id AND (a.teacher_id='master_owner' OR l.teacher_id=a.teacher_id)
    WHERE a.student_id=? AND m.archived_at IS NULL ${guard?'AND '+guard.sql:''}
    ORDER BY a.created_at DESC,a.id DESC LIMIT 200
  `).bind(student,...(guard?.params||[])).all();
  return results||[];
}

// One valid unused invite per card. The UPDATE ... RETURNING is a single
// atomic SQLite operation even when two devices try the same invitation.
export async function managedStudentRoutes(request, env, path, user, readJson, reply, ip) {
  const method=request.method,db=env.DB;
  if(path==='/api/auth/student-invite'&&method==='POST'){
    const secret=await getManagedStudentJwtSecret(env);
    if(!secret)return reply({error:'Вход не настроен.'},503);
    if(!checkRateLimit('student_invite_redeem:'+ip,20,60000).allowed)return reply({error:'Слишком много попыток. Попробуйте позже.'},429);
    const body=await readJson(request,2048);
    if(typeof body?.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))return reply(badInvite,400);
    const stamp=now();
    const row=await db.prepare(`
      UPDATE managed_students
        SET invite_hash=NULL,invite_expires_at=NULL,activated_at=?
      WHERE invite_hash=? AND invite_expires_at>? AND archived_at IS NULL
      RETURNING id,name,session_version
    `).bind(stamp,await hash(body.token),stamp).first();
    if(!row)return reply(badInvite,401);
    const learner={id:row.id,name:row.name,role:'student',isMaster:false,managedStudent:true,sessionVersion:Number(row.session_version)};
    return reply({success:true,token:await signJWT(learner,secret,SESSION_TTL),user:learner});
  }
  if(path==='/api/student/assignments'||path.startsWith('/api/student/assignments/')){
    if(!user?.id||user.role!=='student')return reply({error:'Войдите в личный кабинет ученика.'},401);
    if(method!=='GET')return reply({error:'Метод не поддерживается.'},405);
    if(path==='/api/student/assignments')return reply(await getStudentAssignments(db,user.id,telegramAccessGuard(user)));
    const id=path.slice('/api/student/assignments/'.length);
    const row=await getStudentAssignment(db,user.id,id,telegramAccessGuard(user));
    return row?reply(row):reply({error:missing},404);
  }

  if(path!=='/api/teacher/students'&&!path.startsWith('/api/teacher/students/')&&path!=='/api/teacher/assignments')return null;
  const owner=teacherId(user);
  if(!owner)return reply({error:'Требуется вход преподавателя.'},403);

  if(path==='/api/teacher/students'){
    if(method==='GET')return reply(await listManagedStudents(db,owner));
    if(method==='POST'){
      const body=await readJson(request,2048);
      if(!validName(body?.name))return reply({error:'Введите имя (до 120 символов).'},400);
      const id='usr_managed_'+crypto.randomUUID();
      await db.prepare('INSERT INTO managed_students (id,teacher_id,name) VALUES (?,?,?)').bind(id,owner,body.name.trim()).run();
      return reply({success:true,id});
    }
    return reply({error:'Метод не поддерживается.'},405);
  }

  if(path==='/api/teacher/assignments'&&method==='POST'){
    const body=await readJson(request,4096);
    if(!validStudentId(body?.studentId)||!validId(body?.lessonId))return reply({error:'Выберите ученика и сохранённый урок.'},400);
    const id='asn_'+crypto.randomUUID();
    // Never trust a client-supplied title or ownership. Preserve the existing
    // master catalog rights; regular teachers can assign only their own lessons.
    const result=await db.prepare(`
      INSERT INTO student_assignments (id,teacher_id,student_id,lesson_id,title,level)
      SELECT ?,m.teacher_id,m.id,l.id,COALESCE(l.title,'Урок'),l.level
      FROM managed_students m JOIN lessons l ON l.id=?
      WHERE m.id=? AND m.teacher_id=? AND m.archived_at IS NULL
        AND (m.teacher_id='master_owner' OR l.teacher_id=m.teacher_id)
      ON CONFLICT(student_id,lesson_id) WHERE submission_id IS NULL DO NOTHING
    `).bind(id,body.lessonId,body.studentId,owner).run();
    if(changes(result)>0)return reply({success:true,id,reused:false});
    // Copy again after a lost response: reuse the existing pending assignment.
    const existing=await db.prepare(`
      SELECT a.id FROM student_assignments a
      JOIN managed_students m ON m.id=a.student_id AND m.teacher_id=a.teacher_id
      JOIN lessons l ON l.id=a.lesson_id AND (a.teacher_id='master_owner' OR l.teacher_id=a.teacher_id)
      WHERE a.student_id=? AND a.lesson_id=? AND a.teacher_id=? AND m.archived_at IS NULL AND a.submission_id IS NULL
    `).bind(body.studentId,body.lessonId,owner).first();
    return existing?reply({success:true,id:existing.id,reused:true}):reply({error:missing},404);
  }

  const match=/^\/api\/teacher\/students\/([^/]+)\/(rename|archive|restore|invite|assignments)$/.exec(path);
  if(!match||!validStudentId(match[1]))return reply({error:missing},404);
  const [,id,action]=match;
  if(action==='assignments'&&method==='GET'){
    const own=await db.prepare('SELECT id FROM managed_students WHERE id=? AND teacher_id=?').bind(id,owner).first();
    if(!own)return reply({error:missing},404);
    const {results}=await db.prepare(`
      SELECT ${assignmentFields},h.score,h.total_questions
      FROM student_assignments a
      LEFT JOIN lessons l ON l.id=a.lesson_id AND (a.teacher_id='master_owner' OR l.teacher_id=a.teacher_id)
      LEFT JOIN homework_submissions h ON h.id=a.submission_id AND h.student_id=a.student_id AND h.lesson_id=a.lesson_id
      WHERE a.student_id=? AND a.teacher_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 200
    `).bind(id,owner).all();
    return reply(results||[]);
  }
  if(method!=='POST')return reply({error:'Метод не поддерживается.'},405);
  let result;
  if(action==='rename'){
    const body=await readJson(request,2048);
    if(!validName(body?.name))return reply({error:'Введите имя (до 120 символов).'},400);
    result=await db.prepare('UPDATE managed_students SET name=? WHERE id=? AND teacher_id=?').bind(body.name.trim(),id,owner).run();
  } else if(action==='archive'){
    // Revocation and archival happen together; no learner history is deleted.
    result=await db.prepare('UPDATE managed_students SET archived_at=?,session_version=session_version+1,invite_hash=NULL,invite_expires_at=NULL WHERE id=? AND teacher_id=? AND archived_at IS NULL').bind(now(),id,owner).run();
  } else if(action==='restore'){
    result=await db.prepare('UPDATE managed_students SET archived_at=NULL WHERE id=? AND teacher_id=? AND archived_at IS NOT NULL').bind(id,owner).run();
  } else if(action==='invite'){
    if(!getJwtSecret(env))return reply({error:'Вход не настроен.'},503);
    if(!checkRateLimit('student_invite_issue:'+owner,30,60000).allowed)return reply({error:'Слишком много приглашений. Попробуйте позже.'},429);
    const token=newToken(),expiresAt=now()+TTL;
    // A replacement invite revokes previous devices immediately. Neither the
    // server's list response nor D1 stores the plaintext invitation.
    result=await db.prepare(`
      UPDATE managed_students SET invite_hash=?,invite_expires_at=?,session_version=session_version+1
      WHERE id=? AND teacher_id=? AND archived_at IS NULL
    `).bind(await hash(token),expiresAt,id,owner).run();
    return changes(result)>0?reply({success:true,token,expiresAt}):reply({error:missing},404);
  } else return reply({error:missing},404);
  return changes(result)>0?reply({success:true}):reply({error:missing},404);
}
