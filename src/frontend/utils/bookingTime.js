// A datetime-local field is a wall-clock reading in the browser's own timezone.
// Reject both a missing spring-forward time and a repeated fall-back time:
// selecting the first occurrence silently would book a different real instant.
const pad=value=>String(value).padStart(2,'0');
const civil=date=>`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
export function localBookingEpoch(raw){
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw))return null;
  const date=new Date(raw),ms=date.getTime();if(!Number.isFinite(ms)||civil(date)!==raw)return null;
  const offset=date.getTimezoneOffset();
  // Probe offsets on either side of the civil time, not an assumed 60-minute
  // shift. This handles ordinary DST and half-hour transitions alike.
  for(const deltaHours of [-48,-24,-6,6,24,48]){
    const alternative=new Date(ms+deltaHours*3600000).getTimezoneOffset();
    if(alternative!==offset&&civil(new Date(ms+(alternative-offset)*60000))===raw)return null;
  }
  return Math.floor(ms/1000);
}
