// The legacy root and its companion keys are unchanged. Extra slots are new
// names, not copies: a new lesson never needs to move/remove an older draft,
// even when storage is nearly full or the old JSON is malformed.
const slotPattern = /^:slot:lesson-[a-zA-Z0-9-]{8,40}$/;
const companions = [':before-json', ':progressive-v1', ':id'];
const titleOf = raw => {
  try {const value=JSON.parse(raw);return typeof value?.title==='string'?value.title.trim().slice(0,100):'';}catch{return '';}
};
export const newDraftSlot=(root,id)=>root?root+':slot:'+id:null;
export function readDraftSlots(root,getStorage=()=>localStorage) {
  if(!root)return {slots:[],unavailable:false};
  try {
    const storage=getStorage(),keys=new Set([root]);
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i);
      if(!key?.startsWith(root+':slot:'))continue;
      let suffix=key.slice(root.length);
      for(const ending of companions)if(suffix.endsWith(ending)){suffix=suffix.slice(0,-ending.length);break;}
      if(slotPattern.test(suffix))keys.add(root+suffix);
    }
    const slots=[];
    for(const key of keys){
      const raw=storage.getItem(key),backup=storage.getItem(key+':before-json'),staged=storage.getItem(key+':progressive-v1');
      const material=raw??backup;
      if(material!==null||staged!==null)slots.push({key,title:titleOf(material)||titleOf(backup)||(material===null?'Поэтапный черновик':'Черновик без названия')});
    }
    return {slots,unavailable:false};
  }catch{return {slots:[],unavailable:true};}
}
export function readDraftMaterial(key,getStorage=()=>localStorage){
  try{const storage=getStorage();return key?(storage.getItem(key)??storage.getItem(key+':before-json')):null;}catch{return null;}
}
