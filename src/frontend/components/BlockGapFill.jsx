import React, { useState, useEffect, useRef } from 'react';
import { PenLine, CheckCircle2, RotateCcw } from 'lucide-react';
import { areAnswersEquivalent } from '../utils/grading.js';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockGapFill = ({ block = {}, value = {}, onChange }) => {
  const rawText = block.text || '';
  const lines = rawText.split('\n').filter(line => line.trim().length > 0);
  const submitted = value?.submitted || false;

  const [localAnswers, setLocalAnswers] = useState(value?.userAnswers || {});
  const syncTimerRef = useRef(null);
  const lastTypedAtRef = useRef(0);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Only accept remote co-op updates if the user isn't actively typing right now
  useEffect(() => {
    const isActivelyTyping = (Date.now() - lastTypedAtRef.current) < 1500;
    if (isActivelyTyping && !submitted) return;

    const incoming = value?.userAnswers || {};
    setLocalAnswers(prev => {
      if (JSON.stringify(prev) === JSON.stringify(incoming)) return prev;
      return incoming;
    });
  }, [value?.userAnswers, submitted]);

  const handleLocalChange = (key, val) => {
    if (submitted) return;
    lastTypedAtRef.current = Date.now();
    const nextAnswers = { ...localAnswers, [key]: val };
    setLocalAnswers(nextAnswers);

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      if (onChange) {
        onChange({ userAnswers: nextAnswers, userAnswer: Object.values(nextAnswers).join(', '), submitted: false });
      }
    }, 220);
  };

  const handleSubmit = () => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    let total = 0;
    let correct = 0;

    lines.forEach((line, lineIdx) => {
      const parts = line.split(/\[(.*?)\]/);
      for (let i = 1; i < parts.length; i += 2) {
        total++;
        const key = `${lineIdx}_${i}`;
        if (areAnswersEquivalent(localAnswers[key] || '', parts[i])) {
          correct++;
        }
      }
    });

    if (total > 0 && correct === total) playCorrectSound();
    else playWrongSound();

    if (onChange) {
      onChange({ userAnswers: localAnswers, userAnswer: Object.values(localAnswers).join(', '), submitted: true });
    }
  };

  const handleReset = () => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    lastTypedAtRef.current = 0;
    setLocalAnswers({});
    if (onChange) {
      onChange({ userAnswers: {}, userAnswer: '', submitted: false });
    }
  };

  let totalGaps = 0;
  let correctGaps = 0;

  lines.forEach((line, lineIdx) => {
    const parts = line.split(/\[(.*?)\]/);
    for (let i = 1; i < parts.length; i += 2) {
      totalGaps++;
      const key = `${lineIdx}_${i}`;
      if (areAnswersEquivalent(localAnswers[key] || '', parts[i])) {
        correctGaps++;
      }
    }
  });

  const isAllCorrect = totalGaps > 0 && correctGaps === totalGaps;

  return (
    <div className="bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <PenLine className="w-3 h-3" />
          <span>Gap Fill</span>
        </span>
        <h5 className="font-bold text-base text-slate-900 leading-snug break-words">
          {block.instruction || 'Type the missing words in the blanks:'}
        </h5>
      </div>

      <div className="space-y-3 font-medium text-slate-800 text-sm sm:text-[15px] leading-relaxed">
        {lines.map((line, lineIdx) => {
          const parts = line.split(/\[(.*?)\]/);
          if (parts.length < 3) {
            return <p key={lineIdx} className="text-slate-700 leading-relaxed">{line}</p>;
          }

          return (
            <div key={lineIdx} className="flex flex-wrap items-center gap-1.5 py-1 leading-loose">
              {parts.map((segment, segIdx) => {
                if (segIdx % 2 === 1) {
                  const key = `${lineIdx}_${segIdx}`;
                  const expectedAns = segment.replace(/\*$/, '').trim();
                  const studentAns = localAnswers[key] || '';
                  const lineIsCorrect = areAnswersEquivalent(studentAns, expectedAns);

                  return (
                    <span key={key} className="inline-flex items-center gap-1.5 mx-0.5 flex-wrap">
                      <input
                        type="text"
                        value={studentAns}
                        disabled={submitted}
                        onChange={e => handleLocalChange(key, e.target.value)}
                        placeholder="type..."
                        className={`border-b-2 outline-none px-3 py-1 font-bold text-center transition min-w-24 text-xs sm:text-sm rounded-t-lg ${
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
                return <span key={segIdx}>{segment}</span>;
              })}
            </div>
          );
        })}
      </div>

      {!submitted ? (
        <button
          type="button"
          onClick={handleSubmit}
          className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition shadow-xs text-xs cursor-pointer inline-flex items-center justify-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Check Answers</span>
        </button>
      ) : (
        <div className={`p-3.5 rounded-xl text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
          isAllCorrect ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <span>
            {isAllCorrect
              ? '🎉 Perfect! All gaps filled correctly.'
              : `Result: ${correctGaps} of ${totalGaps} correct.`}
          </span>
          <button
            type="button"
            onClick={handleReset}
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
