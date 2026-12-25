'use client';

import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bell } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { lazyPart } from '@daoyuan/ui/lazy-part';
import type { MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';

import type { NotificationAuth, NotificationSurfaceKind } from './account-notifications';
import { notificationMessages } from './messages';
import type { NotificationFailureReporting } from './notification-request-error';

/**
 * The account's store, sockets and codecs, which only a signed-in reader needs.
 * It loads on every page of theirs, so a failed load costs the badge, not the page.
 */
const AccountNotifications = lazyPart(() => import('./account-notifications'), () => null);

type NotificationBellProps = Readonly<{
  className?: string;
}>;

type NotificationProviderProps = Readonly<{
  auth: NotificationAuth;
  children: ReactNode;
  /** Viewport query choosing the mobile drawer when a toast action opens the center. */
  mobileMediaQuery?: string;
  /** The app's browser reporter for unexpected request failures. */
  reporting?: NotificationFailureReporting;
}>;

type OpenNotificationCenterOptions = Readonly<{
  surface: NotificationSurfaceKind;
  anchor?: HTMLButtonElement | null;
  detailId?: string;
}>;

type NotificationContextValue = Readonly<{
  loading: boolean;
  unreadCount: number;
  open: boolean;
  openCenter(options: OpenNotificationCenterOptions): void;
  closeCenter(): void;
}>;

const NotificationContext = createContext<NotificationContextValue | null>(null);

function formatUnreadCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

type CenterView = Readonly<{
  scope: string | null;
  open: boolean;
  detailId: string | null;
  unreadCount: number;
  surface: NotificationSurfaceKind;
  anchor: HTMLButtonElement | null;
}>;

function closedView(scope: string | null, surface: NotificationSurfaceKind = 'desktop'): CenterView {
  return { scope, open: false, detailId: null, unreadCount: 0, surface, anchor: null };
}

/** One app-owned provider shares connections, cache and surfaces across shells; toasts come from the app's ToastProvider. */
export function NotificationProvider({ auth, children, mobileMediaQuery = '(max-width: 40rem)', reporting }: NotificationProviderProps) {
  const scope = auth.scope;
  const [view, setView] = useState<CenterView>(() => closedView(scope));
  // Apps pass a fresh auth object per render; reading it through a ref keeps
  // openCenter and the context value stable for shell consumers.
  const authRef = useRef(auth);
  useLayoutEffect(() => { authRef.current = auth; });

  useEffect(() => {
    setView((previous) => previous.scope === scope ? previous : closedView(scope, previous.surface));
  }, [scope]);

  const current = view.scope === scope ? view : closedView(scope, view.surface);

  const updateCount = useCallback((unreadCount: number) => {
    setView((previous) => {
      const current = previous.scope === scope ? previous : closedView(scope);
      return current.unreadCount === unreadCount ? current : { ...current, unreadCount };
    });
  }, [scope]);

  const updateOpen = useCallback((open: boolean) => {
    setView((previous) => {
      const current = previous.scope === scope ? previous : closedView(scope);
      // The anchor outlives a close so the surface can return focus to it.
      return { ...current, open, detailId: open ? current.detailId : null };
    });
  }, [scope]);

  const updateDetail = useCallback((detailId: string | null) => {
    setView((previous) => ({ ...previous, detailId }));
  }, []);

  const openCenter = useCallback((options: OpenNotificationCenterOptions) => {
    if (!scope) { authRef.current.onRequireLogin(); return; }
    setView((previous) => ({
      scope,
      open: true,
      detailId: options.detailId ?? null,
      unreadCount: previous.scope === scope ? previous.unreadCount : 0,
      surface: options.surface,
      anchor: options.anchor ?? (previous.scope === scope ? previous.anchor : null),
    }));
  }, [scope]);

  const closeCenter = useCallback(() => updateOpen(false), [updateOpen]);

  const openDetail = useCallback((detailId: string) => {
    const mobile = window.matchMedia(mobileMediaQuery).matches;
    openCenter({ surface: mobile ? 'mobile' : 'desktop', detailId });
  }, [mobileMediaQuery, openCenter]);

  const context = useMemo<NotificationContextValue>(() => ({
    loading: auth.loading,
    unreadCount: current.unreadCount,
    open: current.open,
    openCenter,
    closeCenter,
  }), [auth.loading, current.unreadCount, current.open, openCenter, closeCenter]);

  return (
    <NotificationContext value={context}>
      {children}
      {scope ? (
        <Suspense fallback={null}>
          <AccountNotifications
            key={scope}
            auth={auth}
            reporting={reporting}
            open={current.open}
            detailId={current.detailId}
            surface={current.surface}
            anchor={current.anchor}
            onCountChange={updateCount}
            onOpenChange={updateOpen}
            onDetailChange={updateDetail}
            onOpenDetail={openDetail}
          />
        </Suspense>
      ) : null}
    </NotificationContext>
  );
}

function useNotificationContext(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('Notification hooks require NotificationProvider');
  return context;
}

export type {
  NotificationFailureHandle,
  NotificationFailureReportInput,
  NotificationFailureReporting,
} from './notification-request-error';

/** Unread count for shell chrome such as the mobile collapse-menu badge. */
export function useNotificationUnreadCount(): number {
  return useNotificationContext().unreadCount;
}

/** Collapse-menu row that opens the mobile notification drawer. */
export function useNotificationMenuItem(): MobileShellMenuItem {
  const t = useTranslations(notificationMessages);
  const { loading, unreadCount, openCenter } = useNotificationContext();
  return useMemo<MobileShellMenuItem>(() => ({
    kind: 'action',
    key: 'notifications',
    icon: Bell,
    label: t('notifications'),
    ariaLabel: unreadCount > 0 ? t('unreadNotifications', { count: unreadCount }) : t('notifications'),
    trailing: unreadCount > 0 ? t('unreadCount', { count: unreadCount }) : undefined,
    // Mirror the bell trigger: while the session is still resolving, opening
    // would be swallowed by the login gate and the tap would be lost.
    disabled: loading,
    onSelect: () => {
      // Let Radix release the menu's modal layer before the drawer acquires it.
      window.requestAnimationFrame(() => openCenter({ surface: 'mobile' }));
    },
  }), [loading, openCenter, t, unreadCount]);
}

/** Desktop topbar trigger; the mobile entry point lives in the collapse menu. */
export function NotificationBell({ className }: NotificationBellProps) {
  const t = useTranslations(notificationMessages);
  const context = useNotificationContext();
  // Outside-press dismissal fires on pointerdown, before the click that would
  // otherwise reopen the popover and break the toggle.
  const pressedWhileOpen = useRef(false);
  // The ring replays only when the count rises, so reading notifications does not shake the bell.
  const [ring, setRing] = useState({ count: context.unreadCount, key: 0 });
  if (ring.count !== context.unreadCount) {
    setRing({ count: context.unreadCount, key: context.unreadCount > ring.count ? ring.key + 1 : ring.key });
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('c-notification-bell', className)}
      data-unread={context.unreadCount > 0 || undefined}
      aria-label={context.unreadCount > 0
        ? t('unreadNotifications', { count: context.unreadCount })
        : t('notifications')}
      aria-haspopup="dialog"
      aria-expanded={context.open}
      disabled={context.loading}
      onPointerDownCapture={() => { pressedWhileOpen.current = context.open; }}
      onClick={(event) => {
        if (pressedWhileOpen.current) {
          pressedWhileOpen.current = false;
          return;
        }
        if (context.open) context.closeCenter();
        else context.openCenter({ surface: 'desktop', anchor: event.currentTarget });
      }}
    >
      <span className="c-notification-bell__icon" key={ring.key}>
        <Bell aria-hidden="true" />
      </span>
      {context.unreadCount > 0 ? (
        <span className="c-notification-bell__count" aria-hidden="true">{formatUnreadCount(context.unreadCount)}</span>
      ) : null}
    </Button>
  );
}
