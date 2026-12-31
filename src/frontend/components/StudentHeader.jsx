import React from 'react';
import { ArrowUpRight, BookOpen, LogOut } from 'lucide-react';
import { StudioMark } from './TeacherHeader.jsx';
import './student-design.css';

export const StudentHeader = ({ user, onLogout, onOpenDictionary, onHome }) => {
  const name = user?.name || 'Ученик';
  return (
    <header className="sd-header">
      <div className="sd-header-inner">
        <button type="button" onClick={onHome} aria-label="Главная кабинета ученика" className="sd-brand">
          <span className="sd-brand-mark" aria-hidden="true"><StudioMark/></span>
          <span className="sd-brand-text"><strong>Lesson<span aria-hidden="true">.</span>Engine</strong><small>Кабинет ученика</small></span>
        </button>
        <div className="sd-header-nav">
          {onOpenDictionary && (
            <button type="button" onClick={onOpenDictionary} aria-label="Мой словарь" title="Мой словарь" className="sd-header-dictionary">
              <BookOpen size={18} aria-hidden="true"/><span>Мой словарь</span><ArrowUpRight size={14} className="sd-header-arrow" aria-hidden="true"/>
            </button>
          )}
          <div className="sd-account">
            <div className="sd-avatar" aria-hidden="true">{name.trim().slice(0, 1).toLocaleUpperCase()}</div>
            <p className="sd-account-name" title={name}>{name}</p>
          </div>
          <button type="button" onClick={onLogout} aria-label="Выйти из кабинета" title="Выйти из кабинета" className="sd-header-logout"><LogOut size={19} aria-hidden="true"/></button>
        </div>
      </div>
    </header>
  );
};
