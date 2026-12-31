import { numericChoiceIndex } from '../utils/grading.js';
import { lessonOrder } from '../utils/lessonOrder.js';
import { needsReview } from '../../gradingMode.js';
import React, { useMemo } from 'react';
import { HelpCircle, CheckCircle2, XCircle, RotateCcw, Check } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockMultipleChoice = ({ block = {}, value = {}, onChange }) => {
  const parsed=numericChoiceIndex(value?.selected);
  const selectedOriginalIndex=parsed!==null&&Array.isArray(block.options)&&parsed<block.options.length?parsed:null;
  const manual = needsReview(block);
  const submitted = !manual && value?.submitted;
  const isCorrect = selectedOriginalIndex !== null && selectedOriginalIndex===numericChoiceIndex(block.correct);

  const shuffledOptions = useMemo(() => {
    if (!block.options || !Array.isArray(block.options)) return [];

    const mapped = block.options.map((opt, idx) => ({
      originalIndex: idx,
      text: typeof opt === 'object' && opt !== null ? (opt.text || opt.option || JSON.stringify(opt)) : String(opt)
    }));

    return manual ? mapped : lessonOrder(mapped, block.id);
  }, [manual, block.id, JSON.stringify(block.options)]);

  const handleSelect = (origIdx) => {
    if (submitted) return;
    onChange({ selected: Number(origIdx), submitted: false });
  };

  const handleSubmit = () => {
    if (selectedOriginalIndex === null) return;
    const correct = selectedOriginalIndex===numericChoiceIndex(block.correct);
    if (correct) playCorrectSound();
    else playWrongSound();
    onChange({ selected: Number(selectedOriginalIndex), submitted: true });
  };

  const handleReset = () => {
    onChange({ selected: null, submitted: false });
  };

  return (
    <div className="pe-task pe-choice bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <HelpCircle className="w-3 h-3" />
          <span>Multiple Choice</span>
        </span>
        <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug break-words">
          {block.question}
        </h4>
      </div>

      <div className="space-y-2">
        {shuffledOptions.map((optionObj, displayIdx) => {
          const isSelected = selectedOriginalIndex !== null && selectedOriginalIndex === optionObj.originalIndex;
          const isTargetCorrect = optionObj.originalIndex===numericChoiceIndex(block.correct);
          const letter = String.fromCharCode(65 + displayIdx);

          let rowStyle = 'w-full text-left p-3.5 rounded-xl border font-semibold transition text-xs sm:text-sm flex items-center gap-3 cursor-pointer break-words leading-snug ';
          let badgeStyle = 'w-6 h-6 rounded-lg text-[11px] font-extrabold flex items-center justify-center shrink-0 transition ';

          if (submitted) {
            if (isTargetCorrect) {
              rowStyle += 'bg-emerald-50/90 border-emerald-400 text-emerald-950 font-bold';
              badgeStyle += 'bg-emerald-600 text-white';
            } else if (isSelected) {
              rowStyle += 'bg-rose-50/90 border-rose-400 text-rose-950 font-bold';
              badgeStyle += 'bg-rose-600 text-white';
            } else {
              rowStyle += 'border-slate-200 bg-slate-50/50 text-slate-400 opacity-60';
              badgeStyle += 'bg-slate-200 text-slate-500';
            }
          } else if (isSelected) {
            rowStyle += 'border-indigo-500 bg-indigo-50/70 text-indigo-950 ring-2 ring-indigo-500/15';
            badgeStyle += 'bg-indigo-600 text-white';
          } else {
            rowStyle += 'border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700';
            badgeStyle += 'bg-slate-100 text-slate-500';
          }

          return (
            <button
              key={`${block.id || 'mc'}-opt-${optionObj.originalIndex}`}
              type="button"
              disabled={submitted}
              onClick={() => handleSelect(optionObj.originalIndex)}
              aria-pressed={isSelected}
              data-result={submitted ? (isTargetCorrect ? "correct" : isSelected ? "wrong" : "muted") : undefined}
              className={'pe-answer '+rowStyle}
            >
              <span className={'pe-letter '+badgeStyle}>{letter}</span>
              <span className="flex-1">{optionObj.text}</span>
              {submitted && isTargetCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
              {submitted && !isTargetCorrect && isSelected && <XCircle className="w-4 h-4 text-rose-600 shrink-0" />}
              {!submitted && isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
            </button>
          );
        })}
      </div>

      {manual ? <p className="text-sm text-slate-500">Discuss your choice with your teacher.</p> : !submitted ? (
        <button
          type="button"
          disabled={selectedOriginalIndex === null}
          onClick={handleSubmit} data-pe-action="primary"
          className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl disabled:opacity-40 transition text-xs shadow-xs cursor-pointer inline-flex items-center justify-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Check Answer</span>
        </button>
      ) : (
        <div role="status" className={`pe-feedback p-3.5 rounded-xl text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
          isCorrect ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          <div className="space-y-0.5">
            <p className="font-extrabold flex items-center gap-1.5">
              {isCorrect ? <><CheckCircle2 className="w-4 h-4 text-emerald-600" /><span>Correct!</span></> : <><XCircle className="w-4 h-4 text-rose-600" /><span>Incorrect</span></>}
            </p>
            {block.explanation && (
              <p className="text-xs font-normal leading-relaxed text-slate-700">{block.explanation}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="self-start sm:self-center px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
};
