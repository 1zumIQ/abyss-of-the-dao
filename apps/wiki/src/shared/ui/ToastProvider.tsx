'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type ToastTone = 'info' | 'success' | 'error';

export type ToastOptions = {
  message: ReactNode;
  tone?: ToastTone;
  duration?: number;
};

type ToastRecord = {
  id: number;
  message: ReactNode;
  tone: ToastTone;
  duration: number;
};

type ToastContextValue = {
  showToast(input: ToastOptions | string): number | undefined;
  dismissToast(id: number): void;
};

const DEFAULT_TOAST_DURATION_MS = 2_400;
const MAX_VISIBLE_TOASTS = 3;

const fallbackToastContext: ToastContextValue = {
  showToast: () => undefined,
  dismissToast: () => undefined,
};

const ToastContext = createContext<ToastContextValue>(fallbackToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const nextIdRef = useRef(0);
  const timersRef = useRef(new Map<number, number>());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback((input: ToastOptions | string) => {
    const options = typeof input === 'string' ? { message: input } : input;
    const message = typeof options.message === 'string' ? options.message.trim() : options.message;
    if (message === '') return undefined;

    const toast: ToastRecord = {
      id: nextIdRef.current + 1,
      message,
      tone: options.tone ?? 'info',
      duration: Math.max(0, options.duration ?? DEFAULT_TOAST_DURATION_MS),
    };
    nextIdRef.current = toast.id;
    setToasts((current) => [...current, toast].slice(-MAX_VISIBLE_TOASTS));
    return toast.id;
  }, []);

  useEffect(() => {
    const activeIds = new Set(toasts.map((toast) => toast.id));
    for (const [id, timer] of timersRef.current) {
      if (!activeIds.has(id)) {
        window.clearTimeout(timer);
        timersRef.current.delete(id);
      }
    }

    for (const toast of toasts) {
      if (timersRef.current.has(toast.id)) continue;
      const timer = window.setTimeout(() => dismissToast(toast.id), toast.duration);
      timersRef.current.set(toast.id, timer);
    }
  }, [dismissToast, toasts]);

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  const contextValue = useMemo(() => ({ showToast, dismissToast }), [dismissToast, showToast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <ToastViewport toasts={toasts} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

function ToastViewport({ toasts }: { toasts: ToastRecord[] }) {
  if (toasts.length === 0) return null;

  return (
    <div className="c-toast-viewport">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="c-toast"
          data-tone={toast.tone}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? undefined : 'polite'}
          aria-atomic="true"
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
