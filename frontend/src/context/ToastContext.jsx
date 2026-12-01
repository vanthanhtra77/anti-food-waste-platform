import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { extractApiError } from '../api/client';

const ToastContext = createContext(null);

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    ({ type = 'info', title, message, code = null, duration = 5000 }) => {
      const id = nextId++;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message, code }]);
      if (duration > 0) {
        setTimeout(() => dismiss(id), duration);
      }
      return id;
    },
    [dismiss]
  );

  const success = useCallback(
    (message, title = 'Thành công') => push({ type: 'success', title, message }),
    [push]
  );

  const info = useCallback(
    (message, title = 'Thông báo') => push({ type: 'info', title, message }),
    [push]
  );

  const warning = useCallback(
    (message, title = 'Lưu ý') => push({ type: 'warning', title, message, duration: 6000 }),
    [push]
  );

  const error = useCallback(
    (errOrMsg, title = 'Không thể thực hiện') => {
      if (typeof errOrMsg === 'string') {
        return push({ type: 'error', title, message: errOrMsg, duration: 6500 });
      }
      const parsed = extractApiError(errOrMsg);
      return push({
        type: 'error',
        title: parsed.status ? `Lỗi ${parsed.status}` : title,
        message: parsed.detail,
        code: parsed.code,
        duration: 7000,
      });
    },
    [push]
  );

  return (
    <ToastContext.Provider value={{ push, success, info, warning, error, dismiss }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[100] flex w-full max-w-md flex-col gap-2.5 px-4 sm:px-0 pointer-events-none"
      >
        {toasts.map((t) => {
          const styles = {
            success: 'border-eco-200 bg-white text-slate-800 shadow-eco-900/10',
            error: 'border-crimson-200 bg-white text-slate-800 shadow-crimson-900/10',
            warning: 'border-amber-200 bg-white text-slate-800 shadow-amber-900/10',
            info: 'border-sky-200 bg-white text-slate-800 shadow-slate-900/10',
          }[t.type];

          const Icon = {
            success: CheckCircle2,
            error: XCircle,
            warning: AlertTriangle,
            info: Info,
          }[t.type];

          const iconColor = {
            success: 'text-eco-600',
            error: 'text-crimson-600',
            warning: 'text-urgent-600',
            info: 'text-sky-600',
          }[t.type];

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-xl transition-all ${styles}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900">{t.title}</p>
                  {t.code && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {t.code}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.message}</p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Đóng thông báo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
