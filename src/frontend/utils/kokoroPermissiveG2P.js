// Pure local English G2P: independently audited misaki-js 0.2.0, Apache-2.0.
// This adapter uses no kokoro-js, phonemizer or eSpeak. Keep alterations narrow and documented.
import {createBart,createG2P,createTagger,createTokenizer,Lexicon,normalize} from 'misaki-js';

// Common English loanword with an independently verified phoneme entry in the US Misaki lexicon.
// Only the internal speakable copy is changed; the teacher transcript stays intact.
function prepareEnglish(text){
 if(typeof text!=='string'||!text.trim()||text.length>350)throw Error('Нужен непустой английский фрагмент до 350 символов.');
 const prepared=text.normalize('NFKC').replace(/(?<![\p{L}\p{N}])cafés?(?![\p{L}\p{N}])/giu,m=>m.replace(/é/gi,l=>l==='É'?'E':'e'));
 if(/[^\x20-\x7e\r\n\t‘’“”…—–£€]/u.test(prepared))throw Error('В тексте есть символы вне английского словаря. Проверьте произношение или используйте собственную запись.');
 if(!/[A-Za-z0-9]/.test(prepared))throw Error('Введите произносимые английские слова или числа.');
 return normalize(prepared.replace(/\s+/gu,' ').trim());
}

// The original US dictionary labels read/VBP as /rɛd/; standard present tense is /riːd/.
// Only explicit contextual signals are corrected; do not infer intended tense from ambiguous prose.
function correctTags(tokens,tags){
 const lower=tokens.map(t=>t.text.toLowerCase());
 for(let i=0;i<tokens.length;i++){
  const word=lower[i];if(word!=='read'&&word!=='lead')continue;
  let first=i,last=i;while(first>0&&!/[.!?;,]/.test(lower[first-1]))first--;while(last+1<lower.length&&!/[.!?;,]/.test(lower[last+1]))last++;
  const sentence=lower.slice(first,last+1).join(' '),before=lower.slice(Math.max(first,i-3),i).join(' '),after=lower.slice(i+1,Math.min(last+1,i+5)).join(' ');
  if(word==='read'){
   const modal=/\b(?:will|shall|can|could|should|must|may|might|to|do|does|did)(?:\s+\w+ly)?$/.test(before);
   const perfect=/\b(?:has|have|had)(?:\s+(?:i|you|we|they|he|she|it))?(?:\s+\w+ly)?$/.test(before);
   const past=perfect||/\b(?:yesterday|last (?:night|week|month|year)|ago|previously)\b/.test(sentence);
   const habitual=/\b(?:every (?:day|morning|evening|week|month)|usually|often|always|daily|regularly)\b/.test(sentence);
   const present=habitual&&/^(?:(?:and|but) )?(?:i|we|you|they)(?:\s+(?:usually|often|always))? read\b/.test(sentence);
   if(perfect)tags[i]='VBN';
   else if(modal)tags[i]='VB';
   else if(past&&!habitual)tags[i]='VBD';
   else if(present&&!past)tags[i]='VBP';
  }else if(/^(?:pipe|pipes|paint|poisoning|metal|pencil|pencils)(?:\b|$)/.test(after)||/\b(?:made of|metal (?:is|was))$/.test(before)){
   tags[i]='LEAD_METAL';
  }
 }
 return tags;
}

export function createPermissiveEnglish({gold,silver,taggerModel,tokenizerRules,bartManifest,bartWeights}){
 const correctedGold={...gold,read:{...gold.read,VBP:'ɹˈid'},lead:{DEFAULT:gold.lead,LEAD_METAL:'lˈɛd'}};
 const tokenize=createTokenizer(tokenizerRules),tag=createTagger(taggerModel),bart=createBart(bartManifest,bartWeights);
 const graphemes=new Set([...bartManifest.config.grapheme_chars]);
 const positions=bartManifest.tensors['model.encoder.embed_positions.weight'].shape[0]-2;
 const fallback=word=>{
  if([...word].length>positions-2||[...word].some(c=>!graphemes.has(c)))throw Error('Не удалось надёжно произнести слово: '+word.slice(0,60)+'. Проверьте написание.');
  const result=bart(word);
  if(!result||[...result].length>=positions-1)throw Error('Не удалось надёжно произнести слово: '+word.slice(0,60)+'.');
  return result;
 };
 const g2p=createG2P({lexicon:new Lexicon({gold:correctedGold,silver,british:false}),fallback,unk:'❓'});
 return text=>{
  const normalized=prepareEnglish(text),tokens=tokenize(normalized),tags=correctTags(tokens,tag(tokens.map(t=>t.text)));
  if(!tokens.length)throw Error('В сценарии нет произносимого текста.');
  const result=g2p(tokens.map((t,i)=>({...t,tag:tags[i]})));
  if(!result.phonemes||result.phonemes.includes('❓')||result.tokens.some(t=>/[A-Za-z0-9]/.test(t.text)&&!t.phonemes))throw Error('Часть текста не удалось произнести. Проверьте сценарий.');
  return result;
 };
}

export function encodeKokoroPhones(phonemes,vocab){
 const chars=[...phonemes];
 if(!chars.length||chars.length>510)throw Error('Фрагмент превышает размер словаря модели. Разбейте его на более короткие фразы.');
 if(vocab.$!==0||chars.some(c=>c==='$'||!Object.hasOwn(vocab,c)||!Number.isInteger(vocab[c])||vocab[c]<=0))throw Error('В произношении получен неизвестный символ; запись не создана.');
 const ids=new BigInt64Array(chars.length+2);chars.forEach((c,i)=>{ids[i+1]=BigInt(vocab[c]);});return {ids,phones:chars.length};
}

export function heartStyleAt(voice,phones){
 if(!(voice instanceof Float32Array)||voice.length!==510*256||!Number.isInteger(phones)||phones<1||phones>510)throw Error('Некорректный файл голоса.');
 // Matches exact style-row selection in the original Kokoro JS implementation.
 const offset=256*Math.min(phones,509);return voice.slice(offset,offset+256);
}
