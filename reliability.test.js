import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { saveLesson, deleteLesson } from './src/api/lessons.js';
import { createRoomSession, getRoomState, resetRoomState, saveStudentAnswer } from './src/api/rooms.js';
import { submitHomework } from './src/api/homework.js';
import { generateAudioWithAI } from './src/api/audio.js';
import { generatePodcastScript } from './src/api/ai.js';
import { createAnswerQueue } from './src/frontend/utils/answerQueue.js';
import worker from './src/worker.js';

const hardFree={AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
const db = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      run: () => stmt.run(...params),
      first: () => stmt.get(...params),
      all: () => ({ results: stmt.all(...params) })
    };
  },
  batch(statements) {
    db.exec('BEGIN');
    try {
      const result = statements.map(stmt => stmt.run());
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
};
const env = { DB };
test('parallel answers preserve nested objects, deletion and first reset', async () => {
  await saveLesson(env, { id: 'demo' });
  const { sessionId: id } = await createRoomSession(env, 'demo');
  const send = (key, value) => saveStudentAnswer(env, id, 'one', key, value);
  const state = () => getRoomState(env, id);
  const answers = async () => (await state()).participants.one.answers;
  assert.equal((await state()).resetEpoch, 0);
  await Promise.all([send('a', true), send('b.2', { words: ['apple'] }), send('c', 0)]);
  assert.deepEqual(await answers(), { a: true, 'b.2': { words: ['apple'] }, c: 0 });
  await send('b.2', null);
  assert.deepEqual(await answers(), { a: true, c: 0 });
  await resetRoomState(env, id);
  assert.ok((await state()).resetEpoch > 0);
  assert.deepEqual(await answers(), {});
  assert.equal(db.prepare('SELECT count(*) n FROM room_shared_answers').get().n, 0);
  await deleteLesson(env, 'demo');
  assert.equal(db.prepare('SELECT count(*) n FROM room_participants').get().n, 0);
});

test('open questions stay ungraded, multiple choice still scores', async () => {
  const submit = () => submitHomework(env, { lessonId: 'hw', answers: { q: { selected: 0 } } });
  assert.ok((await submit()).error);
  await saveLesson(env, { id: 'hw', blocks: [{ id: 'q', type: 'open_input' }] });
  const review = await submit();
  assert.equal(review.total_questions, 0);
  assert.equal(review.percentage, null);
  await saveLesson(env, { id: 'hw', blocks: [{ id: 'q', type: 'multiple_choice', correct: 0 }] });
  assert.equal((await submit()).percentage, 100);
});

test('script generation never claims to have synthesized speech', async () => {
  const AI = { run: async () => ({ response: [1,2,3].map(n => '[PART ' + n + '] A paragraph about travel by train.').join('\n') }) };
  const script = await generatePodcastScript({ ...hardFree,AI }, { topic: 'Travel',allowHosted:true });
  assert.equal(script.parts.length, 3);
  assert.equal(script.audioUrl, undefined);
});

test('invalid speech on both providers returns an error', async () => {
  const AI = { run: async () => new Uint8Array(300) };
  const result = await generateAudioWithAI({ ...hardFree,DB,AI }, { text: 'Hello',allowHosted:true });
  assert.ok(result.error);
  assert.ok(!result.success);
});

test('fallback, multi-chunk MP3 storage and range playback', async () => {
  const bytes = new Uint8Array(100000).fill(42);
  bytes.set([73, 68, 51]);
  const calls = [];
  const AI = { run: async (model, input) => {
    calls.push(model);
    assert.equal(input.encoding, 'mp3');
    if (model.endsWith('2-en')) throw new Error('test failure');
    return new Response(bytes).body;
  } };
  const result = await generateAudioWithAI({ ...hardFree,DB,AI }, { text: 'Hello',allowHosted:true });
  assert.deepEqual(calls, ['@cf/deepgram/aura-2-en', '@cf/deepgram/aura-1']);
  const url = 'https://example.test' + result.audioUrl;
  const response = await worker.fetch(new Request(url), env);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  const range = await worker.fetch(new Request(url, { headers: { Range: 'bytes=0-2' } }), env);
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'ID3');
});

test('retry sends only the latest answer, reset cancels pending writes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const queue = createAnswerQueue(async (id, value) => {
    sent.push(value);
    if (sent.length === 1) throw Error('offline');
  }, () => {});
  queue.push('a', 'old');
  queue.push('a', 'new');
  t.mock.timers.tick(180);
  await Promise.resolve();
  assert.ok(queue.has('a'));
  t.mock.timers.tick(3000);
  await Promise.resolve();
  assert.ok(!queue.has('a'));
  queue.push('a', 'cancel');
  queue.clear();
  t.mock.timers.tick(5000);
  assert.deepEqual(sent, ['new', 'new']);
});

test('suffix and unsatisfiable audio ranges', async () => {
  db.prepare('INSERT INTO audio_clips (id,chunk_idx,mime_type,data_b64) VALUES (?,?,?,?)')
    .run('sample', 0, 'audio/mpeg', btoa('abcdef'));
  const request = range => worker.fetch(new Request('https://example.test/api/audio/sample',
    { headers: { Range: range } }), env);
  assert.equal(await (await request('bytes=-2')).text(), 'ef');
  assert.equal((await request('bytes=6-')).status, 416);
});

test('unkeyed questions do not award points or penalize a learner', async () => {
  await saveLesson(env, {id:'manual', blocks:[
    {type:'gap_fill', id:'g', text:'I [?] here.'},
    {type:'multiple_choice', id:'m', options:['a','b'], correct:0, explanation:'Open / discussion question'},
    {type:'sentence_reorder', id:'s', sentences:['I work']},
    {type:'gap_fill', id:'k', text:'I [am] here.'}
  ]});
  const result = await submitHomework(env, {lessonId:'manual', answers:{
    m:{selected:0}, g:{userAnswers:{'0_1':'live'}}, k:{userAnswers:{'0_1':'am'}},
    s:{sentenceAnswers:{0:{isCorrect:true, selectedWordObjects:[{text:'wrong'}]}}}
  }});
  assert.equal(result.total_questions,2);
  assert.equal(result.percentage,50);
  assert.deepEqual(Object.keys(result.breakdown),['s','k']);
});

test('book copies are private to each teacher and repeat imports preserve edits', async () => {
  const {booksApi} = await import('./src/api/books.js');
  const row = {id:'test-1',level:'A1',title:'Demo',section:'Unit',book:'Demo',pos:1,unit:1,pages:[{blocks:[{type:'text',text:'Example'}]}]};
  const call = (path,owner,master=false) => booksApi(DB,{method:'POST',json:async()=>[row]},
    '/api/books/'+path,owner,master,(data,status=200)=>({data,status}));
  assert.equal((await call('import','teacher')).status,403);
  assert.equal((await call('test-1/copy',null)).status,403);
  await call('import','master_owner',true);
  const {data:{id}} = await call('test-1/copy','teacher');
  await saveLesson(env,{teacher_id:'teacher', id,title:'Edited'});
  await call('import','master_owner',true);
  assert.equal((await call('test-1/copy','teacher')).data.id,id);
  assert.notEqual((await call('test-1/copy','other')).data.id,id);
  assert.equal(db.prepare('SELECT title FROM lessons WHERE id=?').get(id).title,'Edited');
});

test('two clients get identical choice order without mutating the answer key', async () => {
  const {lessonOrder} = await import('./src/frontend/utils/lessonOrder.js');
  const options = ['one','two','three','four'];
  assert.deepEqual(lessonOrder(options,'q1'),lessonOrder([...options],'q1'));
  assert.deepEqual(options,['one','two','three','four']);
});

test('word bank renders one usable phrase and accepts alternative keys', async () => {
  const {bankLabel,areAnswersEquivalent} = await import('./src/frontend/utils/grading.js');
  const key = "I can’t | I cannot";
  assert.equal(bankLabel(key),"I can’t");
  assert.ok(areAnswersEquivalent(bankLabel(key),key));
  assert.ok(areAnswersEquivalent('I cannot',key));
});

import { prepareLesson, prepareBlock } from './src/lessonInput.js';
import { needsReview } from './src/gradingMode.js';
import { transformBlockWithAI, runAiPipeline, sanitizeBlockStructure } from './src/api/ai.js';

test('alternative JSON schemas, nested quizzes and reused IDs become an editable copy', () => {
  const lesson=prepareLesson({id:'do-not-overwrite',teacher_id:'other',slides:[{items:[
    {type:'quiz',questions:[{id:'x',question:'A?',choices:['a','b*']},{id:'x',question:'B?',options:['a','b']}]},
    {type:'true_false',statement:'A fact?',correct:false},
    {type:'gap-fill',text:'I ___ here. You [?] there.',answers:['live','work']}
  ]}]});
  const blocks=lesson.pages[0].blocks;
  assert.equal(lesson.id,undefined);
  assert.equal(lesson.teacher_id,undefined);
  assert.equal(new Set(blocks.map(b=>b.id)).size,4);
  assert.equal(blocks[0].correct,1);
  assert.ok(needsReview(blocks[1]));
  assert.equal(blocks[2].correct,1);
  assert.equal(blocks[3].text,'I [live] here. You [work] there.');
  assert.equal(prepareLesson([{type:'reading',content:'Read'}]).pages[0].blocks[0].text,'Read');
  assert.throws(()=>prepareLesson({pages:[{}]}),/Страница 1/);
  assert.throws(()=>prepareLesson({blocks:[{type:'unknown'}]}),/блок 1/);
  assert.throws(()=>prepareLesson({pages:[]}));
  assert.throws(()=>prepareBlock({type:'categorization',categories:['a','b'],items:[{text:'x',categoryIndex:2}]}));
  assert.equal(sanitizeBlockStructure({type:'quiz',question:'Why?',options:['yes','no']})[0].correct,null);
});

test('grade every scored type together and leave all manual and practice tools unscored', async()=>{
  const lesson=prepareLesson({blocks:[
    {id:'c',type:'multiple_choice',question:'Choose',options:['a','b'],correct:1},
    {id:'t',type:'true_false',statement:'True?',correct:true},
    {id:'g',type:'gap_fill',text:'[can’t|cannot]'},
    {id:'b',type:'gap_fill_bank',text:'[hot]'},
    {id:'i',type:'inline_select',text:'[go|goes*]'},
    {id:'m',type:'matching',pairs:[['one','1']]},
    {id:'s',type:'sentence_reorder',sentences:['We go.']},
    {id:'k',type:'categories',categories:['a','b'],items:[{id:'x',text:'X',categoryIndex:'1'}]},
    {id:'j',type:'inline_select',text:'[go|stay]'},
    {id:'w',type:'wheel',items:['one','two']},
    {id:'f',type:'flashcards',cards:[{front:'have',back:'иметь'}]},
    {id:'o',type:'discussion',prompt:'Why?'}
  ]});
  await saveLesson(env,{...lesson,id:'all-tools'});
  const answers={c:{selected:1},t:{selected:0},g:{userAnswers:{'0_1':'cannot'}},b:{placedSlots:{0:{text:'hot'}}},
    i:{selections:{'0_1':'goes'}},m:{matched:[{left:'one',right:'1'}]},s:{sentenceAnswers:{0:{selectedWordObjects:[{text:'We'},{text:'go'}]}}},
    k:{placements:{x:1}},j:{selections:{'0_1':'stay'}},o:{text:'My view'}};
  const r=await submitHomework(env,{lessonId:'all-tools',answers});
  assert.equal(r.total_questions,8);
  assert.equal(r.score,8);
  assert.equal((await submitHomework(env,{lessonId:'all-tools',answers:{}})).score,0);
});

test('AI retries wrong type and incomplete data, then accepts OpenAI-style Workers output', async()=>{
  const calls=[];
  const AI={run:async(model,input)=>{
    calls.push(model);
    assert.ok(input.messages[1].content.includes('Shorter'));
    if(calls.length===1)return {response:'{"blocks":[{"type":"heading","text":"Wrong"}]}'};
    if(calls.length===2)return {response:'{"blocks":[]}'};
    return {choices:[{message:{content:'{"blocks":[{"type":"text","text":"Short."}]}'}}]};
  }};
  const result=await transformBlockWithAI({...hardFree,AI},{actions:['revise'],sourceBlock:{type:'text',text:'Longer.'},instruction:'Shorter',allowHosted:true});
  assert.match(calls[0],/qwen/);
  assert.match(calls[1],/gemma/);
  assert.equal(result.isFallback,true);
  assert.equal(result.newBlocks[0].text,'Short.');
});
test('AI quota stops same-provider retries and never returns secrets',async()=>{
  let count=0;
  const AI={run:async()=>{count++;throw Error('3036 daily free allocation private-detail')}};
  const result=await runAiPipeline({...hardFree,AI},'system','input',2600,true,Boolean,{allowHosted:true});
  assert.equal(count,1);
  assert.equal(result.data,null);
  assert.doesNotMatch(result.error,/private-detail/);
});

test('catalog correction compares the original and does not change existing teacher copies',async()=>{
  const {booksApi}=await import('./src/api/books.js');
  const before={id:'original',book:'Demo',level:'A1',unit:1,pos:1,section:'One',title:'One',pages:[{id:'page',title:'Demo',blocks:[{id:'b',type:'text',text:'Old'}]}]};
  const api=(part,record)=>booksApi(DB,{method:'POST',json:async()=>[record]},'/api/books/'+part,'master_owner',true,v=>v);
  assert.equal((await api('import',before)).changed,1);
  const {id}=await api('original/copy');
  const next=structuredClone(before);
  next.pages[0].blocks[0].text='New';
  assert.equal((await api('import',{...next,before})).changed,1);
  assert.equal((await api('import',{...before,before})).changed,0);
  assert.equal(JSON.parse(db.prepare('SELECT data FROM lessons WHERE id=?').get(id).data).pages[0].blocks[0].text,'Old');
});

import {answerParts,hasWrittenBlanks} from './src/gradingMode.js';
test('reference and input tables preserve rows, open blanks and explicit keys',()=>{
  const base={type:'table',columns:['Item','Answer'],rows:[['Example','one'],['2',null]]};
  const b=prepareBlock(base);
  assert.equal(b.type,'gap_fill');
  assert.equal(b.text.split('\n')[2],'| 2 | [?] |');
  assert.ok(needsReview(b));
  assert.equal(prepareBlock({...base,rows:[['A','B']]}).type,'text');
  assert.deepEqual(prepareBlock({...base,answers:['two']}).answers,['two']);
  assert.throws(()=>prepareBlock({...base,rows:[['A']]}));
});
test('legacy numbered exercise treats bracket hints as literal text',()=>{
  const b={type:'text',text:'Example [you / go]\n1. Why ___ [she / go]?'};
  assert.ok(hasWrittenBlanks(b) && needsReview(b));
  assert.deepEqual(answerParts(b.text,b),['Example [you / go]\n1. Why ','___',' [she / go]?']);
  assert.equal(hasWrittenBlanks({type:'text',text:'___'}),false);
});

import {gapTable,layoutWarnings} from './src/lessonLayout.js';
import {readBookArchive} from './src/bookArchive.js';
import {zipSync,strToU8} from 'fflate';

test('recognizes repeated rows independent of the topic and leaves uncertain text alone',()=>{
  const text='NameAgeGuest 1[?][?]Guest 2[?][?]';
  assert.deepEqual(gapTable([text]).rows,[['','Name','Age'],['Guest 1','[?]','[?]'],['Guest 2','[?]','[?]']]);
  assert.equal(gapTable([text+'[?]']),null);
  assert.deepEqual(gapTable(['A\tB','1\t[?]']).indices,[0,1]);
  assert.deepEqual(gapTable(['intro','|A|B|','|---|---|','|1|[?]|']).indices,[1,3]);
  const b={type:'gap_fill',text:'undivided[?][?]'};
  assert.deepEqual(layoutWarnings(prepareLesson([b])),['1.1']);
});
test('book ZIP reads JSON only and produces repeatable IDs in natural order', async()=>{
  const json=strToU8(JSON.stringify({title:'Lesson',pages:[{blocks:[{type:'text',text:'Read'}]}]}));
  const zip=zipSync({'Book/02_Animals/10_Z.json':json,'Book/02_Animals/2_A.json':json,'Book/cover.png':new Uint8Array()});
  const result=await readBookArchive(zip,'book.zip');
  assert.deepEqual(result.map(r=>r.pos),[2,10]);
  assert.equal(result[0].section,'Animals');
  assert.deepEqual(await readBookArchive(zip,'book.zip',result),result);
  await assert.rejects(readBookArchive(zipSync({'bad.json':strToU8('!')}),'x.zip'),/bad.json/);
});

import {remainingPairs} from './src/frontend/utils/lessonOrder.js';
test('matching consumes one pair, including repeated labels on either side',()=>{
  const {pairs}=prepareBlock({type:'matching',pairs:[['A','one'],['B','one'],['B','two'],['B','two']]});
  assert.deepEqual(remainingPairs(pairs,[pairs[0]]),pairs.slice(1));
  assert.deepEqual(remainingPairs(pairs,[pairs[2]]),pairs.slice(0,3));
  assert.deepEqual(remainingPairs(pairs,[{left:'A',right:'two'}]),pairs);
  assert.deepEqual(remainingPairs(pairs,pairs),[]);
  assert.throws(()=>prepareBlock({type:'matching',pairs:[['','one']]}));
});

import {planBookUpdate} from './src/bookArchive.js';
import {booksApi} from './src/api/books.js';

test('owner can back up, rename, delete and restore a book without losing personal work',async()=>{
  const call=(part,input,master=true)=>booksApi(DB,{method:'POST',json:async()=>input},
    '/api/books/'+part,'owner',master,(data,status=200)=>({data,status}));
  const rows=[1,2].map(n=>({id:'shelf-'+n,book:'Shelf',title:'Title '+n,level:'A2',unit:1,section:'Part',pos:n,
    pages:[{blocks:[{type:'text',text:'Exercise'}]}]}));
  const spec={book:'Shelf',ids:rows.map(r=>r.id)};
  await call('import',rows);
  const {data:{id}}=await call('shelf-1/copy');
  await submitHomework(env,{lessonId:id,answers:{}});
  const personal=()=>db.prepare('SELECT * FROM lessons WHERE id=?').get(id);
  const scores=()=>db.prepare('SELECT * FROM homework_submissions WHERE lesson_id=?').all(id);
  const original=personal(),saved=scores();
  assert.ok(original && saved.length);
  for (const action of ['delete','export','rename'])
    assert.equal((await call('manage/'+action,{...spec,name:'New'},false)).status,403);
  assert.equal((await call('manage/delete',{...spec,ids:['shelf-1']})).status,409);
  assert.equal((await call('manage/delete',{...spec,ids:['shelf-1','other']})).status,409);
  assert.equal((await call('manage/rename',{...spec,name:'Demo'})).status,409);
  assert.equal((await call('manage/rename',{...spec,name:'New'})).data.changed,2);
  assert.equal((await call('manage/delete',spec)).status,409);
  spec.book='New';
  const backup=(await call('manage/export',spec)).data;
  assert.equal(backup.length,2);
  assert.equal(backup[1].folder_name,'New / Part');
  const plan=planBookUpdate([{...rows[0],title:'Revised'},{...rows[1],id:'shelf-3',pos:3}],backup);
  assert.equal(plan.kept,1);
  assert.equal(plan.added,1);
  assert.equal(plan.replaced,1);
  assert.equal((await call('import',plan.items)).data.changed,2);
  assert.equal((await call('manage/delete',spec)).status,409);
  assert.equal((await call('manage/delete',{...spec,ids:[...spec.ids,'shelf-3']})).data.changed,3);
  assert.deepEqual(personal(),original);
  assert.deepEqual(scores(),saved);
  assert.equal((await call('import',backup)).data.changed,2);
  assert.deepEqual((await call('manage/export',spec)).data,backup);
  assert.throws(()=>planBookUpdate([{...rows[0],section:'Unrelated'}],backup));
});

test('multi-line exported grids retain the original line numbers for answers',()=>{
  const grid=gapTable(['Intro','NameAge','Guest 1[?][?]','Guest 2[?][?]','Discuss']);
  assert.deepEqual(grid.indices,[1,2,3]);
  assert.deepEqual(grid.rows[2],['Guest 2','[?]','[?]']);
  assert.equal(grid.end,4);
});
