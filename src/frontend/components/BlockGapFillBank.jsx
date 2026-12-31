import { parseWordBankText } from '../../wordBank.js';
import { areAnswersEquivalent, bankLabel } from '../utils/grading.js';
import { lessonOrder } from '../utils/lessonOrder.js';
import {Inline} from './LessonText.jsx';
import React, { useState, useMemo } from 'react';
import { Puzzle, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockGapFillBank = ({ block = {}, value = {}, onChange }) => {
  const text = block.text || '';
  const instruction = block.instruction || 'Fill the gaps using the correct words from the bank:';
  const distractors = Array.isArray(block.distractors) ? block.distractors : [];

  const {segments,keys,manualCount}=useMemo(()=>parseWordBankText(text),[text]);

  const wordBank = useMemo(() => {
    const cleanDistractors = distractors
      .map(d => String(d).trim())
      .filter(d => Boolean(d) && !/^[-_.\s]+$/.test(d));
    // Old tile IDs include original keyed ordinals including '?' placeholders.
    // Keep them stable; even removed fake tiles cannot shift a following ID.
    const keyed=keys.map(({answer,slotIndex})=>({id:`w-${slotIndex}-${bankLabel(answer)}`,text:bankLabel(answer)}));
    const offset=segments.filter(s=>s.kind==='key'||(s.kind==='manual'&&s.legacyIndex!==null)).length;
    const extra=cleanDistractors.map((w,idx)=>({id:`w-${offset+idx}-${w}`,text:w})).filter(w=>!/^[-_.?\s]+$/.test(w.text));
    return lessonOrder([...keyed,...extra],block.id);
  },[block.id,keys,segments,JSON.stringify(distractors)]);

  const placedSlots = value?.placedSlots || {};
  const submitted = Boolean(value?.submitted);
  const manualAnswers=value?.manualAnswers||{};
  const update=(placed,checked=false,manual=manualAnswers)=>onChange?.({placedSlots:placed,submitted:checked,...manualCount?{manualAnswers:manual}:{}});
  const [draggedWord, setDraggedWord] = useState(null);
  const [targetSlot, setTargetSlot] = useState(null);

  const usedWordIds = Object.values(placedSlots).map(w => w?.id).filter(Boolean);

  const handlePlaceWordInSlot = (gapIdx, wordObj) => {
    if (submitted || !wordObj || !onChange) return;
    const updated = { ...placedSlots };
    Object.keys(updated).forEach(sIdx => {
      if (updated[sIdx]?.id === wordObj.id) delete updated[sIdx];
    });
    updated[gapIdx] = wordObj;
    setTargetSlot(null);
    update(updated);
  };

  const handleRemoveFromSlot = (gapIdx) => {
    if (submitted || !onChange) return;
    const updated = { ...placedSlots };
    delete updated[gapIdx];
    update(updated);
  };

  const handleBankWordClick = (wordObj) => {
    if (submitted) return;
    if (targetSlot!==null&&keys.some(g=>g.slotIndex===targetSlot)&&!placedSlots[targetSlot]){handlePlaceWordInSlot(targetSlot,wordObj);return;}
    for (const {slotIndex} of keys) {
      if (!placedSlots[slotIndex]) {
        handlePlaceWordInSlot(slotIndex, wordObj);
        break;
      }
    }
  };

  const handleSubmit = () => {
    if (!onChange) return;
    let correctCount = 0;
    keys.forEach(({answer,slotIndex})=>{if(areAnswersEquivalent(placedSlots[slotIndex]?.text,answer))correctCount++;});

    if (correctCount === keys.length && keys.length > 0) playCorrectSound();
    else playWrongSound();
    update(placedSlots,true);
  };

  const handleReset = () => {
    if (onChange){setTargetSlot(null);update({});}
  };

  let correctCount = 0;
  keys.forEach(({answer,slotIndex})=>{if(areAnswersEquivalent(placedSlots[slotIndex]?.text,answer))correctCount++;});

  return (
    <div className="pe-task pe-bank bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <Puzzle className="w-3 h-3" />
          <span>Word Bank</span>
        </span>
        <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug"><Inline text={instruction}/></h4>
      </div>

      {keys.length>0&&<div className="pe-banktray p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl space-y-2">
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
          Перетащите слово в пропуск или нажмите: сначала пропуск, затем слово.
        </span>
        <div className="flex flex-wrap gap-2 items-center min-h-10">
          {wordBank.map(w => {
            const isUsed = usedWordIds.includes(w.id);
            return (
              <button
                key={w.id}
                type="button"
                disabled={isUsed || submitted}
                onClick={() => handleBankWordClick(w)}
                draggable={!isUsed && !submitted}
                data-pe-chip="pool"
                onDragStart={e => { e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",w.text);setDraggedWord(w); }}
                onDragEnd={() => setDraggedWord(null)}
                className={`px-3.5 py-1.5 rounded-full border text-xs font-bold transition select-none ${
                  isUsed
                    ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-800 hover:border-indigo-500 shadow-2xs cursor-grab active:cursor-grabbing'
                }`}
              >
                {w.text}
              </button>
            );
          })}
        </div>
      </div>}
      {manualCount>0&&<p className="pe-hint">Пропуски без ключа можно заполнить вручную. Их проверяет преподаватель; автоматическая оценка учитывает только известные ключи.</p>}

      <div className="pe-lined p-4 sm:p-5 bg-slate-50/50 rounded-xl border border-slate-200/80 text-sm sm:text-base leading-loose font-medium text-slate-800">
        {segments.map((seg,idx)=>{
          if(seg.kind==='text')return <span key={idx} className="whitespace-pre-line"><Inline text={seg.text.replace(/\s*•\s*(?=\d+[.)]|Example:)/g,'\n').replace(/(\S+) (\/[^/\n]+\/)/g,'$1 *$2*')}/></span>;
          if(seg.kind==='manual')return <input key={idx} type="text" className="inline-block max-w-full w-32 mx-1 px-2 py-1 border rounded-lg" data-pe-field="" aria-label={'Пропуск без ключа '+(seg.manualIndex+1)} placeholder="…" value={manualAnswers[seg.manualIndex]||''} onChange={e=>update(placedSlots,submitted,{...manualAnswers,[seg.manualIndex]:e.target.value})}/>;
          const gapIdx=seg.slotIndex;
          const placedWord=placedSlots[gapIdx];
          const isSlotCorrect=areAnswersEquivalent(placedWord?.text,seg.answer);
          const displayNumber=keys.findIndex(g=>g.slotIndex===gapIdx)+1;
          return (
                <button key={idx}
                  type="button"
                  onDragEnter={e=>{if(draggedWord&&!submitted)e.preventDefault();}} onDragOver={e=>{if(draggedWord&&!submitted)e.preventDefault();}}
                  onDrop={e => {
                    e.preventDefault();
                    if (draggedWord) {
                      handlePlaceWordInSlot(gapIdx, draggedWord);
                      setDraggedWord(null);
                    }
                  }}
                  disabled={submitted} data-pe-slot={placedWord ? "filled" : "empty"}
                  data-target={!submitted && !placedWord && targetSlot === gapIdx} data-result={submitted ? (isSlotCorrect ? "correct" : "wrong") : undefined}
                  aria-label={'Пропуск '+displayNumber+(placedWord ? ': '+placedWord.text : ': выбрать для вставки')}
                  onClick={() => {if(placedWord)handleRemoveFromSlot(gapIdx);setTargetSlot(gapIdx);}}
                  className={`inline-flex max-w-full break-words items-center justify-center gap-1 min-w-24 px-3 py-0.5 mx-1 rounded-full text-xs sm:text-sm font-bold border transition cursor-pointer ${
                    submitted
                      ? isSlotCorrect
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                        : 'bg-rose-50 border-rose-500 text-rose-900'
                      : placedWord
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white border-dashed border-slate-300 text-slate-400 hover:border-indigo-400'
                  }`}
                >
                  {placedWord ? (
                    <>
                      <span>{placedWord.text}</span>
                      {!submitted && <X className="w-3 h-3 opacity-80" />}
                    </>
                  ) : (
                    <span>{String(displayNumber).padStart(2,'0')} · ___</span>
                  )}
                </button>
          );
        })}
      </div>

      {keys.length>0&&(!submitted ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSubmit} data-pe-action="primary"
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition cursor-pointer shadow-xs inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Check Answers</span>
          </button>
          {Object.keys(placedSlots).length > 0 && (
            <button
              type="button"
              onClick={handleReset} data-pe-action="reset"
              className="px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div role="status" className={`pe-feedback p-3.5 rounded-xl text-xs font-bold flex justify-between items-center border ${
          correctCount === keys.length ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <span>
            {correctCount === keys.length
              ? manualCount?'🎉 All graded gaps completed correctly. Other gaps are for teacher review.':'🎉 Perfect! All gaps completed correctly.'
              : `Result: ${correctCount} of ${keys.length} correct.`}
          </span>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      ))}
    </div>
  );
};
