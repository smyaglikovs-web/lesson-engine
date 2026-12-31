// Resolve the exact rendered entity before falling back to an unambiguous ID.
// Historic lessons may contain duplicate IDs. Never delete all matches or
// write an async result to an arbitrary sibling; no saved IDs are rewritten.
export function editorIndex(items,target) {
  if(!Array.isArray(items)||!target)return -1;
  const exact=items.flatMap((item,i)=>item===target?[i]:[]);
  if(exact.length===1)return exact[0];
  if(exact.length>1||target.id==null)return -1;
  const ids=items.flatMap((item,i)=>item?.id===target.id?[i]:[]);
  return ids.length===1?ids[0]:-1;
}
export function validIndex(items,index){return Array.isArray(items)&&Number.isInteger(index)&&index>=0&&index<items.length;}
export function reorderEditorItems(items,from,to){
  if(!validIndex(items,from)||!validIndex(items,to)||from===to)return items;
  const next=items.slice();next.splice(to,0,next.splice(from,1)[0]);return next;
}
export function removeEditorPage(lesson,target){
  const pages=lesson.pages,index=editorIndex(pages,target);
  if(index<0||pages.length<=1)return lesson;
  return {...lesson,pages:pages.filter((_,i)=>i!==index)};
}
export function removeEditorBlock(lesson,pageTarget,blockTarget){
  const index=editorIndex(lesson.pages,pageTarget);
  if(index<0)return lesson;
  const page=lesson.pages[index],blockIndex=editorIndex(page.blocks,blockTarget);
  if(blockIndex<0)return lesson;
  return {...lesson,pages:lesson.pages.map((p,i)=>i===index?{...p,blocks:p.blocks.filter((_,j)=>j!==blockIndex)}:p)};
}
export function moveEditorBlock(lesson,pageTarget,blockTarget,targetIndex,dropKind='card'){
  const pageIndex=editorIndex(lesson.pages,pageTarget);
  if(pageIndex<0)return lesson;
  const page=lesson.pages[pageIndex],blocks=page.blocks,from=editorIndex(blocks,blockTarget);
  if(from<0||!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>blocks.length||!['card','divider'].includes(dropKind)||(dropKind==='card'&&targetIndex===blocks.length))return lesson;
  const to=dropKind==='divider'&&targetIndex>from?targetIndex-1:targetIndex;
  const next=reorderEditorItems(blocks,from,to);
  return next===blocks?lesson:{...lesson,pages:lesson.pages.map((p,i)=>i===pageIndex?{...p,blocks:next}:p)};
}
export function editorRenderKey(items,index){
  const id=items[index]?.id;
  return id!=null&&items.filter(item=>item?.id===id).length===1?JSON.stringify([id]):JSON.stringify([id??null,index]);
}
