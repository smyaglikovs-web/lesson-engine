import { lessonOrder, remainingPairs } from '../utils/lessonOrder.js';
import React, { useState, useMemo } from 'react';
import { Link2, ArrowRight, RotateCcw, CheckCircle2 } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockMatching = ({ block = {}, value = {}, onChange }) => {
  const matched = Array.isArray(value?.matched) ? value.matched : [];
  const mistakes = value?.mistakes || 0;
  const [selectedLeft, setSelectedLeft] = useState(null);
  const [wrongPair, setWrongPair] = useState(false);

  const pairs = Array.isArray(block.pairs) ? block.pairs : [];

  const rightItems = useMemo(() => {
    return lessonOrder([...new Set(pairs.map(p => p.right))], block.id);
  }, [block.id, JSON.stringify(pairs)]);

  const remaining = remainingPairs(pairs, matched);
  const leftItems = [...new Set(remaining.map(p => p.left))];
  const availableRight = new Set(remaining.map(p => p.right));
  const unmatchedRightItems = rightItems.filter(text => availableRight.has(text));

  const handleLeftClick = (leftText) => {
    setSelectedLeft(leftText);
    setWrongPair(false);
  };

  const handleRightClick = (rightText) => {
    if (!leftItems.includes(selectedLeft) || !availableRight.has(rightText)) return;
    const correctPair = remaining.find(p => p.left === selectedLeft && p.right === rightText);

    if (correctPair) {
      playCorrectSound();
      const newMatched = [...matched, { left: selectedLeft, right: rightText }];
      if (onChange) onChange({ matched: newMatched, mistakes });
      setSelectedLeft(null);
    } else {
      playWrongSound();
      setWrongPair(rightText);
      const newMistakes = mistakes + 1;
      if (onChange) onChange({ matched, mistakes: newMistakes });
      setTimeout(() => setWrongPair(current=>current===rightText ? null : current), 650);
    }
  };

  const handleReset = () => {
    setSelectedLeft(null);
    setWrongPair(false);
    if (onChange) onChange({ matched: [], mistakes: 0 });
  };

  const isCompleted = remaining.length === 0 && pairs.length > 0;
  if (pairs.length === 0) return null;

  return (
    <div className="pe-task pe-matching bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="flex flex-col sm:flex-row justify-between sm:items-end gap-2">
        <div className="space-y-1.5">
          <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
            <Link2 className="w-3 h-3" />
            <span>Pair Matching</span>
          </span>
          <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug break-words">
            {block.instruction || 'Match the words with their definitions / translations:'}
          </h4>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {mistakes > 0 && (
            <span className="px-2.5 py-1 bg-rose-50 text-rose-700 font-bold text-[11px] rounded-full border border-rose-200">
              Mistakes: {mistakes}
            </span>
          )}
          <span className="px-2.5 py-1 bg-slate-100 text-slate-700 font-bold text-[11px] rounded-full">
            {matched.length} / {pairs.length}
          </span>
        </div>
      </div>

      <span className="sr-only" role="status">{wrongPair ? "Пара не совпала. Попробуйте ещё раз." : selectedLeft ? "Выберите пару справа: "+selectedLeft : "Найдено пар: "+matched.length}</span>
      {matched.length > 0 && (
        <div className="space-y-1.5">
          {matched.map((m, idx) => (
            <div key={idx} className="pe-matched flex flex-col sm:flex-row sm:items-center justify-between px-3.5 py-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs sm:text-sm animate-fade-in">
              <span className="font-bold text-emerald-950">{m.left}</span>
              <ArrowRight className="hidden sm:inline w-4 h-4 text-emerald-500 mx-2 shrink-0" />
              <span className="font-semibold text-emerald-800 text-left sm:text-right mt-0.5 sm:mt-0">{m.right}</span>
            </div>
          ))}
        </div>
      )}

      {!isCompleted && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-1">
          <div className="pe-pair-col space-y-2">
            <span className="pe-column-title">01 / Карточка</span>
            {leftItems.map((leftText) => {
              const isSelected = selectedLeft === leftText;
              return (
                <button
                  key={leftText}
                  type="button"
                  onClick={() => handleLeftClick(leftText)}
                  data-pe-pair="left" aria-pressed={isSelected}
                  className={`w-full p-3 min-h-[46px] text-left rounded-xl border font-semibold transition text-xs sm:text-sm flex items-center cursor-pointer break-words leading-snug ${
                    isSelected
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-950 ring-2 ring-indigo-500/20'
                      : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white text-slate-800'
                  }`}
                >
                  {leftText}
                </button>
              );
            })}
          </div>

          <div className="pe-pair-col space-y-2">
            <span className="pe-column-title">02 / Пара</span>
            {unmatchedRightItems.map((rightText) => (
              <button
                key={rightText}
                type="button"
                onClick={() => handleRightClick(rightText)}
                data-pe-pair="right" data-wrong={wrongPair === rightText && !!selectedLeft}
                className={`w-full p-3 min-h-[46px] text-left rounded-xl border font-semibold transition text-xs sm:text-sm flex items-center cursor-pointer break-words leading-snug ${
                  wrongPair === rightText && selectedLeft
                    ? 'bg-rose-50 border-rose-400 text-rose-900 animate-pulse'
                    : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white text-slate-800'
                }`}
              >
                {rightText}
              </button>
            ))}
          </div>
        </div>
      )}

      {isCompleted && (
        <div role="status" className="pe-feedback p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold flex justify-between items-center flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>All {pairs.length} pairs matched!</span>
            {mistakes === 0 && (
              <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-full font-extrabold">
                Flawless
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
};
