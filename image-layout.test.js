import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { imagePresentation, IMAGE_FIT_OPTIONS, IMAGE_SIZE_OPTIONS } from './src/frontend/utils/imageLayout.js';
import { prepareLesson } from './src/lessonInput.js';
import { prepareBuilderSave } from './src/frontend/components/builder/builderSave.js';
import { saveLesson, getSingleLesson } from './src/api/lessons.js';

// Synthetic URLs only; do not embed textbook/teacher/student images in tests.
const legacy={id:'legacy-photo',type:'gallery',url:'https://synthetic.invalid/portrait.jpg',caption:'Existing caption',
  images:['https://synthetic.invalid/portrait.jpg',{url:'https://synthetic.invalid/landscape.jpg',caption:'Old caption',customCropMetadata:{x:.1,y:.3}}],legacyField:{keep:true}};
test('missing or unknown legacy display preferences use full-image standard size without mutation',()=>{
  const snapshot=structuredClone(legacy);
  assert.deepEqual(imagePresentation(legacy),{fit:'contain',size:'medium'});
  assert.deepEqual(imagePresentation({...legacy,imageSize:'unknown',imageFit:'bad'}),{fit:'contain',size:'medium'});
  assert.deepEqual(legacy,snapshot);
  for(const fit of IMAGE_FIT_OPTIONS)for(const size of IMAGE_SIZE_OPTIONS)
    assert.deepEqual(imagePresentation({imageFit:fit.value,imageSize:size.value}),{fit:fit.value,size:size.value});
});

test('native image presentation survives old shapes, ordinary save and explicit preference changes with all media fields untouched',async()=>{
  const img={...legacy,type:'image'},old={id:'legacy-visual-lesson',teacher_id:'qa-only',title:'Synthetic lesson',level:'A2',topic:'Test',
    pages:[{id:'p',title:'Reading',blocks:[{id:'before',type:'text',text:'Keep before'},img,{id:'after',type:'text',text:'Keep after'}]}]};
  const prepared=prepareLesson(old);
  assert.equal(prepared.pages[0].blocks[1].imageFit,undefined);
  assert.deepEqual(prepared.pages[0].blocks[1],img);
  assert.deepEqual(prepareBuilderSave(old,old),old);
  const updated=structuredClone(old);
  updated.pages[0].blocks[1]={...img,imageFit:'cover',imageSize:'large'};
  const ready=prepareBuilderSave(updated,old);
  assert.deepEqual(ready,updated);
  const db=new DatabaseSync(':memory:'),env={DB:{prepare(q){const stmt=db.prepare(q);let params=[];return{
    bind(...args){params=args;return this;},
    run(){return stmt.run(...params);},
    first(){return stmt.get(...params);},
    all(){return {results:stmt.all(...params)};}
  };}}};
  await saveLesson(env,ready);
  const restored=await getSingleLesson(env,old.id);
  assert.deepEqual(restored.pages,ready.pages);
  assert.deepEqual(imagePresentation(restored.pages[0].blocks[1]),{fit:'cover',size:'large'});
  assert.deepEqual(restored.pages[0].blocks[1].images,legacy.images);
  assert.equal(old.pages[0].blocks[1].imageFit,undefined);
});
