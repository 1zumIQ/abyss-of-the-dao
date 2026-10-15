'use client';

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  const { cache, mutate: mutateCache } = useSWRConfig();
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
  const mutations = useRef(new Map<string, Promise<void>>());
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
    if (detailId) void refresh().catch(() => undefined);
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
    if (detailId) {
      const key = `apply:${detailId}`;
      const previous = mutations.current.get(key);
      if (!previous) {
        await detail.mutate();
        return;
      }
      const refreshKey = `refresh:${detailId}`;
      const queued = mutations.current.get(refreshKey);
      if (queued) {
        await queued;
        return;
      }
      const refreshing = previous.catch(() => undefined).then(async () => {
        mutations.current.delete(refreshKey);
        if (!disposed.current && activeDetailId.current === detailId) await detail.mutate();
      });
      mutations.current.set(key, refreshing);
      mutations.current.set(refreshKey, refreshing);
      await refreshing.finally(() => {
        if (mutations.current.get(key) === refreshing) mutations.current.delete(key);
      });
    } else {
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

  const mutateDetails = useCallback(async (id: string, command: VoteNotificationCommand | { stage: NotificationReadStage }) => {
    const homepage = cache.get('notification-list')?.data as NotificationList | undefined;
    const previousSummary = homepage?.items.find((item) => item.id === id);
    const operation = 'pollId' in command ? 'vote' : 'read';
    const body = 'pollId' in command
      ? voteNotificationCommandCodec.encodeJson(command)
      : readNotificationCommandCodec.encodeJson(command);
    const result = await request(`/api/notifications/${encodeURIComponent(id)}/${operation}`, body).then(
      (data) => ({ updated: notificationDetailsCodec.decode(data).data }),
      (error: unknown) => ({ error }),
    );
    // Only cache application waits for recovery; the POST has already settled.
    const key = `apply:${id}`;
    const application = (mutations.current.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      if (disposed.current) throw new DOMException('Notification scope closed', 'AbortError');
      if ('error' in result) {
        const { error } = result;
        if (error instanceof NotificationRequestError && (
          error.code === 'CONTENT_REVISION_CONFLICT' || error.code === 'POLL_CLOSED'
        )) {
          if (activeDetailId.current === id) await detail.mutate().catch(() => undefined);
        }
        throw error;
      }
      const { updated } = result;
      const readState = (current: Pick<NotificationDetails, 'currentStage' | 'unread'>) => {
        const currentStage = current.currentStage > updated.currentStage ? current.currentStage : updated.currentStage;
        return {
          currentStage,
          unread: !((!current.unread && current.currentStage === currentStage)
            || (!updated.unread && updated.currentStage === currentStage)),
        };
      };
      markHistoryStale();
      if (activeDetailId.current === id) {
        await detail.mutate((current) => {
          if (!current) return updated;
          if (updated.contentRevision > current.contentRevision) return { ...updated, ...readState(current) };
          const savedPoll = 'pollId' in command && current.contentRevision === updated.contentRevision
            ? updated.polls.find((poll) => poll.id === command.pollId)
            : undefined;
          const polls = savedPoll ? current.polls.map((poll) => poll.id === savedPoll.id ? savedPoll : poll) : current.polls;
          return {
            ...current,
            ...readState(current),
            polls,
            participatedPolls: polls.filter((poll) => poll.selectedOptionIds.length > 0).length,
          };
        }, { revalidate: false });
      }
      const updateSummary = (page: NotificationList): NotificationList => ({
        ...page,
        items: page.items.map((item) => item.id === id ? {
          ...item,
          ...readState(item),
          participatedPolls: 'pollId' in command ? Math.max(item.participatedPolls, updated.participatedPolls) : item.participatedPolls,
        } : item),
      });
      setHistory((pages) => {
        // Keep the viewed row if read ordering moves it beyond the refreshed homepage.
        const retained = homepage && previousSummary && !pages.some((page) => page.items.some((item) => item.id === id))
          ? [{ ...homepage, items: [previousSummary] }, ...pages]
          : pages;
        return retained.map(updateSummary);
      });
      // Replacing SWR's homepage data would cancel a newer in-flight snapshot.
      // A visible list reads its authoritative page; a hidden one waits for Back.
      if (activeListVisible.current) void mutateCache('notification-list').catch(() => undefined);
      // The POST is already committed. An unavailable count read cannot turn a
      // saved ballot/read acknowledgement into a mutation failure.
      void count.mutate().catch(() => undefined);
    });
    mutations.current.set(key, application);
    return application.finally(() => {
      if (mutations.current.get(key) === application) mutations.current.delete(key);
    });
  }, [cache, request, detail.mutate, mutateCache, count.mutate, markHistoryStale]);

  const vote = useCallback((id: string, command: VoteNotificationCommand) => {
    // Replacement order belongs to one poll, not the whole notification.
    const key = `vote:${id}:${command.pollId}`;
    const mutation = (mutations.current.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => mutateDetails(id, command));
    mutations.current.set(key, mutation);
    return mutation.finally(() => {
      if (mutations.current.get(key) === mutation) mutations.current.delete(key);
    });
  }, [mutateDetails]);
  const acknowledge = useCallback((id: string, stage: NotificationReadStage) => (
    mutateDetails(id, { stage })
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

  const items = useMemo(() => {
    const pages = list.data ? [list.data, ...history] : [];
    const seen = new Set<string>();
    return pages.flatMap((page) => page.items).filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }).sort((left, right) => {
      const leftGroup = left.pollCount > 0 && left.currentStage === 1 ? 0 : left.unread ? 1 : 2;
      const rightGroup = right.pollCount > 0 && right.currentStage === 1 ? 0 : right.unread ? 1 : 2;
      const leftReminder = left.currentStage === 2 ? left.closesAt ?? left.publishedAt : left.publishedAt;
      const rightReminder = right.currentStage === 2 ? right.closesAt ?? right.publishedAt : right.publishedAt;
      return leftGroup - rightGroup
        || rightReminder - leftReminder
        || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
    });
  }, [list.data, history]);
  return {
    items: authRejected ? [] : items,
    unreadCount: authRejected ? 0 : count.data?.unreadCount ?? 0,
    // Distinguishes a resolved zero from the pre-resolution placeholder so the
    // arrival toast can treat the first resolved count as its silent baseline.
    countLoaded: !authRejected && count.data !== undefined,
    hasMore: (historyStale.current ? list.data?.hasMore : (history.at(-1) ?? list.data)?.hasMore) ?? false,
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
