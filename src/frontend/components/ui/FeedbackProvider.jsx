import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';

const FeedbackContext = createContext(null);

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    return {
      toast: {
        success: (msg) => console.log(msg),
        error: (msg) => console.error(msg),
        info: (msg) => console.log(msg),
      },
      confirm: async ({ message }) => window.confirm(message),
      prompt: async ({ message, defaultValue = '' }) => window.prompt(message, defaultValue),
    };
  }
  return ctx;
}

export const FeedbackProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [promptInput, setPromptInput] = useState('');
  const dialogRef = useRef(null);

  const removeToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const pushToast = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts(prev => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => removeToast(id), 3600);
  }, [removeToast]);

  // Memoized so consumers in useEffect/useCallback never re-trigger when a toast opens
  const toast = useMemo(() => ({
    success: (msg) => pushToast('success', msg),
    error: (msg) => pushToast('error', msg),
    info: (msg) => pushToast('info', msg),
  }), [pushToast]);

  const confirm = useCallback(({
    title = 'Подтверждение',
    message = 'Вы уверены?',
    confirmText = 'Продолжить',
    cancelText = 'Отмена',
    danger = false
  }) => {
    return new Promise((resolve) => {
      setDialog({
        kind: 'confirm',
        title,
        message,
        confirmText,
        cancelText,
        danger,
        resolve
      });
    });
  }, []);

  const prompt = useCallback(({
    title = 'Введите значение',
    message = '',
    placeholder = '',
    defaultValue = '',
    confirmText = 'Сохранить',
    cancelText = 'Отмена'
  }) => {
    setPromptInput(defaultValue);
    return new Promise((resolve) => {
      setDialog({
        kind: 'prompt',
        title,
        message,
        placeholder,
        confirmText,
        cancelText,
        resolve
      });
    });
  }, []);

  const closeDialog = (result) => {
    if (dialog?.resolve) dialog.resolve(result);
    setDialog(null);
    setPromptInput('');
  };

  useEffect(() => {
    if (!dialog || !dialogRef.current) return;
    const root = dialogRef.current;
    const previousFocus = document.activeElement;
    const tabbable = () => [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter(el => el.getClientRects().length > 0);
    // In a destructive confirmation, the safe/cancel action is the default.
    // Enter after opening a delete dialog must not accidentally confirm it.
    const initial = root.querySelector('[data-dialog-initial]') || tabbable()[0] || root;
    initial.focus();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeDialog(dialog.kind === 'confirm' ? false : null);
      } else if (e.key === 'Tab') {
        const items = tabbable();
        if (!items.length) {
          e.preventDefault(); root.focus(); return;
        }
        const first = items[0], last = items[items.length - 1];
        if (!root.contains(document.activeElement) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && previousFocus.getClientRects().length) previousFocus.focus({ preventScroll: true });
    };
  }, [dialog]);

  const contextValue = useMemo(() => ({ toast, confirm, prompt }), [toast, confirm, prompt]);

  return (
    <FeedbackContext.Provider value={contextValue}>
      {children}

      {/* TOAST STACK */}
      <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map(t => {
          const styles = {
            success: 'bg-slate-900 text-white border-emerald-500/40',
            error: 'bg-rose-600 text-white border-rose-400/40',
            info: 'bg-white text-slate-900 border-slate-200 shadow-soft'
          }[t.type] || 'bg-slate-900 text-white';

          const icon = t.type === 'success' ? '✓' : t.type === 'error' ? '⚠️' : 'ℹ️';

          return (
            <div
              key={t.id}
              role={t.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto animate-slide-up rounded-2xl border px-4 py-3 shadow-xl flex items-center justify-between gap-3 text-xs font-bold ${styles}`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[11px] ${
                  t.type === 'success' ? 'bg-emerald-500 text-white' :
                  t.type === 'error' ? 'bg-white/20 text-white' : 'bg-indigo-50 text-indigo-600'
                }`}>
                  {icon}
                </span>
                <span className="leading-snug break-words">{t.message}</span>
              </div>
              <button
                type="button"
                aria-label="Закрыть уведомление"
                onClick={() => removeToast(t.id)}
                className="opacity-60 hover:opacity-100 text-xs px-1 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {/* CONFIRM / PROMPT DIALOG */}
      {dialog && (
        <div
          onClick={() => closeDialog(dialog.kind === 'confirm' ? false : null)}
          className="fixed inset-0 z-[100] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-dialog-title"
            aria-describedby={dialog.message ? 'feedback-dialog-message' : undefined}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200/80 space-y-4 animate-slide-up"
          >
            <div className="space-y-1.5">
              <h3 id="feedback-dialog-title" className="text-lg font-extrabold text-slate-900">{dialog.title}</h3>
              {dialog.message && (
                <p id="feedback-dialog-message" className="text-xs sm:text-sm text-slate-500 leading-relaxed">{dialog.message}</p>
              )}
            </div>

            {dialog.kind === 'prompt' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  closeDialog(promptInput.trim() || null);
                }}
                className="space-y-4"
              >
                <input
                  data-dialog-initial="true"
                  aria-label={dialog.title}
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={dialog.placeholder}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-sm font-bold text-slate-900 outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => closeDialog(null)}
                    className="px-4 py-2.5 rounded-2xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    {dialog.cancelText}
                  </button>
                  <button
                    type="submit"
                    disabled={!promptInput.trim()}
                    className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs disabled:opacity-40 cursor-pointer"
                  >
                    {dialog.confirmText}
                  </button>
                </div>
              </form>
            )}

            {dialog.kind === 'confirm' && (
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  data-dialog-initial={dialog.danger ? 'true' : undefined}
                  onClick={() => closeDialog(false)}
                  className="px-4 py-2.5 rounded-2xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  {dialog.cancelText}
                </button>
                <button
                  data-dialog-initial={!dialog.danger ? 'true' : undefined}
                  type="button"
                  onClick={() => closeDialog(true)}
                  className={`px-5 py-2.5 rounded-2xl text-white text-xs font-extrabold shadow-xs cursor-pointer transition ${
                    dialog.danger
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {dialog.confirmText}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  );
};
