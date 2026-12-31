// No scored activities is not zero-percent achievement. Keep real 0% visible.
export function studentAccuracy(student){
  const value=student?.accuracyPercentage;
  return Number(student?.possiblePoints)>0&&value!=null&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
}
export function averageAccuracy(students){
  const scored=students.map(studentAccuracy).filter(v=>v!==null);
  return scored.length?Math.round(scored.reduce((sum,v)=>sum+v,0)/scored.length):null;
}
export function compareAccuracy(a,b){
  const x=studentAccuracy(a),y=studentAccuracy(b);
  return x===null?(y===null?0:1):y===null?-1:y-x;
}
