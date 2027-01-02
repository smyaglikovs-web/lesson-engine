// Scheduling uses the teacher's persisted civil timezone. Instants remain UTC.
export const SLOT_MINUTES=50, MAX_BOOKING_DAYS=90, MAX_BOOKING_SLOTS=1100;
export const HOURS=Object.freeze(Array.from({length:13},(_,i)=>i+8));
const pad=v=>String(v).padStart(2,'0');
const cache=new Map();
export function bookingZone(raw){
 if(typeof raw!=='string'||raw.length>80||!raw.trim()||raw.startsWith('+')||raw.startsWith('-'))return null;
 try{return new Intl.DateTimeFormat('en',{timeZone:raw}).resolvedOptions().timeZone;}catch{return null;}
}
function formatter(zone){
 let f=cache.get(zone);if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});if(cache.size>=100)cache.clear();cache.set(zone,f);}return f;
}
export function zonedBookingParts(epoch,zone){
 try{const p=Object.fromEntries(formatter(zone).formatToParts(new Date(epoch*1000)).map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,hour:Number(p.hour),minute:Number(p.minute),second:Number(p.second)};}catch{return null;}
}
export function civilDay(date,delta=0){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(delta))return null;
 const n=Date.parse(date+'T12:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==date)return null;
 return new Date(n+delta*86400000).toISOString().slice(0,10);
}
export function civilWeekday(date){return civilDay(date)?new Date(date+'T12:00:00Z').getUTCDay():null;}
export function weekMonday(epoch,zone){
 const p=zonedBookingParts(epoch,zone);if(!p)return null;
 return civilDay(p.date,-((civilWeekday(p.date)+6)%7));
}
function civilStamp(date,hour,minute=0,second=0){return Date.parse(date+'T'+pad(hour)+':'+pad(minute)+':'+pad(second)+'Z')/1000;}
// Calendar-day offsets are computed once and shared across an entire batch/week.
const offsetCache=new Map();
function dayOffsets(date,zone){
 const key=zone+'|'+date;if(offsetCache.has(key))return offsetCache.get(key);
 const center=civilStamp(date,12),offsets=new Set();
 for(const h of [-48,-24,-6,0,6,24,48]){
  const t=center+h*3600,p=zonedBookingParts(t,zone);if(!p)return [];
  offsets.add(civilStamp(p.date,p.hour,p.minute,p.second)-t);
 }
 const answer=[...offsets];if(offsetCache.size>=400)offsetCache.clear();offsetCache.set(key,answer);return answer;
}
// Return exactly one matching instant; skipped or doubled wall times are unavailable.
export function bookingWallEpoch(date,hour,minute,zone){
 if(!civilDay(date)||!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)return null;
 const wall=civilStamp(date,hour,minute);if(!Number.isFinite(wall))return null;
 const matches=[];
 for(const offset of dayOffsets(date,zone)){const t=wall-offset,p=zonedBookingParts(t,zone);if(p?.date===date&&p.hour===hour&&p.minute===minute&&p.second===0)matches.push(t);}
 return matches.length===1?matches[0]:null;
}
export function gridBookingSlot(date,hour,zone){
 if(!HOURS.includes(hour)||civilWeekday(date)===null||civilWeekday(date)===0)return null;
 const startsAt=bookingWallEpoch(date,hour,0,zone),endsAt=bookingWallEpoch(date,hour,SLOT_MINUTES,zone);
 return startsAt!==null&&endsAt===startsAt+SLOT_MINUTES*60?{startsAt,endsAt}:null;
}
export function validBookingSlot(start,end,zone){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end-start!==SLOT_MINUTES*60)return false;
 const p=zonedBookingParts(start,zone);if(!p||p.minute||p.second)return false;
 if(!HOURS.includes(p.hour)||civilWeekday(p.date)===0)return false;
 // A constant offset across this day and its neighbours rules out folds/gaps.
 if(dayOffsets(p.date,zone).length===1)return true;
 const slot=gridBookingSlot(p.date,p.hour,zone);
 return !!slot&&slot.startsAt===start&&slot.endsAt===end;
}
export function weekBookingCells(monday,zone){
 if(civilWeekday(monday)!==1)return [];
 const days=Array.from({length:6},(_,i)=>civilDay(monday,i));
 return HOURS.flatMap(hour=>days.map(date=>({date,hour,key:date+'T'+pad(hour)+':00',slot:gridBookingSlot(date,hour,zone)})));
}
