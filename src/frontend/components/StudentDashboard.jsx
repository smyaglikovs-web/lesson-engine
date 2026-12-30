import React, { useState, useEffect } from 'react';
import { Star, BarChart2, Home, Radio, ArrowRight, Award, BookOpen } from 'lucide-react';
import { DictionaryView } from './DictionaryView.jsx';
import { apiFetch } from '../utils/api.js';

export const StudentDashboard = ({ onOpenLesson, onJoinRoom, onLaunchVocabTrainer }) => {
  const [tab, setTab] = useState('dashboard');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [studentName, setStudentName] = useState('');

  useEffect(() => {
    const sName = localStorage.getItem('ls_student_name') || 'Ученик';
    setStudentName(sName);

    const loadData = async () => {
      setLoading(true);
      try {
        const histData = await apiFetch(`/api/student/history?studentName=${encodeURIComponent(sName)}`);
        setHistory(Array.isArray(histData) ? histData : []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  const handleJoinByCode = (e) => {
    e.preventDefault();
    if (!roomCodeInput.trim()) return;

    let cleanId = roomCodeInput.trim();
    if (cleanId.includes('room=')) {
      try {
        const urlObj = new URL(cleanId.startsWith('http') ? cleanId : `https://${cleanId}`);
        cleanId = urlObj.searchParams.get('room') || cleanId;
      } catch {}
    }

    if (onJoinRoom) onJoinRoom(cleanId);
  };

  const graded = history.filter(h => h.total_questions > 0);
  const avgScore = graded.length
    ? Math.round(graded.reduce((acc, h) => acc + h.score / h.total_questions * 100, 0) / graded.length)
    : null;

  return (
    <div className="space-y-6 max-w-5xl mx-auto w-full min-w-0">
      {/* BENTO HERO + JOIN CLASS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2 bg-slate-900 rounded-3xl p-6 sm:p-7 text-white shadow-soft flex flex-col justify-between space-y-5 relative overflow-hidden">
          <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-indigo-600/30 blur-2xl pointer-events-none" />
          <div className="relative space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold tracking-wider bg-white/10 text-indigo-200 px-3 py-1 rounded-full">
              Личный кабинет
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight pt-1">
              С возвращением, {studentName}!
            </h1>
            <p className="text-slate-300 text-xs sm:text-sm max-w-md">
              Здесь хранятся ваши выполненные задания, оценки и персональный словарь слов.
            </p>
          </div>

          <div className="flex gap-2 flex-wrap relative">
            <button
              type="button"
              onClick={() => setTab('dictionary')}
              className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <Star className="w-3.5 h-3.5 text-amber-400" />
              <span>Мой словарь</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <BarChart2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Мои задания ({history.length})</span>
            </button>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Radio className="w-4 h-4 text-emerald-600" />
              <h3 className="font-extrabold text-slate-900 text-sm">Войти в онлайн-класс</h3>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              Вставьте код комнаты или ссылку от преподавателя:
            </p>
          </div>

          <form onSubmit={handleJoinByCode} className="space-y-2">
            <input
              type="text"
              value={roomCodeInput}
              onChange={e => setRoomCodeInput(e.target.value)}
              placeholder="Код или ссылка комнаты..."
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-600 rounded-xl text-xs font-bold text-slate-900 outline-none transition"
            />
            <button
              type="submit"
              disabled={!roomCodeInput.trim()}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-2xs transition disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <span>Присоединиться</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>

      {/* SEGMENTED TABS */}
      <div className="inline-flex gap-1 p-1 bg-white border border-slate-200 rounded-2xl shadow-2xs">
        {[
          { id: 'dashboard', label: 'Главная', icon: Home },
          { id: 'history', label: `Задания (${history.length})`, icon: BarChart2 },
          { id: 'dictionary', label: 'Словарь', icon: Star }
        ].map(t => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                active ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Сдано домашних заданий</span>
                <p className="text-3xl font-extrabold text-slate-900 mt-0.5">{history.length}</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <BookOpen className="w-5 h-5" />
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Средний балл</span>
                <p className="text-3xl font-extrabold text-emerald-600 mt-0.5">{avgScore == null ? "—" : avgScore + "%"}</p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Award className="w-5 h-5" />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold text-slate-900">Недавние задания</h3>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('history')}
                  className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>Все работы</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {loading ? (
              <div className="text-center py-8 text-slate-400 font-bold text-xs">Загрузка...</div>
            ) : history.length === 0 ? (
              <div className="bg-white p-10 rounded-3xl border border-slate-200 text-center text-xs text-slate-400 font-medium space-y-1.5">
                <BookOpen className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="font-bold text-slate-700 text-sm">У вас пока нет сданных заданий</p>
                <p>Выполните домашнее задание или пройдите урок с учителем, и результаты появятся здесь.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {history.slice(0, 4).map((hw) => {
                  const total = hw.total_questions || 1;
                  const pct = Math.round((hw.score / total) * 100);
                  return (
                    <div key={hw.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex justify-between items-center gap-3">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md">
                          {hw.lesson_level || 'B1'}
                        </span>
                        <h4 className="font-extrabold text-slate-900 text-sm mt-1">{hw.lesson_title || 'Урок'}</h4>
                        <p className="text-slate-400 text-[11px] mt-0.5">{new Date(hw.created_at).toLocaleDateString()}</p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                        pct >= 80 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}>
                        {hw.total_questions ? <>{hw.score} / {total} ({pct}%)</> : "На проверке"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-4">
          <h3 className="text-lg font-extrabold text-slate-900">Ваши сданные работы и пройденные уроки</h3>
          {history.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-xs text-slate-400">
              У вас пока нет выполненных заданий.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {history.map((hw) => {
                const total = hw.total_questions || 1;
                const pct = Math.round((hw.score / total) * 100);
                return (
                  <div key={hw.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md">
                          {hw.lesson_level || 'B1'}
                        </span>
                        <h4 className="font-extrabold text-slate-900 text-base mt-1.5">
                          {hw.lesson_title || 'Урок'}
                        </h4>
                        <p className="text-slate-400 text-[11px] mt-0.5">
                          Сдано: {new Date(hw.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <span className={`px-3 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                        pct >= 80 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}>
                        {hw.total_questions ? <>{hw.score} / {total} pts ({pct}%)</> : "На проверке"}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenLesson(hw.lesson_id)}
                      className="w-full py-2.5 bg-slate-50 hover:bg-indigo-50 text-indigo-700 font-bold rounded-xl text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>Повторить урок</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'dictionary' && (
        <DictionaryView onLaunchTrainer={onLaunchVocabTrainer} />
      )}
    </div>
  );
};
