import { parseWordBankText } from '../../wordBank.js';
import { bankLabel } from '../utils/grading.js';
import { lessonOrder } from '../utils/lessonOrder.js';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { normalizeBlockType } from '../../lessonInput.js';
import { getAuthHeaders } from '../utils/api.js';
import { makePrintQr } from '../utils/printQr.js';

function PrintQrCode({ value, minSize }) {
  const code = useMemo(() => makePrintQr(value, window.location.origin), [value]);
  if (!code) return <span className="text-[10px] text-slate-500 break-words">QR-код недоступен для этой ссылки</span>;
  return <svg className="mx-auto" style={{width: `${Math.max(minSize, code.size * 2)}px`, height: 'auto', maxWidth: '100%'}} viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label="QR-код ссылки" shapeRendering="crispEdges">
    <rect width={code.size} height={code.size} fill="#fff"/>
    <path d={code.path} fill="#000"/>
  </svg>;
}


function seededShuffle(arr) {
  const res = [...arr];
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
}

export const PrintWorksheetModal = ({ lesson, onClose }) => {
  const [fullLesson, setFullLesson] = useState(lesson?.pages ? lesson : null);
  const [loading, setLoading] = useState(!lesson?.pages);
  const [includeQrCodes, setIncludeQrCodes] = useState(true);
  const [includeTeacherNotes, setIncludeTeacherNotes] = useState(false);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const root = dialogRef.current;
    const previousFocus = document.activeElement;
    closeRef.current?.focus();
    const keydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCloseRef.current(); return; }
      if (event.key !== 'Tab' || !root) return;
      const items = [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')].filter(el => el.getClientRects().length);
      if (!items.length) return;
      const first=items[0], last=items[items.length-1];
      if (!root.contains(document.activeElement) || (event.shiftKey && document.activeElement===first) || (!event.shiftKey && document.activeElement===last)) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && previousFocus.getClientRects().length) previousFocus.focus({preventScroll:true});
    };
  }, []);

  useEffect(() => {
    if (!lesson?.pages && lesson?.id) {
      setLoading(true);
      fetch(`/api/lessons/${lesson.id}`, { headers: getAuthHeaders() })
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data) setFullLesson(data);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }
  }, [lesson]);

  const activeLesson = fullLesson || lesson || {};
  const pages = activeLesson.pages || [{ blocks: [] }];
  const allBlocks = useMemo(() => pages.flatMap(p => p.blocks || []), [pages]);

  // Pre-compute deterministic shuffles once per lesson so toggling QR/Notes checkboxes never reshuffles the sheet
  const shuffledLookups = useMemo(() => {
    const map = {};
    allBlocks.forEach((block, idx) => {
      const type = normalizeBlockType(block.type);
      if (type === 'matching' && Array.isArray(block.pairs)) {
        map[idx] = seededShuffle(block.pairs.map(p => p.right));
      } else if (type === 'sentence_reorder') {
        const sentences = Array.isArray(block.sentences) && block.sentences.length > 0
          ? block.sentences
          : (block.sentence ? [block.sentence] : []);
        map[idx] = sentences.map(sent => seededShuffle(String(sent).split(/\s+/)));
      }
    });
    return map;
  }, [activeLesson.id, allBlocks.length]);

  const handlePrint = () => window.print();

  const renderPrintBlock = (block, idx) => {
    const type = normalizeBlockType(block.type);

    if (type === 'heading') {
      return (
        <div key={idx} className="print-card border-b-2 border-slate-900 pb-1 mt-6 mb-3">
          <h3 className="text-xl font-extrabold text-slate-900 uppercase tracking-tight">{block.text}</h3>
        </div>
      );
    }

    if (type === 'text') {
      return (
        <div key={idx} className="print-card my-4 text-slate-800 text-sm leading-relaxed font-serif whitespace-pre-line bg-slate-50 p-4 rounded-xl border border-slate-300">
          {block.text}
        </div>
      );
    }

    if (type === 'flashcards') {
      const cards = Array.isArray(block.cards) ? block.cards : [];
      if (cards.length === 0) return null;

      return (
        <div key={idx} className="print-card my-5 border border-slate-300 rounded-xl overflow-hidden">
          <div className="bg-slate-100 px-3 py-2 border-b border-slate-300 font-extrabold text-xs text-slate-900 uppercase">
            🎴 {block.title || 'Key Target Vocabulary'}
          </div>
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                <th className="p-2.5 w-1/4 border-r border-slate-200">Word / Term</th>
                <th className="p-2.5 w-1/3 border-r border-slate-200">Translation / Definition</th>
                <th className="p-2.5">Context Example Sentence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {cards.map((c, ci) => (
                <tr key={ci}>
                  <td className="p-2.5 font-bold text-slate-900 border-r border-slate-200">{c.front || c.word}</td>
                  <td className="p-2.5 text-slate-700 border-r border-slate-200">{c.back || c.translation}</td>
                  <td className="p-2.5 text-slate-600 italic">"{c.example || ''}"</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (type === 'multiple_choice') {
      const options = Array.isArray(block.options)
        ? block.options.map(o => typeof o === 'object' && o !== null ? (o.text || o.option || JSON.stringify(o)) : String(o))
        : ['Option A', 'Option B'];

      return (
        <div key={idx} className="print-card my-4 p-3.5 border border-slate-300 rounded-xl">
          <p className="font-bold text-sm text-slate-900 mb-2">
            <span className="text-slate-500 mr-1.5 font-mono">Q:</span>
            {block.question || 'Choose the correct answer:'}
          </p>
          <div className="space-y-1.5 pl-4">
            {options.map((opt, oi) => (
              <div key={oi} className="flex items-center gap-2 text-xs text-slate-800">
                <span className="w-4 h-4 rounded-full border border-slate-400 inline-block shrink-0 text-[10px] font-bold text-center leading-3.5">
                  {String.fromCharCode(65 + oi)}
                </span>
                <span>{opt}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (type === 'gap_fill') {
      const rawText = block.text || '';
      const lines = rawText.split('\n').filter(l => l.trim().length > 0);

      return (
        <div key={idx} className="print-card my-5 p-4 border border-slate-300 rounded-xl space-y-2">
          <p className="font-extrabold text-xs text-slate-900 uppercase">
            ✏️ {block.instruction || 'Fill the missing words in the blanks:'}
          </p>
          <div className="space-y-2 text-xs sm:text-sm font-serif leading-loose">
            {lines.map((line, li) => {
              const parts = line.split(/\[(.*?)\]/);
              return (
                <div key={li} className="py-1">
                  {parts.map((seg, si) => {
                    if (si % 2 === 1) {
                      return <span key={si} className="inline-block border-b-2 border-slate-900 min-w-[120px] mx-1 text-center font-mono font-bold text-transparent select-none">&nbsp;</span>;
                    }
                    return <span key={si}>{seg}</span>;
                  })}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (type === 'gap_fill_bank') {
      const {segments,keys,manualCount}=parseWordBankText(block.text||'');
      const distractors=Array.isArray(block.distractors)?block.distractors.map(String).map(s=>s.trim()).filter(s=>s&&!/^[-_.?\s]+$/.test(s)):[];
      const allWordPool=lessonOrder([...keys.map(k=>bankLabel(k.answer)),...distractors],block.id);

      return (
        <div key={idx} className="print-card my-5 p-4 border border-slate-300 rounded-xl space-y-3">
          <p className="font-extrabold text-xs text-slate-900 uppercase">
            🧩 {block.instruction || 'Fill the gaps using words from the bank:'}
          </p>
          {keys.length>0&&<div className="p-2.5 bg-slate-100 border border-slate-300 rounded-lg flex flex-wrap gap-2 text-xs font-bold font-mono">
            {allWordPool.map((w, wi) => (
              <span key={wi} className="px-2.5 py-0.5 bg-white border border-slate-300 rounded-md">{w}</span>
            ))}
          </div>}
          <div className="text-xs sm:text-sm font-serif leading-loose pt-1">
            {manualCount>0&&<p>Некоторые пропуски без ключей: заполните их самостоятельно для проверки учителем.</p>}
            {segments.map((seg,si)=>seg.kind==='text'?<span key={si}>{seg.text}</span>:<span key={si} className="inline-block border-b-2 border-slate-900 min-w-[110px] mx-1 text-center text-transparent select-none">&nbsp;</span>)}
          </div>
        </div>
      );
    }

    if (type === 'matching') {
      const pairs = Array.isArray(block.pairs) ? block.pairs : [];
      if (pairs.length === 0) return null;
      const shuffledRights = shuffledLookups[idx] || pairs.map(p => p.right);

      return (
        <div key={idx} className="print-card my-5 p-4 border border-slate-300 rounded-xl space-y-3">
          <p className="font-extrabold text-xs text-slate-900 uppercase">
            🔗 {block.instruction || 'Match the words on the left with definitions on the right:'}
          </p>
          <div className="grid grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              {pairs.map((p, pi) => (
                <div key={pi} className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between font-bold text-slate-800">
                  <span>{pi + 1}. {p.left}</span>
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-slate-700 inline-block" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {shuffledRights.map((rText, ri) => (
                <div key={ri} className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between font-medium text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-slate-700 inline-block mr-2" />
                  <span className="flex-1 text-right">{rText}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (type === 'sentence_reorder') {
      const sentences = Array.isArray(block.sentences) && block.sentences.length > 0
        ? block.sentences
        : (block.sentence ? [block.sentence] : []);
      const shuffledSets = shuffledLookups[idx] || sentences.map(s => s.split(/\s+/));

      return (
        <div key={idx} className="print-card my-5 p-4 border border-slate-300 rounded-xl space-y-3">
          <p className="font-extrabold text-xs text-slate-900 uppercase">
            🔤 {block.instruction || 'Put the words in order to form correct sentences:'}
          </p>
          <div className="space-y-4 text-xs">
            {shuffledSets.map((shuffledWords, si) => (
              <div key={si} className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5 font-bold font-mono">
                  <span className="text-slate-400 font-sans mr-1">{si + 1}.</span>
                  {shuffledWords.map((w, wi) => (
                    <span key={wi} className="px-2 py-0.5 bg-slate-100 border border-slate-300 rounded-md">{w}</span>
                  ))}
                </div>
                <div className="border-b border-slate-800 pt-3 pb-0.5 text-slate-400 italic">
                  ✍️ ____________________________________________________________________________________
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (type === 'video' || type === 'audio') {
      const mediaUrl = block.url || '';
      const showQr = Boolean(mediaUrl && includeQrCodes);

      return (
        <div key={idx} className="print-card my-5 p-4 border-2 border-dashed border-slate-300 rounded-2xl flex flex-col sm:flex-row sm:flex-wrap justify-between items-start gap-4">
          <div className="flex-1 space-y-1.5">
            <span className="text-[10px] font-extrabold uppercase text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
              {type === 'video' ? '🎥 Video Transcript' : '🎙️ Audio / Podcast Script'}
            </span>
            <h4 className="font-bold text-sm text-slate-900">{block.title || 'Media Presentation'}</h4>
            {block.transcript ? (
              <p className="text-xs font-serif text-slate-700 leading-relaxed whitespace-pre-line bg-slate-50 p-3 rounded-xl border border-slate-200">
                "{block.transcript}"
              </p>
            ) : (
              <p className="text-xs italic text-slate-400">{showQr ? 'Scan the QR code on your phone to play the media.' : 'Media link not included in this worksheet.'}</p>
            )}
          </div>

          {showQr && (
            <div className="text-center p-2 bg-white border border-slate-300 rounded-xl shrink-0 max-w-full self-center sm:self-start">
              <PrintQrCode value={mediaUrl} minSize={96}/>
              <span className="text-[9px] font-bold text-slate-500 uppercase block mt-1">📱 Сканировать</span>
            </div>
          )}
        </div>
      );
    }

    if (type === 'link') {
      const showQr = Boolean(block.url && includeQrCodes);

      return (
        <div key={idx} className="print-card my-4 p-3.5 border border-slate-300 rounded-xl flex flex-wrap justify-between items-center gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-500">🔗 Reference Material:</span>
            <h5 className="font-bold text-xs text-slate-900">{block.title || 'Online Article'}</h5>
            <p className="text-[11px] text-slate-600">{block.description || ''}</p>
          </div>
          {showQr && (
            <div className="text-center p-1.5 bg-white border border-slate-200 rounded-lg shrink-0 max-w-full">
              <PrintQrCode value={block.url} minSize={64}/>
            </div>
          )}
        </div>
      );
    }

    if (type === 'open_input') {
      return (
        <div key={idx} className="print-card my-5 p-4 border border-slate-300 rounded-xl space-y-2">
          <p className="font-bold text-xs text-slate-900 whitespace-pre-line">
            📝 {block.prompt || 'Writing / Discussion Prompt:'}
          </p>
          <div className="space-y-3 pt-2 text-slate-300 font-mono">
            <div className="border-b border-slate-400 h-6" />
            <div className="border-b border-slate-400 h-6" />
            <div className="border-b border-slate-400 h-6" />
            <div className="border-b border-slate-400 h-6" />
          </div>
        </div>
      );
    }

    if (type === 'grammar_card') {
      return (
        <div key={idx} className="print-card my-4 p-4 border-2 border-indigo-200 bg-indigo-50/40 rounded-xl space-y-2">
          <span className="text-[10px] font-extrabold uppercase text-indigo-800 bg-indigo-100 px-2 py-0.5 rounded">
            📘 Grammar Focus: {block.title}
          </span>
          {block.formula && (
            <div className="p-2 bg-white border border-indigo-200 rounded-lg font-mono text-xs font-bold text-indigo-950">
              Formula: {block.formula}
            </div>
          )}
          {block.explanation && <p className="text-xs text-slate-800">{block.explanation}</p>}
        </div>
      );
    }

    if (type === 'teacher_notes' && includeTeacherNotes) {
      return (
        <div key={idx} className="print-card my-4 p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950">
          <strong>👨‍🏫 Teacher Note / Aim:</strong> {block.aim || ''} &bull; {block.speech || ''}
        </div>
      );
    }

    return null;
  };

  // Put the worksheet beside, rather than inside, the application root.
  // During printing we can then remove the hidden library from document flow
  // altogether instead of producing blank sheets for its off-screen height.
  return createPortal(
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 15mm 12mm 15mm 12mm;
          }
          html, body {
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          body > :not(#print-worksheet-wrapper) {
            display: none !important;
          }
          #print-worksheet-wrapper {
            position: static !important;
            inset: auto !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            box-shadow: none !important;
            border: none !important;
            overflow: visible !important;
            display: block !important;
            max-height: none !important;
          }
          .print-modal-container {
            display: block !important;
            max-width: none !important;
            max-height: none !important;
            height: auto !important;
            overflow: visible !important;
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
          }
          .print-worksheet-content {
            display: block !important;
            height: auto !important;
            overflow: visible !important;
          }
          .print-hide {
            display: none !important;
          }
          .print-card {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .print-worksheet-blocks {
            display: contents !important;
          }
          .print-worksheet-blocks > .print-card:last-child {
            break-after: avoid-page !important;
            page-break-after: avoid !important;
          }
          .print-worksheet-footer {
            margin-top: 6px !important;
            padding-top: 4px !important;
            break-before: avoid-page !important;
            page-break-before: avoid !important;
          }
        }
      `}</style>

      <div
        id="print-worksheet-wrapper"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-worksheet-title"
        className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      >
        <div className="print-modal-container bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
          <div className="print-hide bg-slate-50 px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <h3 id="print-worksheet-title" className="text-base sm:text-lg font-extrabold text-slate-900">
                🖨️ Печать / Сохранить рабочий лист (PDF)
              </h3>
              <p className="text-xs text-slate-500">
                Автоматическая адаптация для печати на бумаге A4. QR-коды создаются на устройстве.
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeQrCodes}
                  onChange={e => setIncludeQrCodes(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>QR-коды</span>
              </label>

              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTeacherNotes}
                  onChange={e => setIncludeTeacherNotes(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>Заметки учителя</span>
              </label>

              <button
                type="button"
                onClick={handlePrint}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl text-xs shadow-md transition cursor-pointer flex items-center gap-1.5"
              >
                <span>🖨️</span>
                <span>Распечатать / Сохранить</span>
              </button>

              <button
                type="button"
                ref={closeRef}
                aria-label="Закрыть рабочий лист"
                onClick={onClose}
                className="w-8 h-8 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold flex items-center justify-center text-xs cursor-pointer transition"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="print-worksheet-content p-6 sm:p-10 overflow-y-auto flex-1 bg-white text-slate-900">
            <div className="print-card border-b-2 border-slate-900 pb-4 mb-6">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                    Level {activeLesson.level || 'B1'} &bull; English Worksheet
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                    {activeLesson.title || 'English Practice Lesson'}
                  </h1>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-2 text-xs font-bold text-slate-700">
                <div>
                  <span>Student Name:</span>
                  <span className="border-b border-slate-700 inline-block w-32 ml-1" />
                </div>
                <div>
                  <span>Date:</span>
                  <span className="border-b border-slate-700 inline-block w-24 ml-1" />
                </div>
                <div>
                  <span>Score:</span>
                  <span className="border-b border-slate-700 inline-block w-16 ml-1" />
                  <span>/ ______</span>
                </div>
              </div>
            </div>

            {loading ? (
              <div className="text-center py-12 text-slate-400 font-bold">Подготовка рабочего листа...</div>
            ) : (
              <div className="print-worksheet-blocks space-y-4">
                {allBlocks.map((b, idx) => renderPrintBlock(b, idx))}
              </div>
            )}

            <div className="print-card print-worksheet-footer mt-10 pt-4 border-t border-slate-300 text-center text-[10px] text-slate-400 font-mono">
              {activeLesson.title} &bull; Generated with Lesson Engine
            </div>
          </div>
        </div>
      </div>
    </>, document.body
  );
};
