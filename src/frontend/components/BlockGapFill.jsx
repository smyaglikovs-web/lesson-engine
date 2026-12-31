import {gapTable} from '../../lessonLayout.js';
import {Inline,LessonTable} from './LessonText.jsx';
import { answerParts, needsReview } from '../../gradingMode.js';
import React from 'react';
import { PenLine, CheckCircle2, RotateCcw } from 'lucide-react';
import { areAnswersEquivalent } from '../utils/grading.js';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockGapFill = ({ block = {}, value = {}, onChange }) => {
  const rawText = block.text || '';
  const lines = rawText.split('\n').filter(line => line.trim().length > 0);
  const manual = needsReview(block);
  const submitted = !manual && value?.submitted;
  const localAnswers = value?.userAnswers || {};

  function handleLocalChange(key, val) {
    const userAnswers = { ...localAnswers, [key]: val };
    onChange?.({ userAnswers, userAnswer: Object.values(userAnswers).join(', '), submitted: false });
  }

  const handleSubmit = () => {
    if (isAllCorrect) playCorrectSound();
    else playWrongSound();

    if (onChange) {
      onChange({ userAnswers: localAnswers, userAnswer: Object.values(localAnswers).join(', '), submitted: true });
    }
  };

  const handleReset = () => {
    if (onChange) {
      onChange({ userAnswers: {}, userAnswer: '', submitted: false });
    }
  };

  let totalGaps = 0;
  let correctGaps = 0;

  lines.forEach((line, lineIdx) => {
    const parts = answerParts(line,block);
    for (let i = 1; i < parts.length; i += 2) {
      totalGaps++;
      const key = `${lineIdx}_${i}`;
      if (areAnswersEquivalent(localAnswers[key] || '', parts[i].replace(/\*$/, ''))) {
        correctGaps++;
      }
    }
  });

  const table = gapTable(lines);
  const rows = table?.rows;

  function renderLine(line,lineIdx,offset=0,label='') {
    return answerParts(line,block).map((segment,segIdx)=>{
      if (segIdx % 2 === 1) {
        const key = `${lineIdx}_${offset+segIdx}`;
        const expectedAns = segment.replace(/\*$/, '').trim();
        const studentAns = localAnswers[key] || '';
        const lineIsCorrect = areAnswersEquivalent(studentAns, expectedAns);

        return (
          <span key={key} className="inline-flex max-w-full items-center gap-1.5 mx-0.5 flex-wrap">
            <input
              type="text"
              value={studentAns}
              size={label ? 12 : Math.min(32, Math.max(8,studentAns.length+1))}
              disabled={submitted}
              onChange={e => handleLocalChange(key, e.target.value)}
              data-pe-field="" aria-invalid={submitted && !lineIsCorrect} data-result={submitted ? (lineIsCorrect ? "correct" : "wrong") : undefined} aria-label={label || "Blank " + key} placeholder="…"
              className={`border-b-2 outline-none px-3 py-1 font-bold text-center transition max-w-full min-w-24 text-xs sm:text-sm rounded-t-lg ${
                submitted
                  ? lineIsCorrect
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                    : 'border-rose-500 bg-rose-50 text-rose-900'
                  : 'border-indigo-400 bg-indigo-50/40 focus:bg-white focus:border-indigo-600 text-slate-900'
              }`}
            />
            {submitted && !lineIsCorrect && (
              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 font-bold text-xs rounded-md border border-emerald-200">
                ✓ {expectedAns}
              </span>
            )}
          </span>
        );
      }
      return <span key={segIdx}><Inline text={segment.replace(/<br\s*\/?>/gi,'\n')}/></span>;
    });
  }

  const isAllCorrect = totalGaps > 0 && correctGaps === totalGaps;

  return (
    <div className="pe-task pe-gaps bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <PenLine className="w-3 h-3" />
          <span>{rows ? 'Table' : 'Gap Fill'}</span>
        </span>
        <h5 className="font-bold text-base text-slate-900 leading-snug break-words">
          <Inline text={block.instruction || 'Complete the blanks.'}/>
        </h5>
      </div>

      <div className="space-y-3 font-medium text-slate-800 text-sm sm:text-[15px] leading-relaxed">
        {lines.slice(0,table?.start ?? 0).map((line,i)=><div key={i}>{renderLine(line,i)}</div>)}
        {table?.intro && <Inline text={table.intro}/>}
        {rows && <LessonTable rows={rows} renderCell={(cell,r,c)=>{
          const offset = rows[r].slice(0,c).reduce((n,x)=>n+answerParts(x,block).length-1,0);
          const previous = table.flat && r ? (r-1)*(rows[0].length-1)*2 : 0;
          return renderLine(cell, table.flat ? table.start : table.indices[r], previous+offset,
            rows[r][0]+' · '+rows[0][c]);
        }}/>}
        {lines.map((line,i)=> i<table?.end ? null :
          <div className="leading-loose break-words" key={i}>{renderLine(line,i)}</div>)}
      </div>

      {manual ? <p className="text-sm text-slate-500">Your teacher will review your answers.</p> : !submitted ? (
        <button
          type="button"
          onClick={handleSubmit} data-pe-action="primary"
          className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition shadow-xs text-xs cursor-pointer inline-flex items-center justify-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Check Answers</span>
        </button>
      ) : (
        <div role="status" className={`pe-feedback p-3.5 rounded-xl text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
          isAllCorrect ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <span>
            {isAllCorrect
              ? '🎉 Perfect! All gaps filled correctly.'
              : `Result: ${correctGaps} of ${totalGaps} correct.`}
          </span>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 self-start sm:self-center shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
};
