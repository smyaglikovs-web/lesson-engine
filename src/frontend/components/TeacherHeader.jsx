import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Crown, Layers, LogOut, Menu, Plus, Sparkles, Star, Users, X } from 'lucide-react';

const navGroups = [
  { title: 'Рабочая студия', items: [
    { id: 'library', label: 'Библиотека', icon: BookOpen },
    { id: 'students', label: 'Мои ученики', icon: Users },
  ] },
  { title: 'Инструменты', items: [
    { id: 'dictionary', label: 'Словарь', icon: Star },
    { id: 'vocab', label: 'Тренажёр', icon: Layers },
    { id: 'prompts', label: 'Запросы к ИИ', icon: Sparkles },
  ] },
];

export function StudioMark() {
  return <svg className="studio-mark" width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
    {/* A hand-cut paper label, not a copied brand asset. */}
    <path d="M5 6 39 3 42 39 6 42 3 33 4 22 2 14Z" fill="#171B30"/>
    <path d="M4 3 38 1 40 36 6 39 2 30 3 20 1 10Z" fill="#FFE147" stroke="#171B30" strokeWidth="1.25" strokeLinejoin="round"/>
    <path d="M9 14C9 10.7 11.7 8 15 8H25C29.4 8 33 11.6 33 16V22C33 26.4 29.4 30 25 30H17L9 35V14Z" fill="#2338DB"/>
    <path d="M16 19H26M16 14H23M16 24H21" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"/>
    <path d="m33 3 1.8 4 4.2 1.7-4.2 1.3L33 14l-1.6-4-4.4-1.4 4.4-1.7Z" fill="#FF543F" stroke="#171B30" strokeWidth=".7"/>
  </svg>;
}

export const TeacherHeader = ({ view, setView, user, onLogout }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const trigger = useRef(null);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const escape = e => {
      if (e.key === 'Escape') { setMobileMenuOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [mobileMenuOpen]);

  const isMaster = Boolean(user?.isMaster || user?.role === 'admin');
  const profileName = user?.name || 'Преподаватель';
  const handleNavigate = targetView => {
    window.history.pushState({}, '', '/teacher');
    setView(targetView);
    setMobileMenuOpen(false);
    // The mobile disclosure disappears on navigation. Don't strand keyboard
    // focus on its hidden button or leave the next page scrolled below its heading.
    if (targetView !== view) {
      requestAnimationFrame(() => {
        const main = document.getElementById('lesson-content');
        main?.focus({ preventScroll: true });
        main?.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    } else if (mobileMenuOpen) {
      trigger.current?.focus();
    }
  };

  const brand = <button type="button" className="rail-brand" onClick={() => handleNavigate('library')} aria-label="Lesson Engine, библиотека">
    <StudioMark/><span><strong>Lesson<span className="brand-dot">.</span><br/>Engine</strong><small>language studio</small></span>
  </button>;

  const links = <>{navGroups.map(group => <section key={group.title} className="rail-group">
    <p>{group.title}</p>
    {group.items.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => handleNavigate(id)} className="rail-link">
      <Icon aria-hidden="true" size={20} strokeWidth={2}/><span>{label}</span>{view === id && <span className="rail-current" aria-hidden="true"/>}
    </button>)}
  </section>)}</>;

  const create = <button type="button" aria-current={view === 'create' ? 'page' : undefined} onClick={() => handleNavigate('create')} className="rail-create">
    <Plus size={20} aria-hidden="true"/><span>Создать урок</span><ArrowUpRight size={17} aria-hidden="true"/>
  </button>;

  const profile = <div className="rail-profile">
    <div><span className="rail-avatar" aria-hidden="true">{Array.from(profileName)[0]?.toUpperCase() || 'П'}</span>
      <span className="min-w-0"><strong>{profileName}</strong><small>{isMaster ? <><Crown size={12}/> Владелец</> : 'Преподаватель'}</small></span>
    </div>
    <button type="button" className="rail-link rail-logout" onClick={() => { setMobileMenuOpen(false); onLogout(); }}><LogOut size={18}/><span>Выйти</span></button>
  </div>;

  return <header className="teacher-chrome">
    <div className="teacher-mobile-bar">{brand}<span className="teacher-mobile-caption">Студия преподавателя</span><button ref={trigger} type="button" aria-label={mobileMenuOpen ? 'Закрыть меню' : 'Открыть меню'} aria-controls="teacher-mobile-navigation" aria-expanded={mobileMenuOpen} className="teacher-mobile-menu" onClick={() => setMobileMenuOpen(open => !open)}>{mobileMenuOpen ? <X size={25}/> : <Menu size={25}/>}</button></div>
    <div className="teacher-desktop-brand">{brand}</div>
    <nav id="teacher-mobile-navigation" className="teacher-navigation" data-open={mobileMenuOpen} aria-label="Разделы преподавателя">
      {create}
      {links}
      {profile}
    </nav>
  </header>;
};
