import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, Check, ChevronDown, Disc3, RotateCcw, Shuffle } from 'lucide-react';
import { centeredWheelRotation, nextWheelItems, wheelSelectedIndex, wheelSpinTarget, wheelTextLines, wrapRotation } from '../utils/paperWheel.js';

const palette = [
  { paper:'#e7d8b8', ink:'#202b3c' }, // old cream
  { paper:'#2b489c', ink:'#fff8e6' }, // indigo print
  { paper:'#d6ae61', ink:'#202b3c' }, // ochre
  { paper:'#ae5044', ink:'#fff8e6' }, // vermilion
  { paper:'#95ada4', ink:'#1c2a34' }, // sage
  { paper:'#77637d', ink:'#fff8e6' }, // muted plum
];
const XY=240, R=197;
const point = (r,a) => [XY+r*Math.cos(a*Math.PI/180),XY+r*Math.sin(a*Math.PI/180)];
const pstr = (r,a) => point(r,a).map(v=>v.toFixed(3)).join(' ');
const record = n => String(n).padStart(2,'0');
function colorFor(index,count) {
  return palette[(index===count-1 && index>0 && index%palette.length===0 ? index-2 : index)%palette.length];
}
function wedgePath(r,start,end) {
  if(end-start>=359.999) return `M ${pstr(r,0)} A ${r} ${r} 0 1 1 ${pstr(r,180)} A ${r} ${r} 0 1 1 ${pstr(r,360)} Z`;
  return `M ${XY} ${XY} L ${pstr(r,start)} A ${r} ${r} 0 ${end-start>180?1:0} 1 ${pstr(r,end)} Z`;
}
function segmentText(text,count) {
  if(count>22) return [];
  const width=count<=3?16:count<=5?14:count<=8?12:count<=12?12:10;
  return wheelTextLines(text,width,count<=8?3:1);
}

// A printed, indexed discussion dial. The pointer never rotates; any saved or
// incoming result is rendered with the winning centre at exactly twelve.
function PaperDisk({items,rotation,selected,spinning,rotorRef,onSpin,disabled}) {
  const id=useId().replace(/:/g,'');
  const count=items.length;
  const arc=count?360/count:360;
  const labelAngle=wrapRotation(rotation);
  return <div className="pd-mount">
    <div className="pd-register"><span>DISCUSSION INDEX</span><span>{record(count)} / TOPICS</span></div>
    <div className="pd-disk-figure">
      <svg viewBox="0 0 480 480" className="pd-disk" aria-hidden="true">
        <defs>
          <pattern id={id+'grain'} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="3" r=".48" fill="#19233b" opacity=".22"/><circle cx="4.7" cy="5.1" r=".35" fill="#fffdf3" opacity=".45"/>
          </pattern>
          <radialGradient id={id+'brass'}><stop offset="0" stopColor="#f8e1ae"/><stop offset=".75" stopColor="#c39b53"/><stop offset="1" stopColor="#8b6a36"/></radialGradient>
        </defs>
        {/* Cropped backing layers, rim with a separate binding, and paper rotor. */}
        <circle cx="247" cy="250" r="220" fill="#3c3540"/>
        <circle cx="244" cy="246" r="220" fill="#bba782" stroke="#262e40" strokeWidth="1.5"/>
        <circle cx={XY} cy={XY} r="220" fill="#f3e7d0" stroke="#26303c" strokeWidth="2"/>
        <circle cx={XY} cy={XY} r="214" fill="none" stroke="#9e9179" strokeWidth="1"/>
        <g ref={rotorRef} transform={`rotate(${rotation} ${XY} ${XY})`}>
          {items.map((item,index)=>{
            const center=-90+index*arc,start=center-arc/2,end=center+arc/2;
            const tone=colorFor(index,count);
            const sector=wedgePath(R,start,end);
            const liveAngle=wrapRotation(center + labelAngle);
            const flip=liveAngle>90 && liveAngle<270;
            const lines=segmentText(item,count);
            const textSize=count<=5?16.8:count<=8?14.8:count<=12?13.8:12;
            const textRadius=count===1?111:127;
            const [numberX,numberY]=point(R-13,center+arc*.31);
            const [textX,textY]=point(textRadius,center);
            const labelTransform=count<=8?`translate(${textX} ${textY}) rotate(${-labelAngle})`:`rotate(${center} ${XY} ${XY}) translate(${XY+textRadius} ${XY}) rotate(${flip?180:0})`;
            const lineHeight=textSize*1.14;
            const textOffset=(lines.length-1)*lineHeight/2;
            return <g key={index}>
              <path d={sector} fill={tone.paper} stroke="#293142" strokeWidth={count>35?.55:1.15}/>
              <path d={sector} fill={`url(#${id}grain)`} opacity=".47"/>
              {lines.length>0&&<g transform={labelTransform} fill={tone.ink}>
                <text className="pd-segment-label" fontSize={textSize} textAnchor="middle" dominantBaseline="middle">
                  {lines.map((line,i)=><tspan x="0" y={i*lineHeight-textOffset} key={i}>{line}</tspan>)}
                </text>
              </g>}
              {count<=44 && <g transform={`rotate(${center+90} ${XY} ${XY})`}>
                <line x1={XY} y1={XY-R-14} x2={XY} y2={XY-R-8} stroke="#26303c" strokeWidth="1.3"/>

              </g>}
              {count<=28&&<text className="pd-segment-no" transform={`translate(${numberX} ${numberY}) rotate(${-labelAngle})`} fill={tone.ink} textAnchor="middle" dominantBaseline="middle" fontSize={count>17?9:10.5}>{record(index+1)}</text>}
            </g>
          })}
          {!count && <circle cx={XY} cy={XY} r={R} fill="#e7dfce" stroke="#26303c" strokeDasharray="3 5"/>}
          <circle cx={XY} cy={XY} r={R} fill="none" stroke="#26303c" strokeWidth="1.8"/>
          <circle cx={XY} cy={XY} r={R-4} fill="none" stroke="#fff9ed" strokeOpacity=".47" strokeWidth="1"/>
          {/* Printed micro-engraving in the rim, independent of wedge count. */}
          {Array.from({length:72},(_,i)=><line key={i} x1={XY} y1={XY-211} x2={XY} y2={XY-(i%6===0?201:206)} transform={`rotate(${i*5} ${XY} ${XY})`} stroke="#726b5d" strokeWidth={i%6===0?1.2:.65}/>)}
        </g>
        <circle cx={XY} cy={XY+3} r="53" fill="#222c3f" opacity=".72"/>
        <circle cx={XY} cy={XY} r="51" fill="#f6eddc" stroke="#293142" strokeWidth="1.5"/>
        <circle cx={XY} cy={XY} r="44" fill="none" stroke="#ab9a7e" strokeWidth=".7" strokeDasharray="2 3"/>
        <circle cx={XY} cy={XY-15} r="5" stroke="#5d4b37" strokeWidth="1" fill={`url(#${id}brass)`}/>
        <text x={XY} y={XY+11} className="pd-center-word" fontSize="18" textAnchor="middle" fill="#273447">{spinning?"...":disabled?"talk.":"spin."}</text>
        <text x={XY} y={XY+25} className="pd-segment-no" fontSize="8.3" textAnchor="middle" fill="#6a5a46" letterSpacing=".12em">{disabled?"STUDIO":"НАЖАТЬ"}</text>
        {/* Fixed pointer forms a brass-stud tab hinged on the mounted cover. */}
        <path d="M225 5 H255 L250 37 L240 61 L230 37 Z" fill="#2c3442" transform="translate(2 3)"/>
        <path d="M225 5 H255 L250 37 L240 61 L230 37 Z" fill="#b94d43" stroke="#26303c" strokeWidth="1.8"/>
        <path d="M241 13 L249 13 L245 35 L240 49" stroke="#f4b39b" strokeOpacity=".8" fill="none" strokeWidth="1.1"/>
        <circle cx="240" cy="17" r="4.8" fill={`url(#${id}brass)`} stroke="#493d36"/>
      </svg>
      <button type="button" title="Вращать диск вопросов" className="pd-disk-hit" aria-label="Вращать диск вопросов" disabled={disabled||spinning} onClick={onSpin}><span className="sr-only">Вращать диск вопросов</span></button>
    </div>
    <div className="pd-mount-footer">
      <span><span className="pd-live-dot"/> {spinning?'Вращение…':selected>=0?'Тема выбрана':count?'Готов к выбору':'Раунд завершён'}</span>
      <span>PIN / 12:00</span>
    </div>
  </div>;
}

export const BlockSpinningWheel = ({block={},value={},onChange}) => {
  const original=useMemo(()=>Array.isArray(block.items)?block.items.filter(item=>typeof item==='string'&&item.trim()):[],[block.items]);
  const available=Array.isArray(value?.remaining)?value.remaining.filter(item=>typeof item==='string'&&item.trim()):original;
  const selectedIndex=wheelSelectedIndex(available,value);
  const noRepeat=block.eliminateMode!==false;
  const [rotation,setRotation]=useState(()=>centeredWheelRotation(selectedIndex,available.length));
  const [spin,setSpin]=useState(null);
  const rotorRef=useRef(null), frame=useRef(null), transaction=useRef(null);
  const onChangeRef=useRef(onChange);onChangeRef.current=onChange;
  const roomKey=JSON.stringify([block.id,original,available,selectedIndex,value?.selectedText||'']);
  const roomKeyRef=useRef(roomKey);roomKeyRef.current=roomKey;
  // Restore the physical pointer from persisted/shared lesson answers.
  useEffect(()=>{
    if(transaction.current && transaction.current.roomKey!==roomKey){
      cancelAnimationFrame(frame.current);transaction.current=null;setSpin(null);
    }
    setRotation(centeredWheelRotation(selectedIndex,available.length));
  },[roomKey]);
  useEffect(()=>()=>{cancelAnimationFrame(frame.current);transaction.current=null;},[]);

  const items=spin?.items??available;
  const next=nextWheelItems(available,selectedIndex,noRepeat);
  const exhausted=next.length===0;
  const inFlight=Boolean(spin);
  const hasChanged=available.length!==original.length || selectedIndex>=0;
  const completed=Math.max(0,original.length-available.length+(noRepeat&&selectedIndex>=0?1:0));
  const displayedSelected=inFlight?-1:selectedIndex;
  const title=String(block.title||'Диск для разговора').replace(/^[🎡🎲🎯\s]+/gu,'').trim()||'Диск для разговора';

  function handleSpin(){
    if(transaction.current || !onChangeRef.current || exhausted)return;
    const items=[...next];
    const start=available.length===items.length?wrapRotation(rotation):0;
    const winningIndex=Math.min(items.length-1,Math.floor(Math.random()*items.length));
    const final=centeredWheelRotation(winningIndex,items.length);
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target=wheelSpinTarget(start,winningIndex,items.length,4);
    const current={items,winningIndex,roomKey:roomKeyRef.current};
    transaction.current=current;
    setRotation(start);
    setSpin(current);
    function finish(){
      if(transaction.current!==current||roomKeyRef.current!==current.roomKey)return;
      transaction.current=null;
      setRotation(final);setSpin(null);
      if(rotorRef.current)rotorRef.current.setAttribute('transform',`rotate(${final} ${XY} ${XY})`);
      onChangeRef.current?.({selectedText:items[winningIndex],winningIndex,remaining:items});
    }
    if(reduced||items.length===1){finish();return;}
    const duration=2850, begin=performance.now();
    function animate(now){
      if(transaction.current!==current||roomKeyRef.current!==current.roomKey)return;
      const progress=Math.min(1,(now-begin)/duration);
      const ease=1-Math.pow(1-progress,3.8);
      const angle=start+(target-start)*ease;
      rotorRef.current?.setAttribute('transform',`rotate(${angle} ${XY} ${XY})`);
      if(progress<1)frame.current=requestAnimationFrame(animate);
      else finish();
    }
    frame.current=requestAnimationFrame(animate);
  }
  function removeCurrent(){
    if(inFlight||selectedIndex<0)return;
    onChangeRef.current?.({remaining:nextWheelItems(available,selectedIndex,true),selectedText:''});
  }
  function reset(){
    if(inFlight)return;
    onChangeRef.current?.({});
  }

  return <div className="pe-task pe-wheel pd-workshop">
    <header className="pd-header">
      <div><p className="pd-kicker"><Disc3 size={15} aria-hidden="true"/> ГОВОРЕНИЕ / ВЫБОР ТЕМЫ</p><h4>{title}</h4>
        <p className="pd-instruction">{block.instruction || 'Выберите тему случайным образом и обсудите её с собеседником.'}</p></div>
      <div className="pd-round-mark"><span>{noRepeat?'БЕЗ ПОВТОРОВ':'С ПОВТОРАМИ'}</span><strong>{record(inFlight?items.length:available.length)}<small> / {record(original.length)}</small></strong><span>ТЕМ В ДИСКЕ</span></div>
    </header>
    <div className="pd-layout">
      <PaperDisk items={items} rotation={rotation} selected={displayedSelected} spinning={inFlight} rotorRef={rotorRef} onSpin={handleSpin} disabled={exhausted||!onChange}/>
      <div className="pd-notes">
        <article className={'pd-result '+(displayedSelected>=0?'pd-has-result':'')}>
          <div className="pd-result-label"><span>КАРТОЧКА РАЗГОВОРА</span><ArrowDownRight size={17} aria-hidden="true"/></div>
          <div role="status" aria-live="polite" aria-atomic="true" className="pd-result-body">
            {inFlight?<><span className="pd-result-index">ВЫБИРАЕМ ТЕМУ</span><p className="pd-standby">Диск в движении</p></>
             : displayedSelected>=0?<><span className="pd-result-index">ТЕМА № {record(displayedSelected+1)}</span><p className="pd-selected">{available[displayedSelected]}</p>{noRepeat&&exhausted&&<p className="pd-caption">Последняя тема раунда.</p>}</>
             :<><span className="pd-result-index">{exhausted?'РАУНД ЗАВЕРШЁН':'СЛЕДУЮЩАЯ ТЕМА'}</span><p className="pd-standby">{exhausted?'Все темы пройдены':'Дайте слово случаю.'}</p><p className="pd-caption">{exhausted?'Верните исходный набор и начните новый раунд.':'После вращения здесь появится полный вопрос.'}</p></>}
          </div>
          <div className="pd-actions">
            <button type="button" data-pe-action="primary" className="pd-spin" onClick={handleSpin} disabled={inFlight||exhausted||!onChange}><Shuffle size={17} aria-hidden="true"/>{inFlight?'Вращение…':displayedSelected>=0?'Следующая тема':'Крутить колесо'}<ArrowRight size={17} aria-hidden="true"/></button>
            {displayedSelected>=0&&<button type="button" className="pd-remove" data-pe-action="reset" onClick={removeCurrent} aria-label="Убрать выпавшую тему"><Check size={15}/> Убрать тему</button>}
            {hasChanged&&<button type="button" className="pd-reset" onClick={reset} disabled={inFlight}><RotateCcw size={14}/> Новый раунд</button>}
          </div>
        </article>
        <details className="pd-index" open={items.length<=8}>
          <summary><span>УКАЗАТЕЛЬ ТЕМ <b>{record(items.length)}</b></span><ChevronDown size={16} aria-hidden="true"/></summary>
          {items.length>0?<ol className="pd-topic-list">
            {items.map((item,i)=>{const tone=colorFor(i,items.length);return <li key={i} aria-current={i===displayedSelected?'true':undefined}><span className="pd-index-no" style={{background:tone.paper,color:tone.ink}}>{record(i+1)}</span><span>{item}</span>{i===displayedSelected&&<Check size={16} className="pd-index-check" aria-label="Выбрано"/>}</li>;})}
          </ol>:<p className="pd-caption">В этом раунде не осталось тем.</p>}
        </details>
        {noRepeat&&<p className="pd-mode-note">{record(completed)} / {record(original.length)} · Тема, выпавшая сейчас, не повторится в следующем вращении.</p>}
      </div>
    </div>
  </div>;
};
