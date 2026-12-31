'use client';

import { Toast } from '@base-ui/react/toast';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';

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
};

const ToastContext = createContext<ToastContextValue>(fallbackToastContext);

const guardedDocuments = new WeakSet<Document>();

function isInToastLayer(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-app-toast-layer]') !== null;
}

/**
 * The toast stack is an app-wide layer above every modal layer, not part of
 * any one modal. Modal dialogs, drawers and frames listen on `document` for
 * outside presses, focus leaving their scope and Tab/Escape; none of those
 * apply to input inside the toast layer. This listener is installed before
 * any modal mounts its own document listeners, so stopping propagation here
 * keeps toast controls usable without dismissing or refocusing the modal.
 * Toast handlers still run: React dispatches portal events at the portal
 * container, below `document`.
 */
function installToastLayerGuard(ownerDocument: Document): void {
  if (guardedDocuments.has(ownerDocument)) return;
  guardedDocuments.add(ownerDocument);
  const keepInToastLayer = (event: Event) => {
    const target = event instanceof FocusEvent && event.type === 'focusout'
      ? event.relatedTarget
      : event.target;
    if (isInToastLayer(target)) event.stopImmediatePropagation();
  };
  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'focusin', 'focusout', 'keydown']) {
    ownerDocument.addEventListener(type, keepInToastLayer);
  }
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

function ToastScope({ children }: { children: ReactNode }) {
  const t = useTranslations(uiMessages);
  const { toasts, add, close } = Toast.useToastManager<ToastData>();
  // Layout effects run before any child modal's passive effects add listeners.
  useLayoutEffect(() => installToastLayerGuard(document), []);
  const context = useMemo<ToastContextValue>(() => ({
    showToast(input) {
      const options = typeof input === 'string' ? { message: input } : input;
      const title = typeof options.message === 'string' ? options.message.trim() : options.message;
      if (title === '') return undefined;
      return add({
        id: options.id,
        title,
        description: options.description,
        type: options.tone ?? 'info',
        priority: options.tone === 'error' || options.tone === 'warning' ? 'high' : undefined,
        timeout: options.persistent ? 0 : Math.max(0, options.duration ?? DEFAULT_TOAST_DURATION_MS),
        actionProps: options.action
          ? { children: options.action.label, onClick: options.action.onClick }
          : undefined,
        onClose: options.onDismiss,
        data: { actions: options.actions },
      });
    },
    closeToast(id) {
      close(id);
    },
  }), [add, close]);

  return (
    <ToastContext value={context}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="c-toaster__viewport" aria-label={t('notifications')} data-app-toast-layer="">
          {toasts.map((toast) => {
            const Icon = TOAST_ICONS[toast.type ?? 'info'] ?? Info;
            return (
              <Toast.Root key={toast.id} toast={toast} className="c-toaster__toast">
                <Toast.Content className="c-toaster__content">
                  <Icon className="c-toaster__icon" aria-hidden="true" key={toast.type} />
                  <div className="c-toaster__text">
                    {toast.title ? <Toast.Title className="c-toaster__title" /> : null}
                    {toast.description ? (
                      <Toast.Description className="c-toaster__description" render={<div />} tabIndex={0} data-base-ui-swipe-ignore="" />
                    ) : null}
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
