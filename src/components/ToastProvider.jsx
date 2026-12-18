import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const removeToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (message, { type = 'success', title = '', duration = 3400 } = {}) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, type, title }]);
      if (duration > 0) {
        const timer = setTimeout(() => {
          removeToast(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-20 right-4 left-4 z-[9999] flex flex-col items-end gap-2 sm:left-auto sm:w-96"
      >
        {toasts.map((toast) => {
          const styles =
            toast.type === 'error'
              ? {
                  ring: 'border-[#E66B50]/50 bg-[#FAF7F1] text-[#191817]',
                  iconBg: 'bg-[#FCEAE6] text-[#D4583D]',
                  Icon: AlertTriangle,
                }
              : toast.type === 'warning' || toast.type === 'amber'
                ? {
                    ring: 'border-[#F3B34F]/60 bg-[#FAF7F1] text-[#191817]',
                    iconBg: 'bg-[#F3B34F]/20 text-[#8B5A12]',
                    Icon: Info,
                  }
                : {
                    ring: 'border-[#DFD5C5] bg-[#191817] text-[#FAF7F1]',
                    iconBg: 'bg-[#E66B50] text-[#FAF7F1]',
                    Icon: CheckCircle2,
                  };

          const { Icon } = styles;
          const isDarkToast = toast.type !== 'error' && toast.type !== 'warning' && toast.type !== 'amber';

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex w-full items-center gap-3 rounded-full border py-2.5 pr-3 pl-3 shadow-[0_18px_40px_-14px_rgba(25,24,23,0.35)] backdrop-blur-md transition-all ${styles.ring}`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${styles.iconBg}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                {toast.title ? (
                  <p
                    className={`text-[10px] font-bold tracking-[0.1em] uppercase ${
                      isDarkToast ? 'text-[#F3B34F]' : 'text-[#E66B50]'
                    }`}
                  >
                    {toast.title}
                  </p>
                ) : null}
                <p
                  className={`text-[12.5px] font-semibold leading-snug ${
                    isDarkToast ? 'text-[#FAF7F1]' : 'text-[#191817]'
                  }`}
                >
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className={`rounded-full p-1.5 transition ${
                  isDarkToast
                    ? 'text-[#FAF7F1]/70 hover:bg-white/10 hover:text-[#FAF7F1]'
                    : 'text-[#82786F] hover:bg-[#EDE5D8] hover:text-[#191817]'
                }`}
                aria-label="Dismiss notification"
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
