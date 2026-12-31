import { prepareLesson } from '../lessonInput.js';
import { validateAiBlock } from './aiBlocks.js';

// The single-call and progressive modes share one strict final four-page assembler.
export function assembleFullLessonDraft(data,{resolvedTopic,cleanLevel,format,durationMinutes,minStoryChars=80,preserveSourceStory=false}) {
  try {
      const actual=v=>typeof v==='string'&&v.trim()&& !/^(?:question \d+\??|example sentence\.?|key concept|target word|meaning|rule explanation\.?)$/i.test(v.trim());
      const list=(v,min,max)=>Array.isArray(v)&&v.length>=min&&v.length<=max;
      const strings=(v,min,max)=>list(v,min,max)&&v.every(actual);
      const paragraphs=[data?.paragraph_1,data?.paragraph_2,data?.paragraph_3];
      const story=preserveSourceStory&&typeof data?.storyText==='string'?data.storyText:paragraphs.every(actual)?paragraphs.map(x=>x.trim()).join('\n\n'):(typeof data?.storyText==='string'?data.storyText.trim():'');
      if(story.length<minStoryChars||!strings(data.warmupQuestions,3,12)||!list(data.targetWords,6,20)||
        !list(data.comprehensionQuestions,3,12)||!list(data.matchingPairs,5,20)||
        !strings(data.inlineSelectLines,3,12)||!strings(data.gapFillLines,3,12)||
        !strings(data.speakingWheelQuestions,5,20)||!actual(data.productionPrompt))return null;
      const unique=arr=>new Set(arr.map(x=>x.trim().toLowerCase())).size===arr.length;
      if(!unique(data.warmupQuestions)||!unique(data.speakingWheelQuestions)||!data.targetWords.every(c=>actual(c?.example)))return null;
      const check=(raw,type)=>validateAiBlock(raw,type);
      const cards=check({type:'flashcards',title:'Key vocabulary',cards:data.targetWords},'flashcards');
      const quiz=data.comprehensionQuestions.map(q=>check({...q,type:'multiple_choice'},'multiple_choice'));
      if(!unique(quiz.map(q=>q.question)))return null;
      const pairs=check({type:'matching',instruction:'Match the words and meanings.',pairs:data.matchingPairs},'matching');
      const grammar=check({...data.grammarFocus,type:'grammar_card'},'grammar_card');
      const inline=check({type:'inline_select',instruction:'Choose the correct option.',text:data.inlineSelectLines.join('\n')},'inline_select');
      const gap=check({type:'gap_fill',instruction:'Complete the sentences.',text:data.gapFillLines.join('\n')},'gap_fill');
      const wheel=check({type:'spinning_wheel',title:'Speaking prompts',instruction:format==='homework'?'Choose a question and answer aloud or in writing.':'Take turns answering the selected question.',items:data.speakingWheelQuestions},'spinning_wheel');
      const pages=[
        {title:'Part 1: Warm-up, vocabulary & reading',blocks:[{type:'heading',text:resolvedTopic,level:1},
          ...(actual(data.canDo)?[{type:'text',text:'Learning goal: '+data.canDo}]:[]),
          {type:'open_input',prompt:data.warmupQuestions.join('\n')},cards,{type:'text',text:story}]},
        {title:'Part 2: Comprehension & vocabulary',blocks:[{type:'heading',text:'Check your understanding',level:2},...quiz,pairs]},
        {title:'Part 3: Grammar & practice',blocks:[{type:'heading',text:'Language focus',level:2},grammar,inline,gap]},
        {title:format==='homework'?'Part 4: Independent production':'Part 4: Speaking & wrap-up',blocks:[{type:'heading',text:'Use the language',level:2},wheel,{type:'open_input',prompt:data.productionPrompt}]}
      ];
      if(Array.isArray(data.teacherPlan)&&data.teacherPlan.length===4) {
        data.teacherPlan.forEach((stage,index)=>{
          if(actual(stage?.aim)&&actual(stage?.speech)&&Number.isFinite(Number(stage.minutes))&&Number(stage.minutes)>0&&Number(stage.minutes)<=durationMinutes) {
            pages[index].blocks.push(check({type:'teacher_notes',aim:stage.aim,speech:`${stage.minutes} min · ${stage.speech}`},'teacher_notes'));
          }
        });
      }
      const assembled=prepareLesson({title:resolvedTopic,level:cleanLevel,topic:resolvedTopic,description:actual(data.targetLanguage)?data.targetLanguage:'Interactive '+cleanLevel+' lesson',pages});
      if(new TextEncoder().encode(JSON.stringify(assembled)).length>1800000){return null;}
      return assembled;
  } catch {return null;}
}
