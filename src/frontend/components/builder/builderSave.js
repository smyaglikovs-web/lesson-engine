import {normalizeBlockType,prepareBlock} from '../../../lessonInput.js';
export const LESSON_SAVE_BYTES=1_800_000;
export const createStableLessonId=()=> 'lesson-'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
export function chooseStableLessonId(initialId,storedId){
  // Only a separate local draft identity is trusted for a new/copy/imported lesson.
  return initialId || (/^lesson-[a-zA-Z0-9-]{8,40}$/.test(storedId||'')?storedId:createStableLessonId());
}
export function legacyPages(lesson){
  if(Array.isArray(lesson?.pages)&&lesson.pages.length){
    if(lesson.pages[0]?.type&&!Array.isArray(lesson.pages[0]?.blocks))return [{id:'p1',blocks:lesson.pages}];
    return lesson.pages.map(p=>({...p,blocks:p.blocks||p.items||[]}));
  }
  return lesson?[{id:'p1',blocks:lesson.blocks||[]}]:[];
}
export function legacyCounter(original){
  const counts=new Map();
  for(const page of legacyPages(original))for(const block of page.blocks||[]){
    const key=JSON.stringify(block);counts.set(key,(counts.get(key)||0)+1);
  }
  return {has(block){return (counts.get(JSON.stringify(block))||0)>0;},
    take(block){const key=JSON.stringify(block),count=counts.get(key)||0;if(!count)return false;counts.set(key,count-1);return true;}};
}
export function prepareBuilderSave(lesson,original){
  if(!lesson?.id)throw Error('Не удалось определить ID черновика.');
  const unchangedTitle=original&&original.title===lesson.title;
  if(!unchangedTitle&&(typeof lesson.title!=='string'||!lesson.title.trim()))throw Error('Укажите название урока.');
  if(!Array.isArray(lesson.pages)||!lesson.pages.length)throw Error('Добавьте страницу урока.');
  const previous=legacyCounter(original),previousPages=legacyPages(original),ids=new Map(),pageIds=new Set();
  let total=0;
  const pages=lesson.pages.map((page,pi)=>{
    const oldPage=previousPages.some(p=>p.id===page?.id);
    if(!Array.isArray(page?.blocks)||(!oldPage&&(!page.id||pageIds.has(page.id))))throw Error(`Проверьте страницу ${pi+1}.`);
    pageIds.add(page.id);
    return {...page,blocks:page.blocks.map((block,bi)=>{
      const prefix=`Страница ${pi+1}, блок ${bi+1}. `;
      const untouched=previous.take(block);
      const prior=ids.get(block?.id);
      // Old duplicate/missing IDs are left exactly as they were if untouched.
      // Newly created or edited blocks may not introduce an ambiguous ID.
      if((!block?.id&&!untouched)||(prior&&(!untouched||!prior.untouched)))throw Error(prefix+'Повторяется или отсутствует ID блока. Дублируйте его заново или удалите повтор.');
      ids.set(block?.id,{untouched});total++;
      if(untouched)return block;
      try{
        const prepared=prepareBlock(block);
        if(normalizeBlockType(block.type)!=='table'&&prepared.type!==normalizeBlockType(block.type))throw Error('Проверьте ключи и тип задания.');
        return {...prepared,id:block.id};
      }catch(error){throw Error(prefix+error.message);}
    })};
  });
  const originalCount=previousPages.reduce((n,p)=>n+(p.blocks?.length||0),0);
  if(!total&&(!original||originalCount))throw Error('Добавьте хотя бы один блок урока.');
  const value={...lesson,title:unchangedTitle?lesson.title:lesson.title.trim(),pages};
  const size=new TextEncoder().encode(JSON.stringify(value)).length;
  const previousSize=original?new TextEncoder().encode(JSON.stringify({...original,id:lesson.id})).length:0;
  // Do not block a previously stored large legacy lesson merely because the
  // teacher opens it or makes an equally sized edit; prevent further growth.
  if(size>LESSON_SAVE_BYTES&&(!original||size>previousSize))throw Error('Урок превышает безопасный размер 1,8 МБ. Уменьшите изображения или разделите материал на два урока. Черновик не удалён.');
  return value;
}

// A fresh copy of an already stored book exercise keeps page/block payloads
// and order. Only identity/ownership links are removed; the editor assigns a
// new lesson ID. Add deterministic fallback IDs where legacy pages lack them.
export function createBookEditorCopy(raw){
  const {id,teacher_id,author_id,book_ref,created_at,...data}=raw||{};
  const pages=legacyPages(raw).map((page,pi)=>({...page,id:page.id||'p'+(pi+1),title:page.title||'Part '+(pi+1),
    blocks:(page.blocks||[]).map((block,bi)=>({...block,id:block.id||'s'+pi+'-b'+bi}))}));
  if(!pages.length)throw Error('В учебнике нет страниц.');
  return {...data,title:(data.title||'Урок')+' · Копия',pages};
}
