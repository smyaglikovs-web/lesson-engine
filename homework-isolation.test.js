import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './src/worker.js';
import { signJWT } from './src/api/auth.js';
import { ensureTables } from './src/db/schema.js';

// In-memory D1 substitute, no network or production data.
const store = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const statement = store.prepare(sql);
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      async run() { return statement.run(...params); },
      async first() { return statement.get(...params); },
      async all() { return { results: statement.all(...params) }; }
    };
  }
};
const env = { DB, JWT_SECRET: crypto.randomUUID() };
const actors = {
  a: { id: 'usr_a', name: 'Sasha', role: 'student' },
  b: { id: 'usr_b', name: 'Sasha', role: 'student' },
  teacher: { id: 'usr_t', name: 'Teacher A', role: 'teacher' },
  otherTeacher: { id: 'usr_s', name: 'Teacher B', role: 'teacher' },
  master: { id: 'master_owner', name: 'Owner', role: 'admin', isMaster: true }
};
const tokens = {};
async function route(path, actor, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (actor) headers.Authorization = 'Bearer ' + tokens[actor];
  const response = await worker.fetch(new Request('https://class.example.test' + path, {
    method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined
  }), env);
  return { status: response.status, data: await response.json() };
}

before(async () => {
  await ensureTables(env);
  for (const [key, actor] of Object.entries(actors)) tokens[key] = await signJWT(actor, env.JWT_SECRET);
  const addLesson = store.prepare('INSERT INTO lessons (id, teacher_id, title, data) VALUES (?, ?, ?, ?)');
  for (const [id, owner] of [['one','usr_t'], ['two','usr_s'], ['three','master_owner']]) {
    addLesson.run(id, owner, id, '{"pages":[]}');
  }
  const addWork = store.prepare('INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers) VALUES (?,?,?,?,?,?,?)');
  addWork.run('a1','one','usr_a','Sasha',2,3,'{}');
  addWork.run('b2','two','usr_b','Sasha',8,8,'{}');
  addWork.run('old','one','','Sasha',0,1,'{}');
  addWork.run('a2','two','usr_a','Sasha',1,1,'{}');
  addWork.run('owner','three','usr_b','Sasha',0,4,'{}');
});
after(() => store.close());

test('history follows the signed-in account; equal and historical display names do not merge', async () => {
  const { status, data } = await route('/api/student/history?studentName=Sasha', 'a');
  assert.equal(status, 200);
  assert.deepEqual(data.map(x => x.id).sort(), ['a1','a2']);
  assert.ok(data.every(x => x.lesson_title && x.answers === '{}'));
  assert.equal((await route('/api/student/history')).status, 401);
});

test('each teacher sees homework totals for their own lessons only (including archived guest records)', async () => {
  const own = await route('/api/students', 'teacher');
  assert.equal(own.status, 200);
  assert.deepEqual(own.data.map(x => [x.totalSubmissions, x.earnedPoints, x.possiblePoints]).sort(), [[1,0,1], [1,2,3]]);
  const others = await route('/api/students', 'otherTeacher');
  assert.deepEqual(others.data.map(x => x.earnedPoints).sort(), [1,8]);
  const master = await route('/api/students', 'master');
  assert.equal(master.data.reduce((n,x) => n+x.totalSubmissions,0), 5);
  assert.equal((await route('/api/students', 'a')).status, 403);
});

test('submissions list is available to lesson owner and admin; master catalog is not shared gradebook', async () => {
  const mine = await route('/api/homework/one', 'teacher');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.data.map(x => x.id).sort(), ['a1','old']);
  assert.equal((await route('/api/homework/two','teacher')).status,403);
  assert.equal((await route('/api/homework/three','teacher')).status,403);
  assert.equal((await route('/api/homework/three','master')).status,200);
});

test('new signed-in homework uses verified identity; anonymous classwork remains a separate guest', async () => {
  const call = (actor, studentId) => route('/api/homework/submit', actor, {
    lessonId:'one', studentName:'Device name', studentId, answers:{}
  });
  const registered = await call('a', 'stu_device12');
  const guest = await call(null, 'stu_device12');
  const oldDevice = await call(null, actors.a.id);
  for (const x of [registered, guest, oldDevice]) assert.equal(x.status, 200);
  const row = id => store.prepare('SELECT student_id,student_name FROM homework_submissions WHERE id=?').get(id);
  assert.equal(row(registered.data.id).student_id, actors.a.id);
  assert.equal(row(registered.data.id).student_name, actors.a.name);
  assert.equal(row(guest.data.id).student_id, 'stu_device12');
  assert.equal(row(oldDevice.data.id).student_id, '');
  const after = await route('/api/student/history','a');
  assert.ok(after.data.some(x => x.id === registered.data.id));
  assert.ok(!after.data.some(x => [guest.data.id, oldDevice.data.id].includes(x.id)));
});
