import { needsReview } from '../../gradingMode.js';
import { lessonOrder } from '../utils/lessonOrder.js';
import React, { useMemo } from 'react';
import { ListChecks, CheckCircle2, RotateCcw } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';
import { areAnswersEquivalent } from '../utils/grading.js';

export const BlockInlineSelect = ({ block = {}, value = {}, onChange }) => {
  const rawText = block.text || '';
  const lines = useMemo(() => rawText.split('\n').filter(line => line.trim().length > 0), [rawText]);
  const manual = needsReview(block);
  const submitted = !manual && Boolean(value?.submitted);
  const selections = value?.selections || {};

  const parsedLines = useMemo(() => {
    return lines.map((line, lineIdx) => {
      const cleanedLine = line.replace(/_{2,}\s*\[/g, '[').replace(/-{2,}\s*\[/g, '[');
      const parts = cleanedLine.split(/\[(.*?)\]/);
      const segments = [];

      for (let i = 0; i < parts.length; i++) {
        if (i % 2 === 0) {
          segments.push({ type: 'text', text: parts[i].replace(/_{2,}/g, '').replace(/-{2,}/g, '') });
        } else {
          const rawOptions = parts[i].split('|').map(o => o.trim());
          let correctOption = '';
          const cleanOptions = rawOptions.map(opt => {
            if (opt.endsWith('*')) {
              const clean = opt.slice(0, -1).trim();
              correctOption = clean;
              return clean;
            }
            return opt;
          });



          segments.push({
            type: 'select',
            gapKey: `${lineIdx}_${i}`,
            options: correctOption ? lessonOrder(cleanOptions,block.id+'-'+lineIdx+'-'+i) : cleanOptions,
            correct: correctOption
          });
        }
      }
      return segments;
    });
  }, [lines,block.id]);

  let totalGaps = 0;
  let correctCount = 0;

  parsedLines.forEach(lineSegments => {
    lineSegments.forEach(seg => {
      if (seg.type === 'select') {
        totalGaps++;
        const studentPick = selections[seg.gapKey];
        if (studentPick && areAnswersEquivalent(studentPick, seg.correct)) correctCount++;
      }
    });
  });

  const handleSelectChange = (gapKey, chosenVal) => {
    if (submitted || !onChange) return;
    onChange({ selections: { ...selections, [gapKey]: chosenVal }, submitted: false });
  };

  const handleSubmit = () => {
    if (!onChange) return;
    if (correctCount === totalGaps && totalGaps > 0) playCorrectSound();
    else playWrongSound();
    onChange({ selections, submitted: true });
  };

  const handleReset = () => {
    if (onChange) onChange({ selections: {}, submitted: false });
  };

  if (parsedLines.length === 0 || totalGaps === 0) return null;

  return (
    <div className="pe-task pe-select bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <ListChecks className="w-3 h-3" />
          <span>Inline Select</span>
        </span>
        <h4 className="font-bold text-slate-900 text-base sm:text-[17px] leading-snug break-words">
          {block.instruction || 'Choose the correct word in context:'}
        </h4>
      </div>

      <div className="space-y-3 text-sm sm:text-[15px] leading-loose text-slate-800 font-medium">
        {parsedLines.map((lineSegments, lIdx) => (
          <div key={lIdx} className="py-0.5">
            {lineSegments.map((seg, sIdx) => {
              if (seg.type === 'text') return <span key={sIdx}>{seg.text}</span>;

              const selectedVal = selections[seg.gapKey] || '';
              const isCorrect = areAnswersEquivalent(selectedVal, seg.correct);

              let selectStyle = 'border-indigo-300 bg-indigo-50/60 text-indigo-900';
              if (submitted) {
                selectStyle = isCorrect
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                  : 'border-rose-500 bg-rose-50 text-rose-900';
              }

              return (
                <span key={seg.gapKey} className="inline-flex items-center gap-1.5 mx-1 flex-wrap">
                  <select data-pe-field="" data-result={submitted ? (isCorrect ? "correct" : "wrong") : undefined} aria-invalid={submitted && !isCorrect} aria-label={"Choice " + seg.gapKey}
                    disabled={submitted}
                    value={selectedVal}
                    onChange={e => handleSelectChange(seg.gapKey, e.target.value)}
                    className={`px-2.5 py-1 border rounded-lg text-xs sm:text-sm font-bold outline-none transition cursor-pointer ${selectStyle}`}
                  >
                    <option value="">-- select --</option>
                    {seg.options.map((opt, oIdx) => (
                      <option key={oIdx} value={opt}>{opt}</option>
                    ))}
                  </select>

                  {submitted && !isCorrect && (
                    <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 font-bold text-xs rounded-md border border-emerald-200">
                      ✓ {seg.correct}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      {manual ? <p className="text-sm text-slate-500">Your teacher will review your answers.</p> : !submitted ? (
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={handleSubmit} data-pe-action="primary"
            className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-xs transition cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Check Answers</span>
          </button>
          {Object.keys(selections).length > 0 && (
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
        <div role="status" className={`pe-feedback p-3.5 rounded-xl text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
          correctCount === totalGaps ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <span>
            {correctCount === totalGaps ? '🎉 All selections are correct!' : `Result: ${correctCount} of ${totalGaps} correct.`}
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
