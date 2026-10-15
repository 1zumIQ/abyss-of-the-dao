'use client';

import { Toast } from '@base-ui/react/toast';
import { X } from 'lucide-react';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

export type ToastTone = 'info' | 'success' | 'error';

export type ToastOptions = Readonly<{
  message: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  duration?: number;
  action?: Readonly<{ label: ReactNode; onClick(): void }>;
}>;

type ToastContextValue = Readonly<{
  showToast(input: ToastOptions | string): string | undefined;
}>;

const DEFAULT_TOAST_DURATION_MS = 2_400;
const MAX_VISIBLE_TOASTS = 3;

const fallbackToastContext: ToastContextValue = {
  showToast: () => undefined,
};

const ToastContext = createContext<ToastContextValue>(fallbackToastContext);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

function ToastScope({ children }: { children: ReactNode }) {
  const t = useTranslations(uiMessages);
  const { toasts, add } = Toast.useToastManager();
  const context = useMemo<ToastContextValue>(() => ({
    showToast(input) {
      const options = typeof input === 'string' ? { message: input } : input;
      const title = typeof options.message === 'string' ? options.message.trim() : options.message;
      if (title === '') return undefined;
      return add({
        title,
        description: options.description,
        type: options.tone ?? 'info',
        priority: options.tone === 'error' ? 'high' : undefined,
        timeout: Math.max(0, options.duration ?? DEFAULT_TOAST_DURATION_MS),
        actionProps: options.action
          ? { children: options.action.label, onClick: options.action.onClick }
          : undefined,
      });
    },
  }), [add]);

  return (
    <ToastContext value={context}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="c-toaster__viewport" aria-label={t('notifications')}>
          {toasts.map((toast) => (
            <Toast.Root key={toast.id} toast={toast} className="c-toaster__toast">
              <Toast.Content className="c-toaster__content">
                <div className="c-toaster__text">
                  {toast.title ? <Toast.Title className="c-toaster__title" /> : null}
                  {toast.description ? <Toast.Description className="c-toaster__description" /> : null}
                </div>
                {toast.actionProps ? <Toast.Action className="c-toaster__action" /> : null}
                <Toast.Close className="c-toaster__close" aria-label={t('close')}>
                  <X aria-hidden="true" />
                </Toast.Close>
              </Toast.Content>
            </Toast.Root>
          ))}
        </Toast.Viewport>
      </Toast.Portal>
    </ToastContext>
  );
}

/** Owns the app-wide toast stack. Mount once near the app root. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider limit={MAX_VISIBLE_TOASTS}>
      <ToastScope>{children}</ToastScope>
    </Toast.Provider>
  );
}
