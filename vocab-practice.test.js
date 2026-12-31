import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {prepareLesson} from './src/lessonInput.js';
import {generateVocabLesson,inspectWordListText,normalizeVocabWords} from './src/frontend/utils/vocabParser.js';
import {PRACTICE_MODES,MAX_VOCAB_PACK_WORDS,MAX_PRACTICE_WORDS,inspectVocabPracticeText,normalizePracticeWords,createVocabSession,currentVocabQuestion,answerVocabQuestion,vocabSessionSummary,nextVocabRound,reviewVocabMistakes,describePracticePack,createVocabPracticeLesson,createLocalVocabPracticeLesson,readVocabPracticeLesson,hasGradedVocabHomework} from './src/frontend/utils/vocabPractice.js';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
const sample=[{word:'train',translation:'поезд',example:'Take the train to London.'},{word:'ticket',translation:'билет',example:'Show me your ticket.'},{word:'journey',translation:'поездка',example:'Enjoy your journey.'},{word:'platform',translation:'платформа',example:'Wait on the platform.'},{word:'luggage',translation:'багаж',example:'Keep your luggage nearby.'},{word:'station',translation:'станция',example:'Meet at the station.'},{word:'coffee',translation:'кофе',example:'I ordered a coffee.'},{word:'museum',translation:'музей',example:'Visit the museum.'},{word:'map',translation:'карта',example:'Open the map.'},{word:'hotel',translation:'гостиница',example:'Book a hotel.'},{word:'arrival',translation:'прибытие',example:'Check the arrival time.'},{word:'departure',translation:'отправление',example:'Check the departure time.'}];
const pack=Array.from({length:36},(_,i)=>({word:`term ${i+1}`,translation:`значение ${i+1}`,example:`Review term ${i+1} today.`}));
function correctAnswer(s){const q=s.queue[0];return q.options?q.correctOption:q.expected[0];}
function correct(s){const q=currentVocabQuestion(s);return answerVocabQuestion(s,{questionId:q.id,answer:correctAnswer(s)}).session;}
function finish(s){let steps=0;while(currentVocabQuestion(s)){s=correct(s);if(++steps>1000)throw Error('Nonterminating queue');}return s;}

test('new CSV/TSV/dash import accepts bare terms and missing translations, original line issues, no invented fields; legacy parser remains intact',()=>{
 const raw='\uFEFFword\ttranslation\texample\ntrain\tпоезд\tTake the train, please.\nlook after\n"café, shop",,"Meet me at the café, shop."\nticket — билет — Show your ticket.\nTRAIN\tПОЕЗД\tDuplicate\n;missing word;example\n"bad quote\n---\nstation\t\tWait at the station.\n';
 const result=inspectVocabPracticeText(raw);assert.equal(result.headerCount,1);assert.equal(result.duplicateCount,1);assert.equal(result.invalidCount,3);assert.equal(result.bareCount,3);assert.equal(result.words.length,5);assert.deepEqual(result.rows.map(r=>r.line),[2,3,4,5,10]);assert.deepEqual(result.words[1],{word:'look after',translation:'',example:''});assert.equal(result.words[2].example,'Meet me at the café, shop.');assert.equal(result.words[4].translation,'');assert.equal(result.words[4].example,'Wait at the station.');assert.deepEqual(result.issues.map(i=>i.line),[6,7,8,9]);
 assert.equal(inspectWordListText('look after').words.length,0);assert.equal(normalizeVocabWords([{word:'station'}]).length,0);
 const long={word:'a'.repeat(161),translation:'meaning'};assert.equal(inspectVocabPracticeText(long.word).invalidCount,1);assert.throws(()=>createVocabPracticeLesson('x','B1',[long]));assert.equal(normalizePracticeWords([long]).length,1); // historical dictionary entry retained
});

test('36 words partition into 10/10/10/6, every eligible mode receives real tasks, deterministic, no prompt answer exposed, no mutated source',()=>{
 const original=JSON.stringify(pack);let s=createVocabSession(pack,{seed:'fixed'});assert.deepEqual(s,createVocabSession(pack,{seed:'fixed'}));assert.equal(s.roundCount,4);assert.equal(s.roundWordIds.length,10);
 const seen=new Set(),sizes=[];while(s){sizes.push(s.roundWordIds.length);const summary=vocabSessionSummary(s);assert.equal(summary.uniqueWords,s.roundWordIds.length);assert.equal(summary.packWords,36);
  while(currentVocabQuestion(s)){const q=currentVocabQuestion(s);assert(!('expected'in q)&&!('correctOption'in q)&&!('feedback'in q));assert(PRACTICE_MODES.includes(q.mode));seen.add(q.wordId+':'+q.mode);if(q.options){assert(q.options.length>=2);assert.equal(new Set(q.options.map(o=>o.label.toLowerCase())).size,q.options.length);}s=correct(s);}
  const completed=vocabSessionSummary(s);assert.equal(completed.firstTryAccuracy,1);assert.equal(completed.correct,completed.total);assert.equal(completed.incorrect,0);s=nextVocabRound(s);
 }
 assert.deepEqual(sizes,[10,10,10,6]);assert.equal(seen.size,36*5);assert.equal(JSON.stringify(pack),original);assert.equal(describePracticePack(pack).modeCounts.context,36);
 assert.equal(MAX_VOCAB_PACK_WORDS,40);assert.equal(MAX_PRACTICE_WORDS,200);assert.throws(()=>createVocabPracticeLesson('x','B1',[...pack,...sample]));
});

test('only unambiguous meaning prompts and genuine single occurrence context; bare word is hear/spelling only unless supplied exact context',()=>{
 const rows=[{word:'car',translation:'машина',example:'The car is ready.'},{word:'automobile',translation:'Машина',example:'An automobile is here.'},{word:'bank',translation:'банк',example:'The bank is closed.'},{word:'bank',translation:'берег',example:'Sit on the bank.'},{word:'art',translation:'искусство',example:'The party celebrates art.'},{word:'train',translation:'поезд',example:'The train follows another train.'},{word:'take',translation:'брать',example:'She takes the bag.'},{word:'luggage'},{word:'museum',example:'Visit the museum.'}];
 const s=createVocabSession(rows,{seed:'x'}),byWord=word=>s.words.filter(w=>w.word===word).map(w=>w.id),modes=word=>s.queue.filter(q=>byWord(word).includes(q.wordId)).map(q=>q.mode);
 assert(!modes('car').includes('recall'));assert(!modes('automobile').includes('recall'));assert(!modes('bank').includes('recognize'));assert(!modes('train').includes('context'));assert(!modes('take').includes('context'));
 assert.deepEqual(new Set(modes('luggage')),new Set(['listen','write']));assert.deepEqual(new Set(modes('museum')),new Set(['listen','write','context']));const art=s.queue.find(q=>q.wordId===byWord('art')[0]&&q.mode==='context');assert.deepEqual(art.context,{before:'The party celebrates ',after:'.'});assert.deepEqual(art.expected,['art']);
 const single=createVocabSession([{word:'ticket'}]);assert.deepEqual(single.queue.map(q=>q.mode),['write']);assert.equal(describePracticePack([{word:'ticket'}]).hasGradedHomework,false);assert.equal(createVocabSession([{word:'ticket'}],{modes:['recognize','recall','context']}).queue.length,0);
});

test('delayed retry only after >=2 different words; hint cannot earn first-attempt points, wrong retry finite; explicit later correction does not inflate accuracy',()=>{
 let s=createVocabSession(sample,{seed:'delay',modes:['recall','recognize','context']});const q=currentVocabQuestion(s),originalState=JSON.stringify(s),wrong=answerVocabQuestion(s,{questionId:q.id,answer:q.options?.find(o=>o.id!==s.queue[0].correctOption)?.id??'not correct'});
 assert.equal(wrong.result.correct,false);assert.equal(wrong.result.willRetry,true);assert.equal(JSON.stringify(s),originalState);s=wrong.session;
 const retryIndex=s.queue.findIndex(x=>x.id===q.id+':retry');assert(retryIndex>=2);assert(new Set(s.queue.slice(0,retryIndex).map(x=>x.wordId).filter(id=>id!==q.wordId)).size>=2);
 assert.throws(()=>answerVocabQuestion(s,{questionId:q.id,answer:'stale'}));
 while(currentVocabQuestion(s)?.id!==q.id+':retry')s=correct(s);const repeated=answerVocabQuestion(s,{questionId:currentVocabQuestion(s).id,revealed:true});assert.equal(repeated.result.correct,false);assert.equal(repeated.result.willRetry,false);s=finish(repeated.session);
 let result=vocabSessionSummary(s);assert.equal(result.incorrect,1);assert.equal(result.retryCount,1);assert.equal(result.reviewIncorrect,1);assert.equal(result.mistakeWords[0].needsReview,true);const packAccuracy=result.packFirstTryAccuracy;assert(packAccuracy<1);
 let review=reviewVocabMistakes(s);assert(review);assert.equal(vocabSessionSummary(review).isReview,true);review=finish(review);result=vocabSessionSummary(review);assert.equal(result.correct,0);assert.equal(result.reviewCorrect,1);assert.equal(result.packFirstTryAccuracy,packAccuracy);assert.equal(result.corrected,1);assert.equal(reviewVocabMistakes(review),null);assert(nextVocabRound(review));
 const one=createVocabSession([{word:'train',translation:'поезд'}],{modes:['recall']});const miss=answerVocabQuestion(one,{questionId:currentVocabQuestion(one).id,revealed:true});assert.equal(miss.result.willRetry,false);assert.equal(vocabSessionSummary(miss.session).completed,true);assert(reviewVocabMistakes(miss.session));
});

test('exact typed spelling, Unicode apostrophe/case only, skips ungraded; invalid answer types fail closed',()=>{
 let s=createVocabSession([{word:"don't",translation:'не надо'}],{modes:['recall']});const q=currentVocabQuestion(s);assert.throws(()=>answerVocabQuestion(s,{questionId:q.id,answer:false}));assert.throws(()=>answerVocabQuestion(s,{questionId:q.id,answer:''}));assert.equal(answerVocabQuestion(s,{questionId:q.id,answer:'Don’t'}).result.correct,true);assert.equal(answerVocabQuestion(s,{questionId:q.id,answer:'dont'}).result.correct,false);assert.equal(answerVocabQuestion(s,{questionId:q.id,answer:'don’t!'}).result.correct,false);
 s=createVocabSession([{word:'train'}]);const skipped=answerVocabQuestion(s,{questionId:currentVocabQuestion(s).id,skipped:true});assert.equal(skipped.result.correct,null);assert.equal(skipped.result.willRetry,false);const stats=vocabSessionSummary(skipped.session);assert.equal(stats.firstTryAccuracy,null);assert.equal(stats.skipped,1);assert.equal(stats.incorrect,0);assert.equal(stats.mistakeWords.length,0);
});

test('native pack uses existing safe flashcards marker, no fabricated back, old trainer remains legacy; homework only where valid',()=>{
 const mixed=[...sample.slice(0,3),{word:'bare'},{word:'car',translation:'машина'},{word:'automobile',translation:'машина'}];const lesson=createVocabPracticeLesson('Travel','B1',mixed),validated=prepareLesson(lesson);assert(hasGradedVocabHomework(validated));const pack=readVocabPracticeLesson(validated);assert.equal(pack.words.length,6);assert.equal(pack.words.find(w=>w.word==='bare').translation,'');const deck=validated.pages.flatMap(p=>p.blocks).find(b=>b.practiceMode==='adaptive-v1');assert.equal(deck.cards.find(c=>c.front==='bare').back,'');assert.equal(validated.pages.flatMap(p=>p.blocks).filter(b=>b.type==='multiple_choice').some(b=>/car|automobile/.test(b.question)),false);
 const bare=prepareLesson(createVocabPracticeLesson('Bare','A1',[{word:'one'},{word:'two'}]));assert(!hasGradedVocabHomework(bare));assert.equal(readVocabPracticeLesson(bare).words.length,2);assert(!hasGradedVocabHomework(prepareLesson(createVocabPracticeLesson('Ambiguous','A1',[{word:'car',translation:'машина'},{word:'automobile',translation:'машина'}]))));assert.equal(readVocabPracticeLesson(prepareLesson(generateVocabLesson('Old','B1',sample))),null);
 const local=createLocalVocabPracticeLesson(Array.from({length:200},(_,i)=>({word:'word-'+i,translation:'Meaning '+i})));assert.equal(readVocabPracticeLesson(local).words.length,200);
});

// Actual Worker + SQLite D1-style statements. No provider, production data,
// dictionary mutation by the trainer, or changes to established grade routes.
const db=new DatabaseSync(':memory:');const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return {bind(...args){params=args;return this;},run(){return stmt.run(...params);},first(){return stmt.get(...params);},all(){return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const env={DB,JWT_SECRET:'synthetic-vocab-practice-secret',AI:{run(){throw Error('No AI call is permitted');}}};
const teacher={role:'teacher',id:'usr_vocab_teacher',name:'Synthetic teacher'},student={role:'student',id:'usr_vocab_student',name:'Synthetic learner'};
async function call(path,actor,payload){const token=actor?await signJWT(actor,env.JWT_SECRET):null;const response=await worker.fetch(new Request('https://synthetic.invalid'+path,{method:payload===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),env);return{status:response.status,data:await response.json()};}

test('actual teacher save/guest read preserves pack marker and blank fields, local adaptive practice writes no dictionary or homework rows; legacy homework still grades native content',async()=>{
 const add=await call('/api/dictionary/add',student,{word:'existing',translation:'существующий',example:'Existing entry.'});assert.equal(add.status,200);const before=(await call('/api/dictionary',student)).data;assert.equal(before.length,1);
 const lesson=createVocabPracticeLesson('Teacher shared pack','B1',[...sample.slice(0,3),{word:'platform'}]);const saved=await call('/api/lessons',teacher,{...prepareLesson(lesson),id:lesson.id});assert.equal(saved.status,200);assert.equal(saved.data.id,lesson.id);
 const guest=await call('/api/lessons/'+lesson.id,null);assert.equal(guest.status,200);const pack=readVocabPracticeLesson(guest.data);assert.equal(pack.words.length,4);assert.equal(pack.words.at(-1).translation,'');let session=finish(createVocabSession(pack.words,{seed:'share'}));assert(vocabSessionSummary(session).completed);assert.deepEqual((await call('/api/dictionary',student)).data,before);assert.equal(db.prepare('SELECT count(*) n FROM homework_submissions').get().n,0);
 const quiz=guest.data.pages.flatMap(p=>p.blocks).find(b=>b.type==='multiple_choice');assert(quiz);const homework=await call('/api/homework/submit',student,{lessonId:lesson.id,studentName:'Synthetic learner',answers:{[quiz.id]:{selected:quiz.correct}}});assert.equal(homework.status,200);assert.equal(homework.data.score,1);assert(homework.data.total_questions>1);assert.equal(db.prepare('SELECT count(*) n FROM homework_submissions').get().n,1);
 const legacy=generateVocabLesson('Legacy','A2',sample.slice(0,3));assert.equal((await call('/api/lessons',teacher,{...prepareLesson(legacy),id:legacy.id})).status,200);assert.equal(readVocabPracticeLesson((await call('/api/lessons/'+legacy.id,null)).data),null);
 const bare=createVocabPracticeLesson('Bare shared','A1',[{word:'alone'}]);assert.equal((await call('/api/lessons',teacher,{...prepareLesson(bare),id:bare.id})).status,200);const bareSaved=(await call('/api/lessons/'+bare.id,null)).data;assert(!hasGradedVocabHomework(bareSaved));assert.equal(readVocabPracticeLesson(bareSaved).words[0].translation,'');
});
