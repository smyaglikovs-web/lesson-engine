import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {normalizeLessonPages} from './src/api/lessons.js';
import {readBookArchive} from './src/bookArchive.js';
import {prepareBuilderSave,createBookEditorCopy} from './src/frontend/components/builder/builderSave.js';
import {restoreEditorDraft,importEditorLesson} from './src/frontend/components/builder/lessonDraft.js';
import {seedBuilderLesson} from './src/frontend/components/builder/lessonBuilder.js';

const image='data:image/png;base64,AAAB';
const old={id:'legacy',title:'Legacy unit',level:'A2',topic:'Unit 4',folder_name:'Archive / Chapter 4',customLessonFlag:'keep',
  pages:[{id:'p-old',title:'Part 1',pageMeta:'keep',blocks:[
    {id:'old-img',type:'image',images:[image],caption:'Legacy string URLs',custom:{keep:true}},
    {id:'old-quiz',type:'quiz',question:'Discuss the picture',explanation:'Open / discussion question',legacyFlag:'keep'},
    {id:'old-blank',type:'gap_fill',text:'Write ___ here.',unknownAnswers:true},
    {id:'editable',type:'text',text:'Old reading',tone:'discussion'}
  ]},{id:'empty-page',title:'Unused stage',blocks:[]}]};

test('unchanged legacy lesson preserves alias, old string images, missing options, unknown fields, all IDs and order',()=>{
  const ready=prepareBuilderSave(old,old);
  assert.deepEqual(ready,old);
  assert.equal(seedBuilderLesson(old),old);
  const loaded=normalizeLessonPages({blocks:[{type:'quiz',question:'Old prompt',legacyFlag:true},{type:'image',images:[image]}]});
  assert.equal(loaded[0].blocks[0].id,'s0-b0');
  assert.equal(loaded[0].blocks[0].type,'multiple_choice');
  assert.equal(loaded[0].blocks[0].legacyFlag,true);
  assert.deepEqual(loaded[0].blocks[1].images,[image]);
});
test('editing one block does not validate or normalize unrelated legacy data, including JSON export/import and draft restore',()=>{
  const edited={...old,pages:[{...old.pages[0],blocks:old.pages[0].blocks.map(b=>b.id==='editable'?{...b,text:'New reading'}:b)},old.pages[1]]};
  const before=JSON.stringify(old);
  const ready=prepareBuilderSave(edited,old);
  assert.deepEqual(ready,edited);
  assert.equal(JSON.stringify(old),before);
  assert.deepEqual(restoreEditorDraft(JSON.stringify(edited),old.id,old),edited);
  assert.deepEqual(importEditorLesson(JSON.stringify(edited),old.id,old),edited);
  assert.throws(()=>importEditorLesson(JSON.stringify(edited),'a-new-import'));
  const incomplete={...edited,pages:[{...edited.pages[0],blocks:[...edited.pages[0].blocks,{id:'bad',type:'multiple_choice',question:'Incomplete',options:[]}]},edited.pages[1]]};
  assert.throws(()=>prepareBuilderSave(incomplete,old),/блок 5/i);
});
test('stored legacy book chapter copying strips source identity and keeps blocks before saving new personal lesson',async()=>{
  const chapter={...old,teacher_id:'owner',book_ref:'unit4',section:'File 4',pos:2,unit:4,book:'Legacy course'};
  const copy=createBookEditorCopy(chapter);
  assert.equal(copy.id,undefined);assert.equal(copy.teacher_id,undefined);assert.equal(copy.book_ref,undefined);
  assert.equal(copy.title,'Legacy unit · Копия');assert.deepEqual(copy.pages,chapter.pages);
  assert.equal(copy.section,'File 4');
  const ready=prepareBuilderSave({...copy,id:'lesson-copy'},copy);
  assert.deepEqual(ready.pages,old.pages);
  const archive=zipSync({'Legacy course/File 4/02.json':strToU8(JSON.stringify(old)), 'Legacy course/File 4/10.json':strToU8(JSON.stringify({...old,title:'Chapter 10'}))});
  const rows=await readBookArchive(archive,'Legacy course.zip');
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(r=>r.title),['Legacy unit','Chapter 10']);
  assert.deepEqual(rows[0].pages,old.pages);
});

test('ambiguous legacy duplicate IDs do not let an AI proposal replace the wrong block',async()=>{
  const {createAiTarget,applyBuilderProposal,updateBuilderBlock}=await import('./src/frontend/components/builder/builderAi.js');
  const first={id:'duplicate',type:'text',text:'First'};
  const second={id:'duplicate',type:'text',text:'Second'};
  const lesson={id:'old',title:'Old',pages:[{id:'p',blocks:[first,second]}]};
  assert.deepEqual(prepareBuilderSave(lesson,lesson),lesson);
  assert.throws(()=>applyBuilderProposal(lesson,createAiTarget(lesson.pages[0],1,'expand','text'),[{type:'text',text:'Wrong?'}],'replace'));
  const edited=updateBuilderBlock(lesson,'p','duplicate',second,{...second,text:'Changed second'});
  assert.equal(edited.pages[0].blocks[0].text,'First');
  assert.equal(edited.pages[0].blocks[1].text,'Changed second');
});
