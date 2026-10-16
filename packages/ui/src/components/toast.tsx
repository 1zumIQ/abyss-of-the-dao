'use client';

import { Toast } from '@base-ui/react/toast';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { uiMessages } from '@daoyuan/ui/messages';

export type ToastTone = 'info' | 'success' | 'error' | 'warning';

export type ToastOptions = Readonly<{
  message: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Auto-dismiss delay in ms. Ignored when `persistent` is set. */
  duration?: number;
  /** Keep the toast until the user dismisses it or `closeToast` runs. */
  persistent?: boolean;
  /** Reuse this toast and update it in place instead of stacking a new one. */
  id?: string;
  action?: Readonly<{ label: ReactNode; onClick(): void }>;
  /** Additional controls rendered together in the toast's action row. */
  actions?: ReactNode;
  /** Runs when the toast closes, whether by timeout, swipe, close button, or `closeToast`. */
  onDismiss?: () => void;
}>;

type ToastContextValue = Readonly<{
  showToast(input: ToastOptions | string): string | undefined;
  closeToast(id: string): void;
  updateToast(id: string, input: ToastOptions): void;
}>;

type ToastData = Readonly<{ actions?: ReactNode }>;

const DEFAULT_TOAST_DURATION_MS = 2_400;
const MAX_VISIBLE_TOASTS = 3;
const TOAST_ICONS: Record<string, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
};

const fallbackToastContext: ToastContextValue = {
  showToast: () => undefined,
  closeToast: () => undefined,
  updateToast: () => undefined,
};

const ToastContext = createContext<ToastContextValue>(fallbackToastContext);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

function toManagerOptions(options: ToastOptions) {
  const title = typeof options.message === 'string' ? options.message.trim() : options.message;
  return {
    title,
    description: options.description,
    type: options.tone ?? 'info',
    priority: options.tone === 'error' || options.tone === 'warning' ? ('high' as const) : undefined,
    timeout: options.persistent ? 0 : Math.max(0, options.duration ?? DEFAULT_TOAST_DURATION_MS),
    actionProps: options.action
      ? { children: options.action.label, onClick: options.action.onClick }
      : undefined,
    onClose: options.onDismiss,
    data: { actions: options.actions },
  };
}

function ToastScope({ children }: { children: ReactNode }) {
  const t = useTranslations(uiMessages);
  const { toasts, add, close, update } = Toast.useToastManager<ToastData>();
  const context = useMemo<ToastContextValue>(() => ({
    showToast(input) {
      const options = typeof input === 'string' ? { message: input } : input;
      const mapped = toManagerOptions(options);
      if (mapped.title === '') return undefined;
      return add({ ...mapped, id: options.id });
    },
    closeToast(id) {
      close(id);
    },
    updateToast(id, input) {
      const mapped = toManagerOptions(input);
      if (mapped.title === '') return;
      update(id, mapped);
    },
  }), [add, close, update]);

  return (
    <ToastContext value={context}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="c-toaster__viewport" aria-label={t('notifications')}>
          {toasts.map((toast) => {
            const Icon = TOAST_ICONS[toast.type ?? 'info'] ?? Info;
            return (
              <Toast.Root key={toast.id} toast={toast} className="c-toaster__toast">
                <Toast.Content className="c-toaster__content">
                  <Icon className="c-toaster__icon" aria-hidden="true" />
                  <div className="c-toaster__text">
                    {toast.title ? <Toast.Title className="c-toaster__title" /> : null}
                    {toast.description ? <Toast.Description className="c-toaster__description" render={<div />} /> : null}
                    {toast.actionProps || toast.data?.actions ? (
                      <div className="c-toaster__actions">
                        {toast.actionProps ? <Toast.Action className="c-toaster__action" render={<Button variant="outline" size="sm" />} /> : null}
                        {toast.data?.actions}
                      </div>
                    ) : null}
                  </div>
                  <Toast.Close className="c-toaster__close" aria-label={t('close')} render={<Button variant="ghost" size="icon-xs" />}>
                    <X aria-hidden="true" />
                  </Toast.Close>
                </Toast.Content>
              </Toast.Root>
            );
          })}
        </Toast.Viewport>
      </Toast.Portal>
    </ToastContext>
  );
}

/** Owns the app-wide toast stack. Mount once near the app root. */
export function ToastProvider({ children, limit = MAX_VISIBLE_TOASTS }: Readonly<{
  children: ReactNode;
  limit?: number;
}>) {
  return (
    <Toast.Provider limit={limit}>
      <ToastScope>{children}</ToastScope>
    </Toast.Provider>
  );
}
