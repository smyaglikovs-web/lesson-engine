import React, { useState, useMemo } from 'react';
import { Link2, ArrowRight, RotateCcw, CheckCircle2 } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

const shuffleArray = (arr) => {
  const res = [...arr];
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
};

export const BlockMatching = ({ block = {}, value = {}, onChange }) => {
  const matched = value?.matched || [];
  const mistakes = value?.mistakes || 0;
  const [selectedLeft, setSelectedLeft] = useState(null);
  const [wrongPair, setWrongPair] = useState(false);

  const pairs = Array.isArray(block.pairs) ? block.pairs : [];

  const rightItems = useMemo(() => {
    return shuffleArray(pairs.map((p, idx) => ({ id: `r-${idx}`, text: p.right, origIndex: idx })));
  }, [block.id, JSON.stringify(pairs)]);

  const unmatchedPairs = pairs.filter(p => !matched.some(m => m.left === p.left));
  const unmatchedRightItems = rightItems.filter(r => !matched.some(m => m.right === r.text));

  const handleLeftClick = (leftText) => {
    if (matched.some(m => m.left === leftText)) return;
    setSelectedLeft(leftText);
    setWrongPair(false);
  };

  const handleRightClick = (rightText) => {
    if (!selectedLeft || matched.some(m => m.right === rightText)) return;
    const correctPair = pairs.find(p => p.left === selectedLeft && p.right === rightText);

    if (correctPair) {
      playCorrectSound();
      const newMatched = [...matched, { left: selectedLeft, right: rightText }];
      if (onChange) onChange({ matched: newMatched, mistakes });
      setSelectedLeft(null);
    } else {
      playWrongSound();
      setWrongPair(true);
      const newMistakes = mistakes + 1;
      if (onChange) onChange({ matched, mistakes: newMistakes });
      setTimeout(() => setWrongPair(false), 650);
    }
  };

  const handleReset = () => {
    setSelectedLeft(null);
    setWrongPair(false);
    if (onChange) onChange({ matched: [], mistakes: 0 });
  };

  const isCompleted = matched.length === pairs.length && pairs.length > 0;
  if (pairs.length === 0) return null;

  return (
    <div className="bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="flex flex-col sm:flex-row justify-between sm:items-end gap-2">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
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

      {matched.length > 0 && (
        <div className="space-y-1.5">
          {matched.map((m, idx) => (
            <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between px-3.5 py-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs sm:text-sm animate-fade-in">
              <span className="font-bold text-emerald-950">{m.left}</span>
              <ArrowRight className="hidden sm:inline w-4 h-4 text-emerald-500 mx-2 shrink-0" />
              <span className="font-semibold text-emerald-800 text-left sm:text-right mt-0.5 sm:mt-0">{m.right}</span>
            </div>
          ))}
        </div>
      )}

      {!isCompleted && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-1">
          <div className="space-y-2">
            {unmatchedPairs.map((p, idx) => {
              const isSelected = selectedLeft === p.left;
              return (
                <button
                  key={`left-${idx}`}
                  type="button"
                  onClick={() => handleLeftClick(p.left)}
                  className={`w-full p-3 min-h-[46px] text-left rounded-xl border font-semibold transition text-xs sm:text-sm flex items-center cursor-pointer break-words leading-snug ${
                    isSelected
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-950 ring-2 ring-indigo-500/20'
                      : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white text-slate-800'
                  }`}
                >
                  {p.left}
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            {unmatchedRightItems.map((rightObj, idx) => (
              <button
                key={`right-${idx}`}
                type="button"
                onClick={() => handleRightClick(rightObj.text)}
                className={`w-full p-3 min-h-[46px] text-left rounded-xl border font-semibold transition text-xs sm:text-sm flex items-center cursor-pointer break-words leading-snug ${
                  wrongPair && selectedLeft
                    ? 'bg-rose-50 border-rose-400 text-rose-900 animate-pulse'
                    : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white text-slate-800'
                }`}
              >
                {rightObj.text}
              </button>
            ))}
          </div>
        </div>
      )}

      {isCompleted && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold flex justify-between items-center flex-wrap gap-2">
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
            onClick={handleReset}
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
