import test from 'node:test';
import assert from 'node:assert/strict';
import { insertSentenceTile, nudgeSentenceTile } from './src/frontend/utils/paperOrder.js';

const red = {id:'red', text:'the'}, cat = {id:'cat', text:'cat'}, blue = {id:'blue', text:'the'};
test('paper strips can be inserted or moved without losing repeats or changing saved selection', () => {
  const selection=Object.freeze([red,blue]);
  assert.deepEqual(insertSentenceTile(selection,[red,cat,blue],'cat','blue'),[red,cat,blue]);
  assert.deepEqual(insertSentenceTile(selection,[red,cat,blue],'blue','red'),[blue,red]);
  assert.deepEqual(insertSentenceTile(selection,[red,cat,blue],'red'),[blue,red]);
  assert.equal(insertSentenceTile(selection,[red,cat,blue],'unknown'),selection);
  assert.equal(insertSentenceTile(selection,[red,cat,blue],'blue','blue'),selection);
  assert.deepEqual(selection,[red,blue]);
});
test('keyboard nudge reorders only the identified tile and does not wrap at either edge', () => {
  const selection=Object.freeze([red,cat,blue]);
  assert.deepEqual(nudgeSentenceTile(selection,'cat',1),[red,blue,cat]);
  assert.deepEqual(nudgeSentenceTile(selection,'blue',-1),[red,blue,cat]);
  assert.equal(nudgeSentenceTile(selection,'red',-1),selection);
  assert.equal(nudgeSentenceTile(selection,'blue',1),selection);
  assert.equal(nudgeSentenceTile(selection,'unknown',1),selection);
});

import { centeredWheelRotation, nextWheelItems, wheelSelectedIndex, wheelSpinTarget, wheelTextLines, winnerAtRotation } from './src/frontend/utils/paperWheel.js';
test('indexed discussion disk points exactly at every chosen sector (including 1, 2 and many)',()=>{
  for(const count of [1,2,3,4,5,6,7,8,11,16,24,36,73,125]){
    for(let i=0;i<count;i++){
      const target=wheelSpinTarget(317.43,i,count,4);
      assert.equal(winnerAtRotation(target,count),i);
      assert.equal(winnerAtRotation(centeredWheelRotation(i,count),count),i);
      assert.equal(winnerAtRotation(centeredWheelRotation(i,count)-720,count),i);
    }
  }
  assert.equal(winnerAtRotation(0,0),-1);
});
test('no-repeat disk excludes the selected slot including the last one; repeat mode and duplicates preserve index',()=>{
  const questions=['A','B','A'];
  let idx=wheelSelectedIndex(questions,{selectedText:'A',winningIndex:2});
  assert.equal(idx,2);
  assert.deepEqual(nextWheelItems(questions,idx,true),['A','B']);
  assert.deepEqual(nextWheelItems(questions,idx,false),questions);
  assert.equal(wheelSelectedIndex(questions,{selectedText:'B',winningIndex:2}),1);
  assert.equal(wheelSelectedIndex(questions,{selectedText:'removed',winningIndex:1}),-1);
  assert.deepEqual(nextWheelItems(['Last'],0,true),[]);
});
test('long printed labels are visibly abbreviated rather than overflowing sectors',()=>{
  assert.deepEqual(wheelTextLines('How do we improve our conversation today?',12,2),['How do we','improve our…']);
  assert.deepEqual(wheelTextLines('Antidisestablishmentarianism',10,2),['Antidisest','ablishment…'].map(s=>s.length>10?s.slice(0,9)+'…':s));
  assert.deepEqual(wheelTextLines('Tea',8,3),['Tea']);
});
