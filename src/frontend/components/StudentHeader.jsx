import React from 'react';
import { GraduationCap, Star, LogOut } from 'lucide-react';

export const StudentHeader = ({ user, onLogout, onOpenDictionary }) => {
  return (
    <header className="bg-white/85 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-40">
      <div className="max-w-6xl mx-auto px-4 h-16 flex justify-between items-center">
        <div className="flex items-center gap-2.5 select-none">
          <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-xs">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="font-extrabold text-base text-slate-900 tracking-tight block leading-tight">
              Lesson Engine
            </span>
            <span className="text-[10px] text-slate-400 font-bold block">
              {user?.name || 'Личный кабинет ученика'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenDictionary && (
            <button
              type="button"
              onClick={onOpenDictionary}
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <Star className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Мой словарь</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="px-3 py-2 border border-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-slate-600 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Выйти</span>
          </button>
        </div>
      </div>
    </header>
  );
};
