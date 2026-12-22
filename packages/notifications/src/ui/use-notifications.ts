'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import { useEffectRunner } from '@daoyuan/effect-kit/react';

import type { NotificationFailureRecorder } from './notification-request-error';
import { NotificationStore } from './notification-store';

export type {
  NotificationFailureHandle,
  NotificationFailureRecorder,
  NotificationFailureReportInput,
  NotificationFailureReporting,
} from './notification-request-error';

/** One store per account: a login switch remounts this hook's owner and closes both sockets. */
export function useNotifications(
  scope: string,
  detailId: string | null,
  listVisible: boolean,
  reporting?: NotificationFailureRecorder,
) {
  const runner = useEffectRunner();
  const [store] = useState(() => new NotificationStore(scope, reporting, runner));
  const view = useSyncExternalStore(store.subscribe, store.getView, store.getView);

  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);

  useEffect(() => {
    store.setSurface(detailId, listVisible);
  }, [store, detailId, listVisible]);

  return {
    ...view,
    now: store.now,
    loadMore: store.loadMore,
    refresh: store.refresh,
    subscribeArrivals: store.subscribeArrivals,
    canDismiss: store.canDismiss,
    vote: store.vote,
    rereadDetail: store.rereadDetail,
    acknowledge: store.acknowledge,
    dismiss: store.dismiss,
    restore: store.restore,
  };
}

export type NotificationsClient = ReturnType<typeof useNotifications>;
