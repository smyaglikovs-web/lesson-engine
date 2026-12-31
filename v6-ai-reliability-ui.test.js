import test from 'node:test';
import assert from 'node:assert/strict';
import {topicRouteChoices,pdfFieldLimits,aiErrorMessage,preparePdfDraft} from './src/frontend/components/builder/aiRouteChoices.js';
import {prepareScaffoldProposal} from './src/frontend/components/builder/scaffoldLesson.js';

const status={mode:'free',local:{text:false},providers:[{provider:'groq',text:true,scaffold:true,fullLesson:false,maxCompletionTokens:850},{provider:'cloudflare',text:true,scaffoldFallback:true,fullLesson:true}]};
test('compact/ordinary controls distinguish primary capability, exact cap and separate explicit fallback; source/private never send fallback',()=>{
  const compact=(source='',hosted=false,fallback=false)=>topicRouteChoices(status,source,'scaffold',hosted,fallback);
  assert.equal(compact().ready,false);assert.equal(compact().cap,850);assert.equal(compact('',true).ready,true);assert.equal(compact('',true).cfConsent,false);assert.equal(compact('',true,true).cfConsent,true);
  assert.equal(compact('source',true,true).cfAllowed,false);assert.equal(compact('source',true,true).cfConsent,false);
  const full=(source='',hosted=false,fallback=false)=>topicRouteChoices(status,source,'single',hosted,fallback);
  assert.equal(full('',true).ready,false);assert.equal(full('',true,true).ready,true);assert.equal(full('source',true,true).ready,false);
  const privateStatus={...status,mode:'private',local:{text:true}};assert.equal(topicRouteChoices(privateStatus,'','single',false,true).ready,true);assert.equal(topicRouteChoices(privateStatus,'','scaffold',true,true).ready,false);
  assert.equal(topicRouteChoices({...status,providers:[status.providers[1]]},'','scaffold',true,true).ready,true);
});
test('PDF UTF8 limits distinguish AI fragment from manual source without clipping',()=>{
  assert.deepEqual(pdfFieldLimits({text:'я'.repeat(1250),topic:'тема'}),{textBytes:2500,imageBytes:0,topicOver:false,hasMaterial:true,aiOver:false,manualOver:false});
  const text='я'.repeat(1251);const limits=pdfFieldLimits({text});assert.equal(limits.aiOver,true);assert.equal(limits.manualOver,false);assert.equal(text.length,1251);
  assert.equal(pdfFieldLimits({text:'a'.repeat(100001)}).manualOver,true);assert.equal(pdfFieldLimits({images:['a'.repeat(1400001)]}).manualOver,true);assert.equal(pdfFieldLimits({images:Array(7).fill('image')}).manualOver,true);
});
test('PDF frontend validates exact source and ungraded open suggestion, rejects invented keys/Cross-provider output',()=>{
  const text='  Original [___] source.\r\n\nNext line.  ',images=[];
  const data={success:true,mode:'pdf_starter',provider:'groq',requiresTeacherReview:true,jsonText:JSON.stringify({title:'PDF',pages:[{blocks:[{type:'text',text}]},{blocks:[{type:'open_input',prompt:'Discuss the source.'}]}]})};
  assert.equal(JSON.parse(preparePdfDraft(data,{mode:'pdf_starter',text,images}).jsonText).pages[0].blocks[0].text,text);
  assert.throws(()=>preparePdfDraft(data,{mode:'pdf_starter',text:'changed',images}));assert.throws(()=>preparePdfDraft({...data,provider:'cloudflare'},{mode:'pdf_starter',text,images}));
  const invalid=JSON.parse(data.jsonText);invalid.pages[1].blocks.push({type:'multiple_choice',question:'Pick one',options:['a','b'],correct:0});assert.throws(()=>preparePdfDraft({...data,jsonText:JSON.stringify(invalid)},{mode:'pdf_starter',text,images}));
  const image='data:image/png;base64,abc';const manual={success:true,mode:'pdf_source_only',requiresTeacherReview:true,noProviderCall:true,jsonText:JSON.stringify({pages:[{blocks:[{type:'text',text},{type:'image',url:image}]}]})};
  assert.ok(preparePdfDraft(manual,{mode:'pdf_source_only',text,images:[image]}));assert.throws(()=>preparePdfDraft({...manual,noProviderCall:false},{mode:'pdf_source_only',text,images:[image]}));assert.throws(()=>preparePdfDraft(manual,{mode:'pdf_source_only',text,images:['data:image/png;base64,different']}));
});
test('safe user-facing retry delay and unconsented provider result rejected',()=>{
  assert.equal(aiErrorMessage({message:'Groq: HTTP 400.'}),'Groq: HTTP 400.');assert.equal(aiErrorMessage({message:'Лимит.',data:{retryAfterSeconds:77}}),'Лимит. Повторите не раньше чем через 77 сек.');
  const text='Short reading.',lesson={pages:[{id:'p1',blocks:[{type:'text',text}]},{id:'p2',blocks:[{type:'multiple_choice',question:'Read?',options:['Yes','No'],correct:0}]},{id:'p3',blocks:[{type:'heading',text:'Next'}]}]};
  const result={success:true,mode:'scaffold',outline:true,requiresTeacherReview:true,provider:'cloudflare',isFallback:true,jsonText:JSON.stringify(lesson),audioDraft:{pageId:'p1',block:{type:'audio',transcript:text,url:''}}};
  assert.throws(()=>prepareScaffoldProposal(result));assert.equal(prepareScaffoldProposal(result,{allowCloudflareFallback:true}).provider,'cloudflare');
});
