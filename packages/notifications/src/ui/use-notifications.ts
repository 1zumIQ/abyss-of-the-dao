'use client';

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';

import {
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  readNotificationCommandCodec,
  voteNotificationCommandCodec,
  type NotificationDetails,
  type NotificationErrorCode,
  type NotificationList,
  type NotificationReadStage,
  type NotificationSummary,
  type VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';

import { useChangedSocket } from './changed-socket';

export class NotificationRequestError extends Error {
  constructor(readonly code: NotificationErrorCode, readonly status: number) {
    super(code);
    this.name = 'NotificationRequestError';
  }
}

const readOptions = {
  refreshInterval: 0,
  shouldRetryOnError: false,
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  keepPreviousData: false,
  revalidateIfStale: false,
} as const;

/** Mount within the keyed account-owned SWR provider. */
export function useNotifications(detailId: string | null, listVisible: boolean) {
  const { mutate: mutateCache } = useSWRConfig();
  const [authRejected, setAuthRejected] = useState(false);
  const [rejectedDetailId, setRejectedDetailId] = useState<string | null>(null);
  const [history, setHistory] = useState<NotificationList[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState<unknown>();
  const historyStale = useRef(false);
  const historyGeneration = useRef(0);
  const pendingHistory = useRef<number | null>(null);
  const activeDetailId = useRef(detailId);
  const activeListVisible = useRef(listVisible);
  const requests = useRef(new Set<AbortController>());
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
    };
  }, []);
  useLayoutEffect(() => {
    activeDetailId.current = detailId;
    activeListVisible.current = listVisible;
  }, [detailId, listVisible]);

  const request = useCallback(async (url: string, body?: string): Promise<unknown> => {
    if (disposed.current) throw new DOMException('Notification scope closed', 'AbortError');
    const controller = new AbortController();
    requests.current.add(controller);
    try {
      const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        ...(body === undefined ? {} : {
          headers: { 'Content-Type': 'application/json' },
          body,
        }),
      });
      if (controller.signal.aborted || disposed.current) {
        throw new DOMException('Notification scope closed', 'AbortError');
      }
      if (response.status === 401) setAuthRejected(true);
      const data: unknown = await response.json();
      if (controller.signal.aborted || disposed.current) {
        throw new DOMException('Notification scope closed', 'AbortError');
      }
      if (!response.ok) {
        const error = notificationErrorCodec.safeDecode(data);
        throw new NotificationRequestError(error.success ? error.data.data.code : 'UNAVAILABLE', response.status);
      }
      return data;
    } finally {
      requests.current.delete(controller);
    }
  }, []);

  const discardHistory = useCallback(() => {
    // Offset pages belong to the old timeline. The next Load more starts again
    // at page 1, instead of mixing a new homepage with old offset pages.
    historyGeneration.current += 1;
    historyStale.current = false;
    pendingHistory.current = null;
    setHistory([]);
    setHistoryError(undefined);
    setLoadingMore(false);
  }, []);
  const markHistoryStale = useCallback(() => {
    historyStale.current = true;
    historyGeneration.current += 1;
    pendingHistory.current = null;
    setHistoryError(undefined);
    setLoadingMore(false);
  }, []);
  const refreshFeeds = useEffectEvent(() => {
    markHistoryStale();
    void count.mutate().catch(() => undefined);
    if (listVisible) void list.mutate().catch(() => undefined);
  });
  const refreshDetail = useEffectEvent(() => {
    if (detailId) void detail.mutate().catch(() => undefined);
  });
  const stopForAuth = useCallback(() => setAuthRejected(true), []);
  const globalReady = useChangedSocket(authRejected ? null : '/api/notifications/socket/global', refreshFeeds, stopForAuth);
  const accountReady = useChangedSocket(authRejected ? null : '/api/notifications/socket/account', refreshFeeds, stopForAuth);
  const detailReady = useChangedSocket(
    detailId && !authRejected && rejectedDetailId !== detailId ? `/api/notifications/socket/detail/${encodeURIComponent(detailId)}` : null,
    refreshDetail,
    stopForAuth,
  );
  const feedsReady = !authRejected && globalReady && accountReady;
  const count = useSWR(
    feedsReady ? 'notification-unread-count' : null,
    async () => notificationUnreadCountCodec.decode(await request('/api/notifications/unread-count')).data,
    readOptions,
  );
  const list = useSWR<NotificationList>(
    feedsReady && listVisible ? 'notification-list' : null,
    async () => notificationListCodec.decode(await request('/api/notifications?page=0')).data,
    readOptions,
  );
  const detail = useSWR<NotificationDetails>(
    !authRejected && detailId && detailReady ? ['notification-detail', detailId] : null,
    async ([, id]: readonly [string, string]) => {
      try {
        return notificationDetailsCodec.decode(await request(`/api/notifications/${encodeURIComponent(id)}`)).data;
      } catch (error) {
        if (error instanceof NotificationRequestError && (error.status === 403 || error.status === 404)) {
          setRejectedDetailId(id);
        }
        throw error;
      }
    },
    readOptions,
  );

  const refresh = useCallback(async () => {
    if (detailId) await detail.mutate();
    else {
      discardHistory();
      await Promise.all([count.mutate(), listVisible ? list.mutate() : undefined]);
    }
  }, [count.mutate, list.mutate, detail.mutate, detailId, listVisible, discardHistory]);

  useEffect(() => {
    if (!listVisible) return;
    markHistoryStale();
    // A first key activation loads its snapshot. Reopening uses an explicit read.
    if (feedsReady && list.data) void list.mutate().catch(() => undefined);
  }, [listVisible, feedsReady, list.mutate, markHistoryStale]);

  useEffect(() => {
    if (authRejected) return;
    function recover() {
      if (document.visibilityState !== 'hidden') {
        refreshFeeds();
        refreshDetail();
      }
    }
    window.addEventListener('focus', recover);
    window.addEventListener('online', recover);
    document.addEventListener('visibilitychange', recover);
    return () => {
      window.removeEventListener('focus', recover);
      window.removeEventListener('online', recover);
      document.removeEventListener('visibilitychange', recover);
    };
  }, [authRejected]);

  const mutateDetails = useCallback(async (id: string, operation: 'vote' | 'read', body: string) => {
    try {
      const updated = notificationDetailsCodec.decode(await request(
        `/api/notifications/${encodeURIComponent(id)}/${operation}`, body,
      )).data;
      if (activeDetailId.current === id) await detail.mutate(updated, { revalidate: false });
      const updateSummary = (page: NotificationList): NotificationList => ({
        ...page,
        items: page.items.map((item) => item.id === id ? {
          ...item,
          title: updated.title,
          currentStage: updated.currentStage,
          unread: updated.unread,
          participatedPolls: updated.participatedPolls,
        } : item),
      });
      setHistory((pages) => pages.map(updateSummary));
      // Replacing SWR's homepage data would cancel a newer in-flight snapshot.
      // A visible list reads its authoritative page; a hidden one waits for Back.
      if (activeListVisible.current) void mutateCache('notification-list').catch(() => undefined);
      // The POST is already committed. An unavailable count read cannot turn a
      // saved ballot/read acknowledgement into a mutation failure.
      void count.mutate().catch(() => undefined);
      return updated;
    } catch (error) {
      if (error instanceof NotificationRequestError && (
        error.code === 'CONTENT_REVISION_CONFLICT' || error.code === 'POLL_CLOSED'
      )) {
        if (activeDetailId.current === id) await detail.mutate().catch(() => undefined);
      }
      throw error;
    }
  }, [request, detail.mutate, mutateCache, count.mutate]);

  const vote = useCallback((id: string, command: VoteNotificationCommand) => (
    mutateDetails(id, 'vote', voteNotificationCommandCodec.encodeJson(command))
  ), [mutateDetails]);
  const acknowledge = useCallback((id: string, stage: NotificationReadStage) => (
    mutateDetails(id, 'read', readNotificationCommandCodec.encodeJson({ stage }))
  ), [mutateDetails]);

  // Imperative one-shot read for the arrival toast. Never touches SWR caches.
  const readLatest = useCallback(async (): Promise<NotificationSummary[]> => {
    const page = notificationListCodec.decode(await request('/api/notifications?page=0')).data;
    return page.items;
  }, [request]);

  const loadMore = useCallback(async () => {
    const generation = historyGeneration.current;
    const previous = historyStale.current ? list.data : history.at(-1) ?? list.data;
    if (!listVisible || list.isValidating || !previous?.hasMore || pendingHistory.current === generation) return;
    if (historyStale.current) {
      historyStale.current = false;
      setHistory([]);
    }
    pendingHistory.current = generation;
    setLoadingMore(true);
    setHistoryError(undefined);
    try {
      const page = notificationListCodec.decode(await request(`/api/notifications?page=${previous.page + 1}`)).data;
      if (!disposed.current && generation === historyGeneration.current) {
        setHistory((pages) => [...pages, page]);
      }
    } catch (error) {
      if (!disposed.current && generation === historyGeneration.current) setHistoryError(error);
    } finally {
      if (!disposed.current && generation === historyGeneration.current) {
        pendingHistory.current = null;
        setLoadingMore(false);
      }
    }
  }, [request, listVisible, list.data, list.isValidating, history]);

  const pages = list.data ? [list.data, ...history] : [];
  const seen = new Set<string>();
  const items = pages.flatMap((page) => page.items).filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return {
    items: authRejected ? [] : items,
    unreadCount: authRejected ? 0 : count.data?.unreadCount ?? 0,
    // Distinguishes a resolved zero from the pre-resolution placeholder so the
    // arrival toast can treat the first resolved count as its silent baseline.
    countLoaded: !authRejected && count.data !== undefined,
    hasMore: (historyStale.current ? list.data?.hasMore : pages.at(-1)?.hasMore) ?? false,
    loading: !authRejected && (list.isLoading || !globalReady || !accountReady),
    loadingMore: loadingMore || list.isValidating,
    error: (list.error as unknown) ?? historyError,
    detail: authRejected ? undefined : detail.data,
    detailLoading: Boolean(detailId) && !authRejected && (detail.isLoading || !detailReady),
    detailError: detail.error as unknown,
    authRejected,
    loadMore,
    refresh,
    readLatest,
    vote,
    acknowledge,
  };
}

export type NotificationsClient = ReturnType<typeof useNotifications>;
