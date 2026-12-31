import React, { useId } from 'react';
import { MessageSquare, Check } from 'lucide-react';

export const BlockOpenInput = ({ block, value, onChange }) => {
  const promptId = useId();
  const text = value?.text || '';
  const wordCount = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const charCount = text.length;

  const rawPrompt = block.prompt || 'Письменное задание:';
  const formattedPrompt = rawPrompt
    .replace(/(\d+\.\s+)/g, '\n$1')
    .replace(/^\n+/, '')
    .trim();

  return (
    <div className="pe-task pe-writing bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <MessageSquare className="w-3 h-3" />
          <span>Writing & Speaking</span>
        </span>
        <h4 id={promptId} className="font-bold text-base sm:text-[17px] text-slate-900 leading-relaxed whitespace-pre-line">
          {formattedPrompt}
        </h4>
      </div>

      <textarea
        data-pe-field="notebook" rows="4"
        aria-labelledby={promptId}
        value={text}
        onChange={(e) => onChange({ text: e.target.value })}
        placeholder={block.placeholder || 'Введите ваш ответ или заметки...'}
        className="w-full p-4 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 text-sm leading-relaxed font-sans transition bg-slate-50/60 focus:bg-white"
      />

      <div className="flex justify-between items-center text-xs text-slate-400 font-medium">
        <span>Слов: <strong className="text-slate-700">{wordCount}</strong> ({charCount} симв.)</span>
        {text && (
          <span className="text-emerald-600 font-bold inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            <span>Ответ введён</span>
          </span>
        )}
      </div>
    </div>
  );
};
