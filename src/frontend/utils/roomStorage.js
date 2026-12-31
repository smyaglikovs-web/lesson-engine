// Device storage is a convenience, never a prerequisite for joining a room or
// acknowledging a server save. A denied/quota-limited browser keeps the open
// lesson usable and shows an explicit warning; existing keys are unchanged.
export function createRoomStorage(getStorage=()=>localStorage,onFailure=()=>{}) {
  const attempt=(method,args,fallback)=>{
    try{return getStorage()[method](...args);}
    catch{onFailure();return fallback;}
  };
  return {getItem:key=>attempt('getItem',[key],null),
    setItem:(key,value)=>attempt('setItem',[key,value],false)!==false,
    removeItem:key=>attempt('removeItem',[key],false)!==false};
}
