'use client';

import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { Bell } from 'lucide-react';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import type { MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { useToast } from '@daoyuan/ui/toast';

import { useNotifications, type NotificationFailureReporting, type NotificationsClient } from './use-notifications';
import { notificationMessages } from './messages';

const NotificationSurface = lazy(() => import('./notification-surface'));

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
  /** Viewport query choosing the mobile drawer when a toast action opens the center. */
  mobileMediaQuery?: string;
  /** The app's browser reporter for unexpected request failures. */
  reporting?: NotificationFailureReporting;
}>;

type NotificationSurfaceKind = 'desktop' | 'mobile';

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

type NotificationSessionProps = Readonly<{
  auth: NotificationAuth;
  reporting?: NotificationFailureReporting;
  open: boolean;
  detailId: string | null;
  surface: NotificationSurfaceKind;
  anchor: HTMLButtonElement | null;
  onCountChange(count: number): void;
  onOpenChange(open: boolean): void;
  onDetailChange(id: string | null): void;
  onOpenDetail(id: string): void;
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

/** Toast at most two arrivals individually; a count-free summary covers the rest. */
const MAX_ARRIVAL_TOASTS = 2;
const ARRIVAL_TOAST_DURATION_MS = 5_000;

function useArrivalToasts(client: NotificationsClient, open: boolean, onOpenDetail: (id: string) => void) {
  const { showToast } = useToast();
  const trail = useRef<{ baseline: number | null; toasted: Set<string> }>({ baseline: null, toasted: new Set() });
  // Read through a ref so a changing callback identity cannot cancel an in-flight arrival check.
  const openDetailRef = useRef(onOpenDetail);
  useLayoutEffect(() => { openDetailRef.current = onOpenDetail; });

  useEffect(() => {
    const state = trail.current;
    if (!client.countLoaded) return;
    const unreadCount = client.unreadCount;
    // The first resolved count is the baseline: pre-existing unread items are not arrivals.
    if (state.baseline === null || open || unreadCount <= state.baseline) {
      state.baseline = unreadCount;
      return;
    }
    const delta = unreadCount - state.baseline;
    let cancelled = false;
    void client.readLatest().then((items) => {
      if (cancelled) return;
      state.baseline = unreadCount;
      const arrivals = items
        .filter((item) => item.unread && !state.toasted.has(`${item.id}:${item.currentStage}`))
        .slice(0, delta);
      for (const item of arrivals) state.toasted.add(`${item.id}:${item.currentStage}`);
      for (const item of arrivals.slice(0, MAX_ARRIVAL_TOASTS)) {
        showToast({
          message: item.title,
          description: <>
            <LocalizedMessage message={selectMessage(notificationMessages, item.audience === 'global' ? 'global' : 'personal')} />
            {item.pollCount > 0 ? <> · <LocalizedMessage message={selectMessage(notificationMessages, item.currentStage === 1 ? 'active' : 'ended')} /></> : null}
          </>,
          duration: ARRIVAL_TOAST_DURATION_MS,
          action: { label: <LocalizedMessage message={selectMessage(notificationMessages, 'view')} />, onClick: () => openDetailRef.current(item.id) },
        });
      }
      if (arrivals.length > MAX_ARRIVAL_TOASTS) showToast({ message: <LocalizedMessage message={selectMessage(notificationMessages, 'moreNewNotifications')} /> });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [client.countLoaded, client.unreadCount, client.readLatest, open, showToast]);
}

function AccountNotificationSession({ auth, reporting, open, detailId, surface, anchor, onCountChange, onOpenChange, onDetailChange, onOpenDetail }: NotificationSessionProps) {
  const client = useNotifications(open ? detailId : null, open && detailId === null, reporting);
  const reportSessionExpired = useEffectEvent(() => auth.onSessionExpired());
  const [everOpened, setEverOpened] = useState(open);
  const displayedRef = useRef(open);

  useArrivalToasts(client, open, onOpenDetail);

  useEffect(() => {
    if (client.authRejected) reportSessionExpired();
  }, [client.authRejected]);
  useEffect(() => { onCountChange(client.unreadCount); }, [client.unreadCount, onCountChange]);
  useEffect(() => { if (open) setEverOpened(true); }, [open]);
  // Radix returns focus in a deferred task after unmount; a layout effect keeps
  // this flag committed before that task can read it.
  useLayoutEffect(() => { displayedRef.current = open && !client.authRejected; });

  // The surface stays mounted after the first open so exit transitions can play out.
  return everOpened && !client.authRejected ? (
    <Suspense fallback={null}>
      <NotificationSurface
        client={client}
        open={open}
        surface={surface}
        anchor={anchor}
        detailId={detailId}
        onDetailChange={onDetailChange}
        onOpenChange={onOpenChange}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A list↔detail switch unmounts the dialog without dismissing the center.
          if (displayedRef.current) return;
          anchor?.focus();
        }}
      />
    </Suspense>
  ) : null;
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
      ) : null}
    </NotificationContext>
  );
}

function useNotificationContext(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('Notification hooks require NotificationProvider');
  return context;
}

export type { NotificationFailureReporting } from './use-notifications';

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
