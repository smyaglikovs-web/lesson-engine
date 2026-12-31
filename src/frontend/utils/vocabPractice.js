// Adaptive vocabulary practice is deliberately independent of the legacy
// dictionary, native lesson grades, network, and AI. All data is plain JSON.
import { generateVocabLesson } from './vocabParser.js';

export const PRACTICE_MODES=Object.freeze(['recognize','listen','recall','write','context']);
export const MAX_VOCAB_PACK_WORDS=40;
export const MAX_PRACTICE_WORDS=200;
export const VOCAB_PRACTICE_MARKER='adaptive-v1';
const DEFAULT_ROUND_SIZE=10;
const PACK_LIMITS={word:160,translation:600,example:1000};
// The existing dictionary API permits larger historical fields; do not make a
// valid stored entry disappear merely because new teacher packs are bounded.
const DICTIONARY_LIMITS={word:500,translation:5000,example:5000};
const clean=value=>typeof value==='string'?value.replace(/\s+/gu,' ').trim():'';
// Exact language-form matching, not fuzzy semantics. Case, Unicode form,
// typography of apostrophes/hyphens and whitespace are immaterial; spelling,
// word endings and meaningful punctuation are not.
const key=value=>clean(value).normalize('NFC').replace(/[‘’ʼ]/gu,"'").replace(/[‐‑]/gu,'-').toLocaleLowerCase('en-US');
const rowKey=row=>JSON.stringify([key(row.word),key(row.translation)]);
const validRow=(row,limits=DICTIONARY_LIMITS)=>!!row.word&&/[\p{L}\p{N}]/u.test(row.word)&&Object.entries(limits).every(([name,max])=>row[name].length<=max);
const rowOf=item=>({word:clean(item?.word),translation:clean(item?.translation),example:clean(item?.example)});

export function normalizePracticeWords(input=[]){
 if(!Array.isArray(input))return [];
 const seen=new Set(),words=[];
 for(const source of input){
  const row=rowOf(source),pair=rowKey(row);if(!validRow(row)||seen.has(pair))continue;
  seen.add(pair);words.push({id:`w-${words.length+1}`,...row});
 }
 return words;
}

// A single row can be a phrase or a word, or two/three delimited fields.
// CSV quoting (doubled quote) protects separators inside a field. We report
// malformed/duplicate rows with original line numbers, never infer a meaning.
function splitFields(line,delimiter){
 const result=[];let value='',quoted=false,closed=false;
 for(let i=0;i<line.length;i++){
  const ch=line[i];
  if(quoted){if(ch==='"'){if(line[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=ch;continue;}
  if(ch===delimiter){result.push(value.trim());value='';closed=false;continue;}
  if(ch==='"'&&!value.trim()&&!closed){quoted=true;value='';continue;}
  if(closed&&!/\s/u.test(ch))return null;
  value+=ch;
 }
 if(quoted)return null;
 result.push(value.trim());return result;
}
function importFields(raw){
 // Precedence protects commas inside examples if the row is explicitly TSV,
 // semicolon or pipe separated. Quoted separators do not count.
 for(const delimiter of ['\t',';','|']){
  const result=splitFields(raw,delimiter);if(result?.length>1)return result;
 }
 // Conventional human-pasted word — translation — example, not hyphens inside words.
 if(!raw.includes('"')&&/\s[—–-]\s/u.test(raw))return raw.split(/\s[—–-]\s/u);
 return splitFields(raw,',');
}
export function inspectVocabPracticeText(rawText){
 const lines=typeof rawText==='string'?rawText.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/u):[];
 const rows=[],issues=[],seen=new Set();let invalidCount=0,duplicateCount=0,headerCount=0,first=true;
 for(const [index,line]of lines.entries()){
  if(!line.trim())continue;const fields=importFields(line),lineNumber=index+1;
  if(first){first=false;if(fields?.length>=2&&/^(word|term|слово|термин)$/iu.test(fields[0])&&/^(translation|meaning|definition|перевод|значение)$/iu.test(fields[1])){headerCount++;continue;}}
  const row=fields&&rowOf({word:fields[0],translation:fields[1]??'',example:fields[2]??''});
  if(!row||fields.length>3||!validRow(row,PACK_LIMITS)){
   invalidCount++;issues.push({line:lineNumber,reason:!fields?'invalid_quote':fields.length>3?'too_many_fields':!row?.word||!/[\p{L}\p{N}]/u.test(row.word)?'missing_word':'field_too_long'});continue;
  }
  const dedup=rowKey(row);if(seen.has(dedup)){duplicateCount++;issues.push({line:lineNumber,reason:'duplicate'});continue;}
  seen.add(dedup);rows.push({line:lineNumber,...row});
 }
 const words=rows.map(({line,...row})=>row);
 return {words,rows,invalidCount,duplicateCount,headerCount,bareCount:words.filter(w=>!w.translation).length,issues};
}

function contextFor(word){
 if(!word.example||!word.word||!/\p{L}/u.test(word.word))return null;
 const escaped=word.word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const matches=[...word.example.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(${escaped})(?![\\p{L}\\p{N}])`,'giu'))];
 // Multiple occurrences would expose the hidden form elsewhere in the example.
 if(matches.length!==1)return null;
 const match=matches[0],before=word.example.slice(0,match.index),after=word.example.slice(match.index+match[0].length);
 if(!/\p{L}/u.test(before+after))return null;
 return {before,after,expected:match[0]};
}
function lexicon(words){
 const byWord=new Map(),byMeaning=new Map(),uniqueWords=new Map(),uniqueMeanings=new Map();
 const put=(map,k,value)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(value);};
 for(const item of words){
  const w=key(item.word),m=key(item.translation);
  if(!uniqueWords.has(w))uniqueWords.set(w,item.word);
  if(!m)continue;
  if(!uniqueMeanings.has(m))uniqueMeanings.set(m,item.translation);
  put(byWord,w,m);put(byMeaning,m,w);
 }
 return {byWord,byMeaning,uniqueWords,uniqueMeanings};
}
function hash32(input){let h=2166136261;for(const c of String(input)){h^=c.codePointAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function shuffle(items,seed){
 const copy=[...items];let state=hash32(seed)||0x9e3779b9;
 for(let i=copy.length-1;i>0;i--){state^=state<<13;state^=state>>>17;state^=state<<5;const j=(state>>>0)%(i+1);[copy[i],copy[j]]=[copy[j],copy[i]];}
 return copy;
}
function uniqueOptions(expected,distractors,seed){
 const labels=shuffle([expected,...shuffle(distractors,seed+':wrong').slice(0,3)],seed+':choices');
 return labels.map((label,i)=>({id:`o-${i+1}`,label}));
}
function questionFor(word,mode,lex,seed,id,retry=false){
 const w=key(word.word),m=key(word.translation),meanings=lex.byWord.get(w),terms=lex.byMeaning.get(m);
 const base={id,wordId:word.id,mode,retry,expected:[]};
 if(mode==='recognize'){
  if(!m||meanings?.size!==1)return null;
  const wrong=[...lex.uniqueMeanings].filter(([k])=>k!==m&&!meanings.has(k)).map(([,label])=>label);if(!wrong.length)return null;
  const options=uniqueOptions(word.translation,wrong,seed);return {...base,prompt:word.word,options,expected:[word.translation],correctOption:options.find(o=>key(o.label)===m).id};
 }
 if(mode==='listen'){
  if(lex.uniqueWords.size<2)return null;
  const wrong=[...lex.uniqueWords].filter(([k])=>k!==w).map(([,label])=>label),options=uniqueOptions(word.word,wrong,seed);
  return {...base,prompt:'Прослушайте слово и выберите написание.',audioText:word.word,options,expected:[word.word],correctOption:options.find(o=>key(o.label)===w).id};
 }
 if(mode==='recall'){
  // In a translation-to-form question, two supplied English equivalents would
  // make an exact single key ambiguous. Do not falsely mark an alternative wrong.
  if(!m||terms?.size!==1)return null;
  return {...base,prompt:word.translation,expected:[word.word]};
 }
 if(mode==='write')return {...base,prompt:'Прослушайте и напишите слово или выражение.',audioText:word.word,expected:[word.word]};
 if(mode==='context'){
  const context=contextFor(word);if(!context)return null;
  return {...base,prompt:'Восстановите слово или выражение в примере.',context:{before:context.before,after:context.after},expected:[context.expected]};
 }
 return null;
}
const modeSet=modes=>Array.isArray(modes)?PRACTICE_MODES.filter(mode=>modes.includes(mode)):[...PRACTICE_MODES];
const allowedRoundSize=size=>Number.isInteger(size)&&size>=8&&size<=12?size:DEFAULT_ROUND_SIZE;
const defaultSeed=()=>globalThis.crypto?.randomUUID?.()||String(Date.now());
function makeRoundQueue(words,roundWords,modes,seed,runId){
 const lex=lexicon(words),perWord=shuffle(roundWords,`${seed}:round:${runId}`).map(word=>{
  const available=modes.map(mode=>questionFor(word,mode,lex,`${seed}:${runId}:${word.id}:${mode}`,`${runId}:${word.id}:${mode}`)).filter(Boolean);
  // Start with recognition/listening where available, then vary the retrieval
  // mode by word so a round is not five identical blocks of repetition.
  const first=available.find(q=>q.mode==='recognize')||available.find(q=>q.mode==='listen')||available[0];
  return first?[first,...shuffle(available.filter(q=>q!==first),`${seed}:${word.id}:mix`)]:[];
 });
 const result=[];for(let slot=0;slot<PRACTICE_MODES.length;slot++)for(const tasks of perWord)if(tasks[slot])result.push(tasks[slot]);
 return result;
}
function makeRound(session,roundIndex,runId){
 const roundWords=session.words.slice(roundIndex*session.roundSize,(roundIndex+1)*session.roundSize),queue=makeRoundQueue(session.words,roundWords,session.modes,session.seed,runId);
 return {...session,roundIndex,runId,roundWordIds:roundWords.map(w=>w.id),queue,index:0,initialCount:queue.length,review:false};
}
export function createVocabSession(input,{seed=defaultSeed(),modes,roundSize=DEFAULT_ROUND_SIZE,roundIndex=0}={}){
 const words=normalizePracticeWords(input);if(words.length>MAX_PRACTICE_WORDS)throw Error(`До ${MAX_PRACTICE_WORDS} слов в локальной тренировке.`);
 roundSize=allowedRoundSize(roundSize);const roundCount=Math.ceil(words.length/roundSize);
 if(!Number.isInteger(roundIndex)||roundIndex<0||roundIndex>=Math.max(1,roundCount))throw Error('Некорректный номер раунда.');
 return makeRound({version:1,words,seed:String(seed),modes:modeSet(modes),roundSize,roundCount,attempts:[]},roundIndex,1);
}
export function currentVocabQuestion(session){
 const q=session?.queue?.[0];if(!q)return null;
 // Only the prompt and affordances reach the presentation layer; neither the
 // correct option nor the answer/translation/example is revealed until check.
 const {expected,correctOption,...publicQuestion}=q;return {...publicQuestion, ...(q.options?{options:q.options.map(o=>({...o}))}:{}),...(q.context?{context:{...q.context}}:{})};
}
const slotKey=attempt=>`${attempt.wordId}:${attempt.mode}`;
function lastResults(attempts){const map=new Map();for(const a of attempts)if(a.correct!==null)map.set(slotKey(a),a);return map;}
export function answerVocabQuestion(session,{questionId,answer='',revealed=false,skipped=false}={}){
 const q=session?.queue?.[0];if(!q||q.id!==questionId)throw Error('Этот вопрос уже завершён или не активен.');
 if(typeof answer!=='string'||typeof revealed!=='boolean'||typeof skipped!=='boolean'||(revealed&&skipped))throw Error('Некорректный ответ.');
 if(!revealed&&!skipped){if(!answer.trim()||answer.length>1000)throw Error('Введите или выберите ответ.');if(q.options&&!q.options.some(o=>o.id===answer))throw Error('Выберите один из вариантов.');}
 const correct=skipped?null:revealed?false:q.options?answer===q.correctOption:q.expected.some(a=>key(a)===key(answer));
 const word=session.words.find(w=>w.id===q.wordId);if(!word)throw Error('Слово не найдено.');
 let queue=session.queue.slice(1),willRetry=false;
 if(correct===false&&!q.retry){
  const other=new Set();let after=-1;
  for(let i=0;i<queue.length;i++)if(queue[i].wordId!==q.wordId){other.add(queue[i].wordId);if(other.size>=2){after=i+1;break;}}
  // At least two different words intervene when possible. Otherwise the miss
  // remains in the explicit review list, not an endless immediate retry.
  if(after>=0){const retry=questionFor(word,q.mode,lexicon(session.words),`${session.seed}:${q.id}:retry`,q.id+':retry',true);if(retry){queue=[...queue.slice(0,after),retry,...queue.slice(after)];willRetry=true;}}
 }
 const attempt={questionId:q.id,wordId:q.wordId,mode:q.mode,correct,retry:q.retry,revealed,skipped,runId:session.runId};
 return {session:{...session,queue,index:session.index+1,attempts:[...session.attempts,attempt]},result:{correct,expected:[...q.expected],word:word.word,translation:word.translation,example:word.example,mode:q.mode,retry:q.retry,willRetry,skipped,revealed}};
}
export function vocabSessionSummary(session){
 const attempts=session.attempts||[],run=attempts.filter(a=>a.runId===session.runId),primary=run.filter(a=>!a.retry),retries=run.filter(a=>a.retry);
 const last=lastResults(attempts),misses=new Map();for(const a of attempts)if(a.correct===false)misses.set(a.wordId,(misses.get(a.wordId)||0)+1);
 const unresolved=new Set([...last.values()].filter(a=>a.correct===false).map(a=>a.wordId));
 const mistakeWords=session.words.filter(w=>misses.has(w.id)).map(w=>({...w,misses:misses.get(w.id),needsReview:unresolved.has(w.id)}));
 const packPrimary=attempts.filter(a=>!a.retry),packCorrect=packPrimary.filter(a=>a.correct===true).length,packIncorrect=packPrimary.filter(a=>a.correct===false).length,packSkipped=packPrimary.filter(a=>a.correct===null).length;
 const correct=primary.filter(a=>a.correct===true).length,incorrect=primary.filter(a=>a.correct===false).length,skipped=primary.filter(a=>a.correct===null).length;
 const modeCounts=Object.fromEntries(PRACTICE_MODES.map(mode=>[mode,run.filter(a=>a.mode===mode&&!a.retry).length+session.queue.filter(q=>q.mode===mode&&!q.retry).length]));
 return {packCorrect,packIncorrect,packSkipped,packFirstTryAccuracy:packCorrect+packIncorrect?packCorrect/(packCorrect+packIncorrect):null,completed:session.queue.length===0,answered:session.index,total:session.index+session.queue.length,correct,incorrect,skipped,retryCount:retries.length,reviewCorrect:retries.filter(a=>a.correct===true).length,reviewIncorrect:retries.filter(a=>a.correct===false).length,reviewSkipped:retries.filter(a=>a.correct===null).length,firstTryAccuracy:correct+incorrect?correct/(correct+incorrect):null,uniqueWords:session.roundWordIds.length,mistakeWords,corrected:mistakeWords.filter(w=>!w.needsReview).length,roundNumber:session.roundCount?session.roundIndex+1:0,roundCount:session.roundCount,hasNextRound:session.queue.length===0&&session.roundIndex+1<session.roundCount,modeCounts,packWords:session.words.length,isReview:session.review};
}
export function nextVocabRound(session){
 if(session.queue.length||session.roundIndex+1>=session.roundCount)return null;
 return makeRound(session,session.roundIndex+1,session.runId+1);
}
export function reviewVocabMistakes(session){
 if(session.queue.length)return null;
 const due=[...lastResults(session.attempts).values()].filter(a=>a.correct===false),wordIds=[...new Set(due.map(a=>a.wordId))].slice(0,session.roundSize),lex=lexicon(session.words),runId=session.runId+1;
 const queue=due.filter(a=>wordIds.includes(a.wordId)).map(a=>questionFor(session.words.find(w=>w.id===a.wordId),a.mode,lex,`${session.seed}:${runId}:${a.wordId}:${a.mode}`,`${runId}:${a.wordId}:${a.mode}:review`,true)).filter(Boolean);
 return queue.length?{...session,runId,roundWordIds:wordIds,queue,index:0,initialCount:queue.length,review:true}:null;
}

// Native homework compatibility: only unambiguous translated records are
// passed through the old exercise generator. All original rows remain in the
// flashcard deck (including word-only drafts) for adaptive practice.
function safeNativeWords(words){
 const lex=lexicon(words);return words.filter(w=>w.translation&&lex.byWord.get(key(w.word))?.size===1&&lex.byMeaning.get(key(w.translation))?.size===1).map(w=>({...w,example:contextFor(w)?w.example:''}));
}
const canNativeGrade=words=>{const safe=safeNativeWords(words);return safe.length>1||safe.some(w=>!/[\[\]|\r\n]/u.test(w.word)&&!/_{3,}/u.test(w.word)&&!/^[?_.\s-]+$/u.test(w.word));};
function markedDeck(words){return {id:'b-fc',type:'flashcards',practiceMode:VOCAB_PRACTICE_MARKER,title:`Target Vocabulary (${words.length})`,cards:words.map(({word,translation,example})=>({front:word,back:translation,example}))};}
export function createVocabPracticeLesson(title='Vocabulary Trainer',level='B2',input=[]){
 const words=normalizePracticeWords(input);
 if(!Array.isArray(input)||input.length!==words.length||!words.length||words.length>MAX_VOCAB_PACK_WORDS||words.some(w=>!validRow(w,PACK_LIMITS)))throw Error(`Проверьте уникальные строки: от 1 до ${MAX_VOCAB_PACK_WORDS} слов в наборе.`);
 const safe=safeNativeWords(words),native=safe.length?generateVocabLesson(title,level,safe):null;
 const lesson=native||{id:'vocab-'+defaultSeed(),title:clean(title)||'Vocabulary Trainer',level,topic:'Vocabulary Trainer',pages:[{id:'p1',title:'Карточки',blocks:[{id:'b-h1',type:'heading',level:1,text:clean(title)||'Vocabulary Trainer'},{id:'b-intro',type:'text',text:'Прослушайте слова. Переводы добавляет преподаватель.'},markedDeck(words)]}]};
 const pages=lesson.pages.map((p,i)=>i===0?{...p,blocks:p.blocks.map(b=>b.type==='flashcards'?markedDeck(words):b)}:p);
 return {...lesson,pages,description:`Словарь: ${words.length} слов и выражений. Адаптивная личная тренировка по ссылке.`};
}
export function createLocalVocabPracticeLesson(input,title='My Saved Vocabulary',level='B2'){
 const words=normalizePracticeWords(input);if(!words.length||words.length>MAX_PRACTICE_WORDS)return null;
 return {id:'local-vocab-'+defaultSeed(),title,level,pages:[{id:'p1',title:'Карточки',blocks:[markedDeck(words)]}]};
}
export function readVocabPracticeLesson(lesson){
 const decks=(Array.isArray(lesson?.pages)?lesson.pages:[]).flatMap(p=>Array.isArray(p?.blocks)?p.blocks:[]).filter(b=>b?.type==='flashcards'&&b.practiceMode===VOCAB_PRACTICE_MARKER);
 if(decks.length!==1||!Array.isArray(decks[0].cards))return null;
 const raw=decks[0].cards.map(c=>({word:c?.front,translation:c?.back,example:c?.example})),words=normalizePracticeWords(raw);
 if(!words.length||words.length!==raw.length||words.length>MAX_PRACTICE_WORDS)return null;
 return {title:clean(lesson.title)||'Vocabulary Trainer',level:clean(lesson.level)||'B2',words};
}
export function hasGradedVocabHomework(lesson){
 return (Array.isArray(lesson?.pages)?lesson.pages:[]).flatMap(p=>Array.isArray(p?.blocks)?p.blocks:[]).some(b=>b?.type==='multiple_choice'&&Number.isInteger(b.correct)&&b.options?.length>1||b?.type==='matching'&&b.pairs?.length>1||b?.type==='gap_fill'&&/\[[^\]\s?_.-][^\]]*\]/u.test(b.text||''));
}
export function describePracticePack(input){
 const words=normalizePracticeWords(input),lex=lexicon(words),modeCounts=Object.fromEntries(PRACTICE_MODES.map(mode=>[mode,words.filter(w=>questionFor(w,mode,lex,'preview','preview')).length]));
 const translatedCount=words.filter(w=>w.translation).length;
 return {wordCount:words.length,translatedCount,bareCount:words.length-translatedCount,contextCount:modeCounts.context,roundCount:Math.ceil(words.length/DEFAULT_ROUND_SIZE),modeCounts,hasGradedHomework:canNativeGrade(words)};
}
