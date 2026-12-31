import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {prepareScaffoldProposal} from './src/frontend/components/builder/scaffoldLesson.js';
import {planKokoroTracks} from './src/frontend/utils/kokoroLocalCore.js';
import {scaffoldReadingPlan,scaffoldWordCount,exactScaffoldAudioParts} from './src/scaffoldReadingPlan.js';

const env={JWT_SECRET:'synthetic-compact-quality-key',GROQ_API_KEY:'synthetic-no-live-key',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MAX_COMPLETION_TOKENS:'850',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run:()=>{throw Error('Explicit fallback was not authorized');}}};
const p={mode:'scaffold',topic:'twenty one pilots breach',level:'C1',text:'',context:'For an adult learner who enjoys music and cultural analysis.',format:'live',durationMinutes:45,allowHosted:true,allowCloudflareFallback:false};
const h=['Reading and listening: interpreting a title','Evidence from the reading','Discuss different interpretations'];
// Entirely original generic reflection made for this automated regression.
// This discusses the given names/title without reconstructing lyrics, melody,
// track details, fabricated band history, or asserting recent news.
const paras=[
  'When considering the title Breach in relation to Twenty One Pilots, a thoughtful listener might begin by examining the associations a single word can evoke. A breach can suggest a departure from an expectation, an opening in a boundary, or the moment when something carefully protected becomes accessible. None of these possibilities, however, establishes what a particular artist intended. Such restraint helps an argument stay open to revision. A responsible interpretation distinguishes the response of the audience from a verified statement about the work itself.',
  'Imagine two listeners who are drawn to the same title for entirely different reasons. One is interested in vulnerability: a barrier that once offered protection might suddenly prevent an honest conversation. The other is fascinated by creative experimentation, interpreting the idea of crossing a boundary as an invitation to question established artistic conventions. Although their assumptions differ considerably, neither needs to treat the other\'s perspective as a mistake. Each interpretation reveals the expectations brought into the encounter.',
  'The distinction becomes particularly significant when a discussion takes place online. A confident interpretation may circulate so widely that its original uncertainty disappears. Before repeating such a claim, a careful reader should consider whether it rests on a direct source or merely on a persuasive description. Popularity is not necessarily a substitute for evidence, and a nuanced response need not diminish the enjoyment of an imaginative discussion.',
  'Ultimately, discussing music can be valuable even when listeners cannot agree on a single meaning. Instead of inventing details about an artist\'s private experiences, participants can explain which associations they find compelling and acknowledge where their knowledge ends. In doing so, they cultivate interpretive humility, a willingness to reconsider conclusions without abandoning curiosity. Such a conversation treats ambiguity as a resource for reflection rather than an obstacle to be eliminated.'
];
const reading=paras.join('\n\n');
const q=['What quality allows a listener to reconsider a conclusion without abandoning curiosity?',['Interpretive humility','Technical certainty','Personal authority'],0,'they cultivate interpretive humility, a willingness to reconsider conclusions without abandoning curiosity.'];
const valid={h,r:reading,q};
const syntheticAlert='Subject: Security Alert\n\nThe Trench server has reported a technical problem. Our operations team is investigating a breach of access controls. Please change your password, verify your account and do not open unknown links. If your device is connected to the office network, disconnect it until further notice. Staff should contact the service desk and follow the instructions provided by the technical department. We apologise for any inconvenience and will share updates in a separate message when normal operations resume.\n\nRegards,\nSupport Team';
const envelope=raw=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(raw)}}]});
let actor=0;
async function request(payload){const token=await signJWT({role:'teacher',id:'synthetic-quality-'+(++actor)},env.JWT_SECRET);const r=await worker.fetch(new Request('https://synthetic.invalid/api/ai/generate',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload)}),env);return{status:r.status,data:await r.json()};}

test('C1 compact means substantive reading, not an unrelated 85-word administrative alert; no retry or unapproved fallback',async t=>{
  const calls=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(request.body);
    assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.deepEqual(b.response_format,{type:'json_object'});
    const system=b.messages[0].content;
    assert.match(system,/250–330 expected/);assert.match(system,/290 words/);assert.match(system,/ONLY ONE factual/);
    assert.match(system,/preserve the entire topic and exact referent/);assert.match(system,/do not reinterpret a title as a generic incident/);
    assert.match(system,/do not assert unverifiable details/);assert.match(system,/Do not quote lyrics, protected passages or reconstruct music/);
    assert.match(system,/complex varied syntax/);assert.match(system,/article, narrative, analysis or interview/);
    assert.equal(JSON.parse(b.messages[1].content).topic,p.topic);
    return envelope({h:['Read the message','Security check','Next topic'],r:syntheticAlert,q:['What should staff change?',['Password','Desk'],0,'Please change your password, verify your account']});
  });
  const r=await request(p);assert.equal(r.status,422);assert.equal(r.data.code,'invalid_scaffold');assert.match(r.data.error,/Для C1 получен слишком короткий основной текст/);assert.match(r.data.error,/250–330/);assert.equal(r.data.jsonText,undefined);assert.equal(r.data.audioDraft,undefined);assert.equal(calls.mock.callCount(),1);
});

test('C1 original developed passage passes unchanged, solid word count, exact audio transcript, bounded local audio chunks and no audio generation',async t=>{
  assert.ok(scaffoldWordCount(reading)>=250&&scaffoldWordCount(reading)<=330,scaffoldWordCount(reading));
  // Exercise the new >1800-character reading case. Pedagogical quality is
  // reviewed by teacher; this regression proves structure, not CEFR mastery.
  assert.ok(reading.length>1800,reading.length);
  const calls=t.mock.method(globalThis,'fetch',async()=>envelope(valid));const r=await request(p);assert.equal(r.status,200,r.data.error);
  assert.equal(r.data.readingQuality.status,'on_target');assert.equal(r.data.readingQuality.words,scaffoldWordCount(reading));
  assert.equal(r.data.audioDraft.block.transcript,reading);assert.equal(r.data.audioDraft.block.scriptDraft.join('\n\n'),reading);assert.ok(r.data.audioDraft.block.scriptDraft.length>1);assert.ok(r.data.audioDraft.block.scriptDraft.every(part=>part.length<=1800));
  const proposal=prepareScaffoldProposal(r.data),audio=proposal.lesson.pages[0].blocks.find(b=>b.type==='audio');
  assert.equal(proposal.reading,reading);assert.equal(proposal.readingQuality.status,'on_target');assert.equal(audio.transcript,reading);assert.equal(audio.scriptDraft.join('\n\n'),reading);assert.equal(audio.url,'');
  assert.equal(audio.scriptDraft.length,1);const localPlan=planKokoroTracks(audio.scriptDraft);assert.equal(localPlan.map(part=>part.text).join('\n\n'),reading);assert.equal(calls.mock.callCount(),1);
});

test('minor underlength gets honest provisional warning, main reading cannot be padded or become an arbitrary email',async t=>{
  // Keep the main argument, example and conclusion: omit only a self-contained
  // discussion paragraph to make a coherent borderline-length source.
  const short=[paras[0],paras[1],paras[3]].join('\n\n');
  assert.ok(scaffoldWordCount(short)>=225&&scaffoldWordCount(short)<250,scaffoldWordCount(short));
  let value={...valid,r:short};const calls=t.mock.method(globalThis,'fetch',async()=>envelope(value));const r=await request(p);assert.equal(r.status,200,r.data.error);assert.equal(r.data.readingQuality.status,'short');assert.match(r.data.note,/короче цели/);assert.equal(prepareScaffoldProposal(r.data).readingQuality.status,'short');
  value={...valid,r:'Subject: Music discussion\n\n'+reading};const mail=await request(p);assert.equal(mail.status,422);assert.match(mail.data.error,/письмо\/уведомление/);
  value={...valid,r:((paras[0]+'\n\n').repeat(4)).trim()};const padding=await request(p);assert.equal(padding.status,422);assert.equal(padding.data.jsonText,undefined);
  assert.equal(calls.mock.callCount(),3);
});

test('CEFR goals increase with level, requested functional genre stays flexible, source reading exact and exempt',async t=>{
  const levels=['A1','A2','B1','B2','C1','C2'];const mins=levels.map(level=>scaffoldReadingPlan({...p,level}).minWords);assert.deepEqual(mins,[50,90,140,190,250,280]);
  assert.equal(scaffoldReadingPlan({...p,topic:'email etiquette'}).functionalGenre,false);
  assert.equal(scaffoldReadingPlan({...p,context:'Write a short email',level:'A1'}).minWords,32);
  const source='  A reader may find different meanings in a title.\r\n\r\nInterpretation deserves care.  ';
  const calls=t.mock.method(globalThis,'fetch',async(_url,request)=>{const b=JSON.parse(request.body);assert.match(b.messages[0].content,/IMMUTABLE READING/);assert.equal(JSON.parse(b.messages[1].content).sourceText,source);return envelope({h,q:['What deserves care?',['Interpretation','Statistics'],0,'Interpretation deserves care.']});});
  const r=await request({...p,text:source});assert.equal(r.status,200,r.data.error);assert.equal(r.data.readingQuality.status,'source');assert.equal(prepareScaffoldProposal(r.data).reading,source);assert.equal(r.data.audioDraft.block.transcript,source);assert.deepEqual(exactScaffoldAudioParts(source),[source]);assert.equal(calls.mock.callCount(),1);
});

test('valid C1 above target is retained in full with explicit long warning; word cap is not a safety cap',async t=>{
  const extra='A productive classroom discussion can turn this distinction into a practical language exercise. Participants might formulate a tentative interpretation, then explain which parts of it derive from the title and which depend on their imagination. A more confident partner could challenge the reasoning without dismissing the response itself. In this way, the discussion becomes an opportunity to practise precise qualification, considerate disagreement and the careful selection of evidence rather than a competition to uncover a supposedly definitive explanation.';
  const extended=[paras[0],paras[1],paras[2],extra,paras[3]].join('\n\n'),words=scaffoldWordCount(extended);
  assert.ok(words>330&&words<=420,words);assert.ok(extended.length<=3600,extended.length);
  let value={...valid,r:extended};const calls=t.mock.method(globalThis,'fetch',async(url,request)=>{
    const b=JSON.parse(request.body);assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');assert.equal(b.max_completion_tokens,850);assert.match(b.messages[0].content,/250–330 expected/);assert.match(b.messages[0].content,/target, not a reason to truncate/);return envelope(value);
  });
  const r=await request(p);assert.equal(r.status,200,r.data.error);assert.deepEqual(r.data.readingQuality,{sourcePreserved:false,words,minWords:250,maxWords:330,targetWords:290,functionalGenre:false,status:'long'});
  assert.match(r.data.note,/длиннее цели/);assert.match(r.data.note,new RegExp(String(words)));assert.match(r.data.note,/сохранён полностью/);assert.equal(r.data.audioDraft.block.transcript,extended);assert.equal(r.data.audioDraft.block.scriptDraft.join('\n\n'),extended);assert.ok(r.data.audioDraft.block.scriptDraft.every(part=>part.length<=1800));
  const proposal=prepareScaffoldProposal(r.data);assert.equal(proposal.reading,extended);assert.equal(proposal.readingQuality.status,'long');assert.equal(proposal.readingQuality.words,words);assert.throws(()=>prepareScaffoldProposal({...r.data,readingQuality:{...r.data.readingQuality,status:'on_target'}}));
  const audio=proposal.lesson.pages[0].blocks.find(b=>b.type==='audio');assert.equal(audio.transcript,extended);assert.equal(audio.scriptDraft.join('\n\n'),extended);assert.equal(audio.url,'');
  // The model might use a single paragraph. Only generated whitespace may be
  // reformatted, but no words/punctuation can be lost and audio is still exact.
  value={...valid,r:extended.replace(/\n\n/g,' ')};const flat=(await request(p)).data;assert.ok(flat.success,flat.error);assert.equal(flat.readingQuality.status,'long');const formatted=prepareScaffoldProposal(flat).reading;assert.equal(formatted.replace(/\s+/gu,' ').trim(),value.r);assert.equal(flat.audioDraft.block.transcript,formatted);assert.equal(flat.audioDraft.block.scriptDraft.join('\n\n'),formatted);assert.ok(flat.audioDraft.block.scriptDraft.every(part=>part.length<=1800));
  value={...valid,r:extended+'\n\n'+extended};const oversize=await request(p);assert.equal(oversize.status,422);assert.match(oversize.data.error,/3600 символов/);assert.equal(oversize.data.jsonText,undefined);assert.equal(calls.mock.callCount(),3);
});

test('lower-level coherent reading above preferred word range is also a reviewable longer draft, without changing CEFR claim or keys',async t=>{
  const a1='Tom and Eva work in a small office. They have a meeting on Friday. The meeting is at ten in Room 2, but Tom cannot come at ten. Eva looks at her calendar and finds a new time. They agree on eleven in Room 2.\n\nTom sends a message to Eva. He says thank you and checks the time again. Eva writes eleven in her notebook. Later, she asks Tom to bring the papers. Tom has the papers on his desk. He puts them in a bag. Now they are ready for their meeting.';
  const longer=a1+'\n\nBefore he leaves, Tom checks the room number. Eva has the same number in her notebook.';
  assert.ok(scaffoldWordCount(longer)>95,scaffoldWordCount(longer));
  const calls=t.mock.method(globalThis,'fetch',async()=>envelope({h:['Read and listen','Check understanding','More practice'],r:longer,q:['What is the new time?',['Ten','Eleven','Twelve'],1,'They agree on eleven in Room 2.']}));
  const r=await request({...p,topic:'Change a meeting',level:'A1',context:'Synthetic adult workplace roleplay'});assert.equal(r.status,200,r.data.error);assert.equal(r.data.readingQuality.status,'long');assert.equal(r.data.audioDraft.block.transcript,longer);assert.equal(prepareScaffoldProposal(r.data).readingQuality.status,'long');assert.equal(calls.mock.callCount(),1);
});

test('explicit quoted work/title survives in main reading; ambiguous named work asks for context, not another provider',async t=>{
  let response=valid;
  const calls=t.mock.method(globalThis,'fetch',async(_url,request)=>{const body=JSON.parse(request.body);assert.match(body.messages[0].content,/do not repurpose the title as a metaphor/);assert.match(body.messages[0].content,/needs_context/);return envelope(response);});
  const explicit={...p,topic:'Interpretation of the album "Breach" by "Twenty One Pilots"'};
  const a=await request(explicit);assert.equal(a.status,200,a.data.error);assert.match(prepareScaffoldProposal(a.data).reading,/Breach/);assert.match(prepareScaffoldProposal(a.data).reading,/Twenty One Pilots/);
  response={...valid,r:reading.replace(/Breach/g,'Boundary').replace(/Twenty One Pilots/g,'a music group')};const changed=await request(explicit);assert.equal(changed.status,422);assert.match(changed.data.error,/в кавычках/);assert.equal(changed.data.jsonText,undefined);
  response={needs_context:true};const b=await request({...p,allowCloudflareFallback:true});assert.equal(b.status,422);assert.equal(b.data.code,'topic_needs_context');assert.match(b.data.error,/Уточните тему/);assert.equal(b.data.jsonText,undefined);assert.equal(calls.mock.callCount(),3);
});
