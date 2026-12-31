// The disk uses a top-mounted pointer and equal sectors whose first center is
// twelve o'clock. Rotation is measured clockwise, in degrees, as in SVG.
export const wrapRotation = degrees => ((degrees % 360) + 360) % 360;
export function winnerAtRotation(rotation, count) {
  if (!Number.isInteger(count) || count < 1) return -1;
  const arc = 360 / count;
  return Math.floor((wrapRotation(-rotation) + arc / 2) / arc) % count;
}
export function centeredWheelRotation(index, count) {
  if (!Number.isInteger(count) || count < 1 || index < 0 || index >= count) return 0;
  return wrapRotation(-index * 360 / count);
}
export function wheelSpinTarget(previousRotation, index, count, turns = 4) {
  const prior = wrapRotation(previousRotation);
  return prior + 360 * Math.max(0, Math.trunc(turns)) + wrapRotation(centeredWheelRotation(index,count)-prior);
}
export function wheelSelectedIndex(items, answer) {
  if (!answer?.selectedText || !items.length) return -1;
  const index = answer.winningIndex;
  return Number.isInteger(index) && items[index] === answer.selectedText
    ? index : items.indexOf(answer.selectedText);
}
export function nextWheelItems(items, index, noRepeat) {
  return noRepeat && index >= 0 && index < items.length
    ? items.filter((_,i)=>i!==index) : items;
}
export function wheelTextLines(text, maxWidth, maxLines=3) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const output=[];
  for(const word of words){
    const characters=Array.from(word);
    const chunks=[];
    for(let i=0;i<characters.length;i+=maxWidth) chunks.push(characters.slice(i,i+maxWidth).join(''));
    for(const chunk of chunks){
      const last=output[output.length-1];
      if(last && Array.from(last+' '+chunk).length<=maxWidth && chunks.length===1) output[output.length-1]=last+' '+chunk;
      else output.push(chunk);
    }
  }
  if(output.length<=maxLines)return output;
  return [...output.slice(0,maxLines-1),Array.from(output[maxLines-1]).slice(0,maxWidth-1).join('')+'…'];
}
