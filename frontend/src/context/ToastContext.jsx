import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { extractApiError } from '../api/client';

const ToastContext = createContext(null);

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const dismiss = useCallback((id) => {
    const timerId = timersRef.current.get(id);
    if (timerId !== undefined) {
      clearTimeout(timerId);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const push = useCallback(
    ({ type = 'info', title, message, hint = null, duration = 5000 }) => {
      const id = nextId++;
      setToasts((prev) => {
        const next = [...prev, { id, type, title, message, hint }];
        if (next.length > 4) {
          const dropped = next.slice(0, next.length - 4);
          dropped.forEach((item) => {
            const tId = timersRef.current.get(item.id);
            if (tId !== undefined) {
              clearTimeout(tId);
              timersRef.current.delete(item.id);
            }
          });
          return next.slice(-4);
        }
        return next;
      });
      if (duration > 0) {
        const timerId = setTimeout(() => {
          timersRef.current.delete(id);
          dismiss(id);
        }, duration);
        timersRef.current.set(id, timerId);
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
        title: parsed.friendlyTitle || title,
        message: parsed.detail,
        hint: parsed.actionHint || null,
        duration: 7000,
      });
    },
    [push]
  );

  const value = useMemo(
    () => ({ push, success, info, warning, error, dismiss }),
    [push, success, info, warning, error, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-20 inset-x-4 sm:left-auto sm:right-4 z-[100] flex sm:w-full sm:max-w-md flex-col gap-2.5 pointer-events-none"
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
                <p className="text-sm font-bold text-slate-900">{t.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.message}</p>
                {t.hint && <p className="mt-1 text-[11px] font-medium text-slate-500">{t.hint}</p>}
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
