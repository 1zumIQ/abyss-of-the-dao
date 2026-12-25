'use client';

import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { useToast } from '@daoyuan/ui/toast';

import { notificationMessages } from './messages';
import type { NotificationFailureReporting } from './notification-request-error';
import { NotificationFailureReportingContext } from './request-failure';
import { useNotifications, type NotificationsClient } from './use-notifications';

const NotificationSurface = lazy(() => import('./notification-surface'));

export type NotificationAuth = Readonly<{
  loading: boolean;
  /** Browser cache authority only; never sent as a recipient or credential. */
  scope: string | null;
  onRequireLogin(): void;
  /** Clear the app's stale login authority so reauthentication can establish a new scope. */
  onSessionExpired(): void;
}>;

export type NotificationSurfaceKind = 'desktop' | 'mobile';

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

/** Toast at most two arrivals individually; a count-free summary covers the rest. */
const MAX_ARRIVAL_TOASTS = 2;
const ARRIVAL_TOAST_DURATION_MS = 5_000;

/** Only live arrivals toast; anything that landed while disconnected just shows on the badge. */
function useArrivalToasts(client: NotificationsClient, open: boolean, onOpenDetail: (id: string) => void) {
  const { showToast } = useToast();
  const { subscribeArrivals } = client;
  // Read through refs so changing identities cannot drop a subscription.
  const openRef = useRef(open);
  const openDetailRef = useRef(onOpenDetail);
  useLayoutEffect(() => {
    openRef.current = open;
    openDetailRef.current = onOpenDetail;
  });

  useEffect(() => subscribeArrivals((arrivals) => {
    if (openRef.current) return;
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
  }), [subscribeArrivals, showToast]);
}

/** One signed-in account's store, arrivals and center, mounted per scope. */
export default function AccountNotifications({ auth, reporting, open, detailId, surface, anchor, onCountChange, onOpenChange, onDetailChange, onOpenDetail }: NotificationSessionProps) {
  const client = useNotifications(auth.scope!, open ? detailId : null, open && detailId === null, reporting);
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
    <NotificationFailureReportingContext value={reporting ?? null}>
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
    </NotificationFailureReportingContext>
  ) : null;
}
