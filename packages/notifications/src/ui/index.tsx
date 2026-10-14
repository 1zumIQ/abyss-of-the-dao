'use client';

import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from 'react';
import { SWRConfig } from 'swr';
import { Bell } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

import { useNotifications } from './use-notifications';
import { notificationMessages } from './messages';

const NotificationDialog = lazy(() => import('./notification-dialog'));

type NotificationAuth = Readonly<{
  loading: boolean;
  /** Browser cache authority only; never sent as a recipient or credential. */
  scope: string | null;
  onRequireLogin(): void;
  /** Clear the app's stale login authority so reauthentication can establish a new scope. */
  onSessionExpired(): void;
}>;

type NotificationBellProps = Readonly<{
  className?: string;
}>;

type NotificationProviderProps = Readonly<{
  auth: NotificationAuth;
  children: ReactNode;
}>;

type NotificationContextValue = Readonly<{
  loading: boolean;
  unreadCount: number;
  open: boolean;
  openCenter(trigger: HTMLButtonElement): void;
}>;

const NotificationContext = createContext<NotificationContextValue | null>(null);

type NotificationSessionProps = Readonly<{
  auth: NotificationAuth;
  open: boolean;
  detailId: string | null;
  trigger: RefObject<HTMLButtonElement | null>;
  onCountChange(count: number): void;
  onOpenChange(open: boolean): void;
  onDetailChange(id: string | null): void;
}>;

function AccountNotifications(props: NotificationSessionProps) {
  // A login switch unmounts this provider and its private cache and connections.
  const [cache] = useState(() => new Map());
  return (
    <SWRConfig value={{ provider: () => cache }}>
      <AccountNotificationSession {...props} />
    </SWRConfig>
  );
}

function AccountNotificationSession({ auth, open, detailId, trigger, onCountChange, onOpenChange, onDetailChange }: NotificationSessionProps) {
  const t = useTranslations(notificationMessages);
  const client = useNotifications(open ? detailId : null, open && detailId === null);
  const reportSessionExpired = useEffectEvent(() => auth.onSessionExpired());

  useEffect(() => {
    if (client.authRejected) reportSessionExpired();
  }, [client.authRejected]);
  useEffect(() => { onCountChange(client.unreadCount); }, [client.unreadCount, onCountChange]);

  function changeOpen(next: boolean) {
    onOpenChange(next);
    if (!next) onDetailChange(null);
  }

  return (
    <>
      {open && !client.authRejected ? (
        <Suspense fallback={<span className="c-notification-bell__loading" role="status">{t('loading')}</span>}>
          <NotificationDialog
            client={client}
            detailId={detailId}
            onDetailChange={onDetailChange}
            onOpenChange={changeOpen}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}

/** One app-owned provider shares connections, cache and dialog across both topbars. */
export function NotificationProvider({ auth, children }: NotificationProviderProps) {
  const scope = auth.scope;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [view, setView] = useState({ scope, open: false, detailId: null as string | null, unreadCount: 0 });
  useEffect(() => {
    setView((previous) => previous.scope === scope ? previous : { scope, open: false, detailId: null, unreadCount: 0 });
  }, [scope]);
  const current = view.scope === scope ? view : { scope, open: false, detailId: null, unreadCount: 0 };
  const updateCount = useCallback((unreadCount: number) => {
    setView((previous) => previous.scope === scope && previous.unreadCount === unreadCount
      ? previous : { scope, open: previous.scope === scope && previous.open, detailId: previous.scope === scope ? previous.detailId : null, unreadCount });
  }, [scope]);
  const updateOpen = useCallback((open: boolean) => {
    setView((previous) => ({ scope, open, detailId: previous.scope === scope && open ? previous.detailId : null, unreadCount: previous.scope === scope ? previous.unreadCount : 0 }));
  }, [scope]);
  const updateDetail = useCallback((detailId: string | null) => {
    setView((previous) => ({ ...previous, detailId }));
  }, []);
  return (
    <NotificationContext value={{
      loading: auth.loading,
      unreadCount: current.unreadCount,
      open: current.open,
      openCenter: (element) => {
        if (!scope) { auth.onRequireLogin(); return; }
        trigger.current = element;
        updateOpen(true);
      },
    }}>
      {children}
      {scope ? (
        <AccountNotifications
          key={scope}
          auth={auth}
          open={current.open}
          detailId={current.detailId}
          trigger={trigger}
          onCountChange={updateCount}
          onOpenChange={updateOpen}
          onDetailChange={updateDetail}
        />
      ) : null}
    </NotificationContext>
  );
}

/** A concrete trigger can appear in desktop and mobile headers without extra sockets. */
export function NotificationBell({ className }: NotificationBellProps) {
  const t = useTranslations(notificationMessages);
  const context = useContext(NotificationContext);
  if (!context) throw new Error('NotificationBell requires NotificationProvider');
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('c-notification-bell', className)}
      aria-label={context.unreadCount > 0
        ? t('unreadNotifications', { count: context.unreadCount })
        : t('notifications')}
      aria-haspopup="dialog"
      aria-expanded={context.open}
      disabled={context.loading}
      onClick={(event) => context.openCenter(event.currentTarget)}
    >
      <Bell aria-hidden="true" />
      {context.unreadCount > 0 ? (
        <span className="c-notification-bell__count" aria-hidden="true">{context.unreadCount}</span>
      ) : null}
    </Button>
  );
}
