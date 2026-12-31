import { answerParts, needsReview } from '../../gradingMode.js';
import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

export const SubmissionsModal = ({ lesson, onClose }) => {
  const { toast, confirm } = useFeedback();
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedSub, setSelectedSub] = useState(null);
  const [fullLesson, setFullLesson] = useState(null);
  const [aiEvaluations, setAiEvaluations] = useState({});
  const [evaluatingBlockId, setEvaluatingBlockId] = useState(null);

  useEffect(() => {
    setLoading(true);
    apiFetch(`/api/homework/${lesson.id}`)
      .then(data => {
        setSubmissions(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));

    apiFetch(`/api/lessons/${lesson.id}`)
      .then(data => setFullLesson(data))
      .catch(() => {});
  }, [lesson.id]);

  const blockMap = useMemo(() => {
    const map = {};
    if (!fullLesson) return map;
    (fullLesson.pages || []).forEach(p => {
      (p.blocks || []).forEach(b => {
        if (b && b.id) map[b.id] = b;
      });
    });
    return map;
  }, [fullLesson]);

  const handleEvaluateOpenInput = async (key, prompt, studentText) => {
    const allow = await confirm({ title: 'Запросить отзыв ИИ?', confirmText: 'Запросить отзыв',
      message: 'Текст задания и ответ будут переданы модели, если это разрешено в настройках школы. Проверьте, что в них нет личных данных. Итоговую оценку ставит преподаватель.' });
    if (!allow) return;
    setEvaluatingBlockId(key);
    try {
      const data = await apiFetch('/api/homework/evaluate-open-input', {
        method: 'POST', timeoutMs: 65000,
        body: JSON.stringify({
          prompt: prompt || 'Answer the open question:',
          studentText: studentText || '',
          level: lesson.level || 'B1', allowHostedReview: true
        })
      });
      setAiEvaluations(prev => ({ ...prev, [key]: data }));
      if (data?.status === 'reviewed') toast.success('Отзыв ИИ готов');
    } catch (e) {
      toast.error(e.message || 'Ошибка AI оценки');
    } finally {
      setEvaluatingBlockId(null);
    }
  };

  const renderAnswerCard = (blockId, val, idx, breakdown = {}) => {
    const block = blockMap[blockId] || {};
    const blockBreakdown = breakdown[blockId];
    const isOpenInput = (typeof val === 'object' && val?.text !== undefined) || block.type === 'open_input';
    const isMultipleChoice = (typeof val === 'object' && val?.selected !== undefined) || block.type === 'multiple_choice';

    if (needsReview(block)) {
      const answer = block.type === 'multiple_choice'
        ? block.options?.[val?.selected]
        : block.text.split('\n').filter(line => line.trim()).map((line, i) =>
            answerParts(line,block).map((part, j) => j % 2 ? '【' + ((val?.userAnswers ?? val?.selections)?.[i+'_'+j] || '…') + '】' : part).join('')
          ).join('\n');
      return <div key={idx} className="rounded-xl bg-slate-50 p-4 space-y-2 break-words">
        <p className="text-xs text-indigo-700 font-semibold">Проверяет преподаватель</p>
        <strong>{block.question || block.instruction}</strong>
        <p className="whitespace-pre-wrap">{answer?.text || String(answer ?? 'Без ответа')}</p>
      </div>;
    }

    if (isOpenInput) {
      const studentText = typeof val === 'object' ? (val.text || '') : String(val);
      const promptText = block.prompt || 'Письменное задание:';
      const key = JSON.stringify([lesson.id, selectedSub.id, blockId]);
      const aiEval = aiEvaluations[key];

      return (
        <div key={idx} className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 shadow-2xs">
          <div className="flex justify-between items-start gap-2">
            <div>
              <span className="text-[10px] font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md uppercase tracking-wider">
                📝 Письменный ответ
              </span>
              <h5 className="font-extrabold text-slate-800 text-sm mt-1 leading-snug">{promptText}</h5>
            </div>
            <button
              type="button"
              disabled={!!evaluatingBlockId || !studentText.trim()}
              onClick={() => handleEvaluateOpenInput(key, promptText, studentText)}
              className="px-3 py-1.5 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white font-extrabold rounded-xl text-xs shadow-xs hover:opacity-95 transition cursor-pointer disabled:opacity-40 shrink-0"
            >
              {evaluatingBlockId === key ? 'ИИ читает…' : 'Отзыв ИИ'}
            </button>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-slate-800 text-xs font-medium leading-relaxed whitespace-pre-wrap">
            "{studentText || 'Ответ отсутствует'}"
          </div>

          {aiEval?.status === 'manual_review' && (
            <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{aiEval.feedback}</p>
          )}
          {aiEval?.status === 'reviewed' && (
            <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2.5 animate-fade-in">
              <span className="text-xs font-extrabold text-purple-950 uppercase tracking-wider block">
                Мнение ИИ: {aiEval.rubricScore} / {aiEval.maxRubric} ({aiEval.cefrEstimate})
              </span>
              <p className="text-xs text-purple-900 font-medium leading-relaxed">{aiEval.feedback}</p>
              {aiEval.corrections?.length > 0 && (
                <div className="space-y-1 pt-1">
                  <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">Исправления:</span>
                  {aiEval.corrections.map((corr, ci) => (
                    <p key={ci} className="text-xs text-slate-800 font-mono">&bull; {corr}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    if (isMultipleChoice) {
      const selectedIdx = Number(val?.selected);
      const rawOptions = block.options || ['Option A', 'Option B'];
      const options = rawOptions.map(opt => typeof opt === 'object' && opt !== null ? (opt.text || opt.option || JSON.stringify(opt)) : String(opt));

      const studentChosenText = options[selectedIdx] || `Вариант #${selectedIdx + 1}`;
      const correctIdx = typeof block.correct === 'number' ? block.correct : 0;
      const correctText = options[correctIdx] || `Вариант #${correctIdx + 1}`;
      const isCorrect = blockBreakdown ? Boolean(blockBreakdown.isFullyCorrect) : (selectedIdx === correctIdx);

      return (
        <div key={idx} className="p-4 sm:p-5 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-2xs">
          <div className="flex justify-between items-start gap-2">
            <div className="space-y-1">
              <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                Вопрос #{idx + 1} &bull; Multiple Choice
              </span>
              <h5 className="font-extrabold text-slate-900 text-sm leading-snug">
                {block.question || 'Выберите правильный ответ:'}
              </h5>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
              isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
            }`}>
              {isCorrect ? '✓ Верно (+1 pt)' : '❌ Неверно (0/1 pt)'}
            </span>
          </div>

          <div className="space-y-1.5 pt-1 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-bold">Ответ ученика:</span>
              <span className={`font-extrabold px-2 py-0.5 rounded-md ${
                isCorrect ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' : 'bg-rose-50 text-rose-900 border border-rose-200'
              }`}>
                {studentChosenText}
              </span>
            </div>

            {!isCorrect && (
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-slate-500 font-bold">Правильный ответ:</span>
                <span className="font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  {correctText}
                </span>
              </div>
            )}
          </div>
        </div>
      );
    }

    const isFullyCorrect = blockBreakdown ? Boolean(blockBreakdown.isFullyCorrect) : false;
    const earnedPts = blockBreakdown ? blockBreakdown.earned : 0;
    const maxPts=blockBreakdown?.max??0;

    let summaryText = '';
    if (val?.userAnswers) {
      summaryText = Object.values(val.userAnswers).join(', ');
    } else if (val?.placedSlots) {
      summaryText = Object.values(val.placedSlots).map(s => s?.text).filter(Boolean).join(', ');
    } else if (val?.matched) {
      summaryText = val.matched.map(m => `${m.left} ➔ ${m.right}`).join('; ');
    } else if (val?.sentenceAnswers) {
      summaryText = Object.values(val.sentenceAnswers).map(s => s?.selectedWordObjects?.map(w => w.text).join(' ')).filter(Boolean).join(' | ');
    } else if (typeof val === 'string') {
      summaryText = val;
    } else {
      summaryText = JSON.stringify(val);
    }

    return (
      <div key={idx} className="p-4 sm:p-5 bg-white border border-slate-200 rounded-2xl space-y-2.5 shadow-2xs">
        <div className="flex justify-between items-start gap-2">
          <div>
            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
              Задание #{idx + 1} &bull; {block.type?.replace(/_/g, ' ') || 'Практика'}
            </span>
            <h5 className="font-extrabold text-slate-900 text-sm leading-snug">
              {block.instruction || block.title || 'Интерактивное упражнение'}
            </h5>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
            isFullyCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
          }`}>
            {maxPts>0?`${earnedPts} / ${maxPts} pts`:val?.manualAnswers?'Без оценивания':'Нет детализации'}
          </span>
        </div>

        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800">
          <span className="text-slate-400 font-bold block mb-1 text-[10px] uppercase tracking-wider">Ответы ученика:</span>
          <p className="font-semibold text-slate-900">{summaryText || 'Пусто'}</p>
          {val?.manualAnswers&&Object.keys(val.manualAnswers).length>0&&<div className="mt-2 border-t border-slate-200 pt-2"><strong>Пропуски без ключей · проверяет преподаватель</strong><ul className="list-disc pl-5">{Object.entries(val.manualAnswers).map(([key,text])=><li key={key}>{Number(key)+1}. {String(text||'Пусто')}</li>)}</ul></div>}
        </div>
      </div>
    );
  };

  let parsedAnswers = {};
  let breakdownData = {};
  if (selectedSub) {
    try {
      const raw = typeof selectedSub.answers === 'string' ? JSON.parse(selectedSub.answers) : selectedSub.answers;
      if (raw?.userAnswers) {
        parsedAnswers = raw.userAnswers;
        breakdownData = raw.breakdown || {};
      } else {
        parsedAnswers = raw || {};
      }
    } catch {}
  }

  return (
    <div onClick={onClose} className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-8 max-h-[88vh] overflow-y-auto shadow-2xl border border-slate-100 space-y-5 animate-slide-up"
      >
        <div className="flex justify-between items-start pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Результаты ДЗ: {lesson.title}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Автоматическая проверка тестов и AI-разбор ответов
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 text-sm font-bold flex items-center justify-center cursor-pointer transition"
          >
            ✕
          </button>
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-400 font-medium">Загрузка данных из базы...</div>
        ) : submissions.length === 0 ? (
          <div className="text-center py-12 text-slate-400 font-semibold bg-slate-50 rounded-2xl border border-slate-200 p-8 space-y-2">
            <span className="text-3xl block mb-2">📋</span>
            <p>Пока никто из учеников не сдал это домашнее задание.</p>
          </div>
        ) : selectedSub ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setSelectedSub(null)}
              className="text-xs text-indigo-600 font-extrabold hover:underline cursor-pointer flex items-center gap-1"
            >
              ← Назад к списку учеников
            </button>

            <div className="bg-indigo-50/80 p-4 sm:p-5 rounded-2xl border border-indigo-100 flex justify-between items-center gap-3">
              <div>
                <h4 className="font-extrabold text-slate-900 text-base sm:text-lg">{selectedSub.student_name}</h4>
                <p className="text-xs text-slate-500">{new Date(selectedSub.created_at).toLocaleString()}</p>
              </div>
              <span className="px-3.5 py-1.5 bg-indigo-600 text-white font-extrabold text-xs sm:text-sm rounded-full shadow-2xs shrink-0">
                {selectedSub.total_questions ? <>Балл: {selectedSub.score} / {selectedSub.total_questions} pts ({Math.round((selectedSub.score / (selectedSub.total_questions || 1)) * 100)}%)</> : "На проверке"}
              </span>
            </div>

            <div className="space-y-3.5">
              {Object.entries(parsedAnswers).map(([blockId, val], idx) =>
                renderAnswerCard(blockId, val, idx, breakdownData)
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {submissions.map(sub => {
              const pct = Math.round((sub.score / (sub.total_questions || 1)) * 100);
              return (
                <div key={sub.id} className="p-4 border border-slate-200 rounded-2xl flex justify-between items-center hover:bg-slate-50 transition gap-2">
                  <div>
                    <h4 className="font-extrabold text-slate-800 text-sm sm:text-base">{sub.student_name}</h4>
                    <p className="text-xs text-slate-400">{new Date(sub.created_at).toLocaleString()}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`px-2.5 sm:px-3 py-1 font-extrabold text-xs rounded-full ${
                      pct >= 80 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {sub.total_questions ? <>{sub.score} / {sub.total_questions} pts ({pct}%)</> : "На проверке"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedSub(sub)}
                      className="px-3 sm:px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-extrabold text-xs rounded-xl transition cursor-pointer"
                    >
                      Просмотр ➔
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
