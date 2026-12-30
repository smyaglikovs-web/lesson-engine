import React, { useState } from 'react';
import {
  BookOpen, Users, Star, Layers, PlusCircle, Sparkles,
  LogOut, Menu, X, Crown, GraduationCap
} from 'lucide-react';

export const TeacherHeader = ({ view, setView, user, onLogout }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isMaster = Boolean(user?.isMaster || user?.role === 'admin');

  const handleNavigate = (targetView) => {
    window.history.pushState({}, '', '/teacher');
    setView(targetView);
    setMobileMenuOpen(false);
  };

  const navItems = [
    { id: 'library', label: 'Библиотека', icon: BookOpen },
    { id: 'students', label: 'Ученики', icon: Users },
    { id: 'dictionary', label: 'Словарь', icon: Star },
    { id: 'vocab', label: 'Тренажёр', icon: Layers },
    { id: 'create', label: 'Создать урок', icon: PlusCircle },
    { id: 'prompts', label: 'Запросы к ИИ', icon: Sparkles }
  ];

  return (
    <header className="bg-white/85 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 h-16 flex justify-between items-center gap-4">
        {/* BRAND */}
        <button
          type="button"
          onClick={() => handleNavigate('library')}
          className="flex items-center gap-2.5 cursor-pointer select-none text-left group"
        >
          <div className="w-9 h-9 bg-indigo-600 group-hover:bg-indigo-700 rounded-xl flex items-center justify-center text-white shadow-xs transition">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="font-extrabold text-base text-slate-900 tracking-tight block leading-tight">
              Lesson Engine
            </span>
            {isMaster ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-600 uppercase tracking-wider">
                <Crown className="w-3 h-3" />
                <span>Владелец</span>
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 font-bold block">
                {user?.name || 'Преподаватель'}
              </span>
            )}
          </div>
        </button>

        {/* DESKTOP NAV */}
        <nav className="hidden lg:flex items-center gap-1 text-xs font-bold">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 font-extrabold'
                    : item.id === 'create'
                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs ml-1'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="w-px h-5 bg-slate-200 mx-1.5" />

          <button
            type="button"
            onClick={onLogout}
            className="px-2.5 py-2 text-xs text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl font-bold cursor-pointer transition flex items-center gap-1.5"
            title="Выйти"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Выход</span>
          </button>
        </nav>

        {/* MOBILE HAMBURGER */}
        <button
          type="button"
          aria-label="Меню" aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="lg:hidden w-10 h-10 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center transition cursor-pointer"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* MOBILE DROPDOWN */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-100 bg-white px-4 py-3 space-y-1 shadow-xl animate-fade-in">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl font-bold text-xs transition flex items-center justify-between cursor-pointer ${
                  active ? 'bg-indigo-50 text-indigo-700 font-extrabold' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />}
              </button>
            );
          })}

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => { onLogout(); setMobileMenuOpen(false); }}
              className="w-full text-left px-3.5 py-2.5 rounded-xl font-bold text-xs text-rose-600 hover:bg-rose-50 transition cursor-pointer flex items-center gap-2.5"
            >
              <LogOut className="w-4 h-4" />
              <span>Выйти из кабинета</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
