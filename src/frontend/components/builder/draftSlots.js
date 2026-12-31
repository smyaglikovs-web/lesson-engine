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

// Snapshot the current slot, not any other draft. A second tab may have saved
// newer material since this editor opened. Refuse stale overwrites/removals;
// keep the current in-memory lesson available for JSON export or manual save.
// LocalStorage has no cross-key atomic CAS, so compare immediately before the
// synchronous writes. The guard tracks even partially completed writes.
export function createDraftWriteGuard(key,getStorage=()=>localStorage){
  const keys=key?[key,key+':before-json',key+':id']:[];
  let expected=null;
  const snapshot=()=>{const store=getStorage();return keys.map(k=>store.getItem(k));};
  try{expected=snapshot();}catch{}
  return {
    current(){try{return expected!==null&&snapshot().every((value,i)=>value===expected[i]);}catch{return false;}},
    write(k,value){const i=keys.indexOf(k);if(i<0)throw Error('Unknown draft key');getStorage().setItem(k,value);if(expected)expected[i]=value;},
    remove(k){const i=keys.indexOf(k);if(i<0)throw Error('Unknown draft key');getStorage().removeItem(k);if(expected)expected[i]=null;},
    acceptLatest(){try{expected=snapshot();return true;}catch{return false;}}
  };
}
