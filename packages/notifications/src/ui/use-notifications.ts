'use client';

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';

import {
  compareNotificationReminderFacts,
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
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

/** Header carrying the server record's failure ID on a failed notification response. */
const NOTIFICATION_FAILURE_ID_HEADER = 'X-DaoYuan-Failure-Id';
const FAILURE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export type NotificationRequestOperation =
  | 'read_count'
  | 'read_list'
  | 'read_history'
  | 'read_detail'
  | 'read_latest'
  | 'vote'
  | 'acknowledge'
  | 'dismiss'
  | 'restore';

/**
 * `transport`: no response arrived; `response`: a response arrived but could
 * not be decoded; `rejected`: the server returned a decoded error code.
 */
export type NotificationRequestStage = 'transport' | 'response' | 'rejected';

const WRITE_OPERATIONS: ReadonlySet<NotificationRequestOperation> = new Set(['vote', 'acknowledge', 'dismiss', 'restore']);

function isNotificationWriteOperation(operation: NotificationRequestOperation): boolean {
  return WRITE_OPERATIONS.has(operation);
}

export class NotificationRequestError extends Error {
  readonly stage: NotificationRequestStage;
  readonly operation: NotificationRequestOperation;
  /** The server record's failure ID, when the response named one. */
  readonly failureId: string | null;
  /** The ID shown to the user: the server's, or the browser report's once reported. */
  diagnosticId: string | null;
  /**
   * For an unconfirmed vote: whether the poll was reread afterwards, so it
   * shows the saved choices (`reread`), or that read failed too (`failed`).
   */
  voteRecovery: 'reread' | 'failed' | null = null;

  constructor(
    readonly code: NotificationErrorCode,
    readonly status: number | null,
    options: ErrorOptions & Readonly<{
      stage: NotificationRequestStage;
      operation: NotificationRequestOperation;
      failureId?: string | null;
    }>,
  ) {
    super(code, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NotificationRequestError';
    this.stage = options.stage;
    this.operation = options.operation;
    this.failureId = options.failureId ?? null;
    this.diagnosticId = this.failureId;
  }

  /** For a write, whether it is known not to have been applied; `null` for a read. */
  get writeOutcome(): 'not_applied' | 'unconfirmed' | null {
    return isNotificationWriteOperation(this.operation) ? notificationWriteOutcome(this) : null;
  }
}

/**
 * Whether a failed write is known not to have been applied. A lost response,
 * an undecodable one or a server error does not prove that nothing changed.
 */
export function notificationWriteOutcome(error: unknown): 'not_applied' | 'unconfirmed' {
  return error instanceof NotificationRequestError
    && error.stage === 'rejected'
    && error.status !== null
    && error.status < 500
    ? 'not_applied'
    : 'unconfirmed';
}

/** Records unexpected failures; apps pass their consented browser reporter. */
export type NotificationFailureReporting = Readonly<{
  /** Reports the failure once and returns the browser report's diagnostic ID, if any. */
  report(error: NotificationRequestError): string | null;
}>;

function isUnexpectedFailure(error: NotificationRequestError): boolean {
  if (error.stage === 'response') return true;
  if (error.status !== null && error.status >= 500) return true;
  // A read that cannot reach the server is ordinary offline state; a write is not.
  return error.stage === 'transport' && isNotificationWriteOperation(error.operation);
}

function readFailureId(headers: Headers): string | null {
  const value = headers.get(NOTIFICATION_FAILURE_ID_HEADER);
  return value !== null && FAILURE_ID_PATTERN.test(value) ? value : null;
}

function compareNotificationSummaries(left: NotificationSummary, right: NotificationSummary): number {
  const facts = (item: NotificationSummary) => ({
    id: item.id,
    voting: item.pollCount > 0,
    stage: item.currentStage,
    unread: item.unread,
    publishedAt: item.publishedAt,
    closesAt: item.closesAt,
  });
  return compareNotificationReminderFacts(facts(left), facts(right));
}

const RECOVERY_INTERVAL_MS = 1_000;

const readOptions = {
  refreshInterval: 0,
  shouldRetryOnError: false,
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  keepPreviousData: false,
  revalidateIfStale: false,
} as const;

/** Mount within the keyed account-owned SWR provider. */
export function useNotifications(
  detailId: string | null,
  listVisible: boolean,
  reporting?: NotificationFailureReporting,
) {
  const { cache, mutate: mutateCache } = useSWRConfig();
  const [authRejected, setAuthRejected] = useState(false);
  const [rejectedDetailId, setRejectedDetailId] = useState<string | null>(null);
  const [history, setHistory] = useState<NotificationList[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [dismissalPending, setDismissalPending] = useState(false);
  const [historyError, setHistoryError] = useState<unknown>();
  const historyStale = useRef(false);
  const historyGeneration = useRef(0);
  const pendingHistory = useRef<number | null>(null);
  const activeDetailId = useRef(detailId);
  const activeListVisible = useRef(listVisible);
  const feedRecovery = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const detailRecovery = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requests = useRef(new Set<AbortController>());
  const mutations = useRef(new Map<string, Promise<void>>());
  const dismissalWrites = useRef(0);
  const dismissals = useRef(new Map<string, {
    summary: NotificationSummary;
    optimisticallyRead: boolean;
  }>());
  const disposed = useRef(false);
  const reportingRef = useRef(reporting);
  // Background reads repeat; each kind of read failure is reported once per scope.
  const reportedReads = useRef(new Set<string>());
  // The detail whose subscription has settled and been followed by a read.
  const settledDetailRead = useRef<string | null>(null);
  // Whether both feed subscriptions have settled and been followed by a read.
  const settledFeedRead = useRef(false);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      clearTimeout(feedRecovery.current);
      feedRecovery.current = undefined;
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
    };
  }, []);
  useLayoutEffect(() => {
    activeDetailId.current = detailId;
    activeListVisible.current = listVisible;
    reportingRef.current = reporting;
  }, [detailId, listVisible, reporting]);
  useEffect(() => () => {
    clearTimeout(detailRecovery.current);
    detailRecovery.current = undefined;
  }, [detailId]);

  const fail = useCallback((error: NotificationRequestError): NotificationRequestError => {
    if (!isUnexpectedFailure(error)) return error;
    if (!isNotificationWriteOperation(error.operation)) {
      const key = `${error.operation}:${error.stage}:${error.status ?? 'none'}`;
      if (reportedReads.current.has(key)) return error;
      reportedReads.current.add(key);
    }
    try {
      const reportedId = reportingRef.current?.report(error) ?? null;
      // The server's ID names the record operators look up; the browser report reuses it.
      error.diagnosticId = error.failureId ?? reportedId;
    } catch {
      // Reporting must not replace the failure the user sees.
    }
    return error;
  }, []);

  const request = useCallback(async <T>(
    url: string,
    operation: NotificationRequestOperation,
    decode: (data: unknown) => T,
    body?: string,
  ): Promise<T> => {
    if (disposed.current) throw new DOMException('Notification scope closed', 'AbortError');
    const controller = new AbortController();
    requests.current.add(controller);
    const closed = () => controller.signal.aborted || disposed.current;
    try {
      let response: Response;
      try {
        response = await fetch(url, {
          method: body === undefined ? 'GET' : 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
          ...(body === undefined ? {} : {
            headers: { 'Content-Type': 'application/json' },
            body,
          }),
        });
      } catch (cause) {
        if (closed()) throw new DOMException('Notification scope closed', 'AbortError');
        throw fail(new NotificationRequestError('UNAVAILABLE', null, { stage: 'transport', operation, cause }));
      }
      if (closed()) {
        throw new DOMException('Notification scope closed', 'AbortError');
      }
      if (response.status === 401) setAuthRejected(true);
      const failureId = readFailureId(response.headers);
      let data: unknown;
      try {
        data = await response.json();
      } catch (cause) {
        if (closed()) throw new DOMException('Notification scope closed', 'AbortError');
        // A proxy error page or a cut-off body is a response, not a business rejection.
        throw fail(new NotificationRequestError('UNAVAILABLE', response.status, { stage: 'response', operation, failureId, cause }));
      }
      if (closed()) {
        throw new DOMException('Notification scope closed', 'AbortError');
      }
      if (!response.ok) {
        const error = notificationErrorCodec.safeDecode(data);
        throw fail(error.success
          ? new NotificationRequestError(error.data.data.code, response.status, { stage: 'rejected', operation, failureId })
          : new NotificationRequestError('UNAVAILABLE', response.status, { stage: 'response', operation, failureId, cause: error.error }));
      }
      try {
        return decode(data);
      } catch (cause) {
        throw fail(new NotificationRequestError('UNAVAILABLE', response.status, { stage: 'response', operation, failureId, cause }));
      }
    } finally {
      requests.current.delete(controller);
    }
  }, [fail]);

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
    clearTimeout(feedRecovery.current);
    feedRecovery.current = undefined;
    if (feedsSubscribed) settledFeedRead.current = true;
    markHistoryStale();
    // Mutation completion refreshes both snapshots after all queued dismiss/Undo writes.
    if (dismissalWrites.current > 0) return;
    void count.mutate().catch(() => undefined);
    if (listVisible) void list.mutate().catch(() => undefined);
  });
  const refreshDetail = useEffectEvent(() => {
    clearTimeout(detailRecovery.current);
    detailRecovery.current = undefined;
    if (!detailId) return;
    if (detailReady) settledDetailRead.current = detailId;
    void refresh().catch(() => undefined);
  });
  const recoverFeeds = useEffectEvent(() => {
    if (feedRecovery.current === undefined) feedRecovery.current = setTimeout(refreshFeeds, RECOVERY_INTERVAL_MS);
  });
  const recoverDetail = useEffectEvent(() => {
    if (detailId && detailRecovery.current === undefined) detailRecovery.current = setTimeout(refreshDetail, RECOVERY_INTERVAL_MS);
  });
  const stopForAuth = useCallback(() => setAuthRejected(true), []);
  const globalReady = useChangedSocket(authRejected ? null : '/api/notifications/socket/global', refreshFeeds, recoverFeeds, stopForAuth);
  const accountReady = useChangedSocket(authRejected ? null : '/api/notifications/socket/account', refreshFeeds, recoverFeeds, stopForAuth);
  const detailReady = useChangedSocket(
    detailId && !authRejected && rejectedDetailId !== detailId ? `/api/notifications/socket/detail/${encodeURIComponent(detailId)}` : null,
    refreshDetail,
    recoverDetail,
    stopForAuth,
  );
  const feedsSubscribed = !authRejected && globalReady && accountReady;
  // Feed activations read at once instead of waiting for their subscriptions.
  const count = useSWR(
    authRejected ? null : 'notification-unread-count',
    async () => request('/api/notifications/unread-count', 'read_count', (data) => notificationUnreadCountCodec.decode(data).data),
    readOptions,
  );
  const list = useSWR<NotificationList>(
    !authRejected && listVisible ? 'notification-list' : null,
    async () => request('/api/notifications?page=0', 'read_list', (data) => notificationListCodec.decode(data).data),
    readOptions,
  );
  // Each activation reads at once instead of waiting for its subscription.
  const detail = useSWR<NotificationDetails>(
    !authRejected && detailId ? ['notification-detail', detailId] : null,
    async ([, id]: readonly [string, string]) => {
      try {
        const details = await request(
          `/api/notifications/${encodeURIComponent(id)}`,
          'read_detail',
          (data) => notificationDetailsCodec.decode(data).data,
        );
        setRejectedDetailId((rejected) => rejected === id ? null : rejected);
        return details;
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
      if (dismissalWrites.current > 0) return;
      discardHistory();
      await Promise.all([count.mutate(), listVisible ? list.mutate() : undefined]);
    }
  }, [count.mutate, list.mutate, detail.mutate, detailId, listVisible, discardHistory]);

  useEffect(() => {
    if (!listVisible) return;
    markHistoryStale();
    // A first key activation loads its snapshot. Reopening uses an explicit read.
    if (list.data && dismissalWrites.current === 0) void list.mutate().catch(() => undefined);
  }, [listVisible, list.mutate, markHistoryStale]);

  useEffect(() => {
    // Feed reads that started before both subscriptions settled can miss a
    // change committed in between. Once none is in flight, one more read covers it.
    if (!feedsSubscribed || settledFeedRead.current || count.isValidating || list.isValidating) return;
    refreshFeeds();
  }, [feedsSubscribed, count.isValidating, list.isValidating]);

  useEffect(() => {
    // A first activation loads its snapshot. A cached one is reread at once.
    if (detailId && detail.data) refreshDetail();
  }, [detailId]);

  useEffect(() => {
    if (!detailId || !detailReady) {
      settledDetailRead.current = null;
      return;
    }
    // A read that started before the subscription settled can miss a change
    // committed in between. Once no read is in flight, one more read covers it.
    if (authRejected || rejectedDetailId === detailId || settledDetailRead.current === detailId || detail.isValidating) return;
    refreshDetail();
  }, [detailId, detailReady, detail.isValidating, authRejected, rejectedDetailId]);

  useEffect(() => {
    if (authRejected) {
      clearTimeout(feedRecovery.current);
      clearTimeout(detailRecovery.current);
      feedRecovery.current = undefined;
      detailRecovery.current = undefined;
      return;
    }
    function recover() {
      if (document.visibilityState === 'hidden') return;
      // Both feed channels and tab/network events recover one HTTP snapshot.
      recoverFeeds();
      recoverDetail();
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

  /**
   * Reads a detail and stores it, resolving whether the read succeeded. SWR's
   * own revalidation resolves either way, so it cannot tell a caller that.
   */
  const rereadDetail = useCallback(async (id: string): Promise<boolean> => {
    try {
      const fresh = await request(
        `/api/notifications/${encodeURIComponent(id)}`,
        'read_detail',
        (data) => notificationDetailsCodec.decode(data).data,
      );
      if (!disposed.current && activeDetailId.current === id) await detail.mutate(fresh, { revalidate: false });
      return true;
    } catch {
      return false;
    }
  }, [request, detail.mutate]);

  const mutateDetails = useCallback(async (id: string, command: VoteNotificationCommand | { stage: NotificationReadStage }) => {
    const homepage = cache.get('notification-list')?.data as NotificationList | undefined;
    const previousSummary = homepage?.items.find((item) => item.id === id);
    const operation = 'pollId' in command ? 'vote' : 'read';
    const body = 'pollId' in command
      ? voteNotificationCommandCodec.encodeJson(command)
      : readNotificationCommandCodec.encodeJson(command);
    const result = await request(
      `/api/notifications/${encodeURIComponent(id)}/${operation}`,
      operation === 'vote' ? 'vote' : 'acknowledge',
      (data) => notificationDetailsCodec.decode(data).data,
      body,
    ).then(
      (updated) => ({ updated }),
      (error: unknown) => ({ error }),
    );
    // Only cache application waits for recovery; the POST has already settled.
    const key = `apply:${id}`;
    const application = (mutations.current.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      if (disposed.current) throw new DOMException('Notification scope closed', 'AbortError');
      if ('error' in result) {
        const { error } = result;
        const rereadPoll = error instanceof NotificationRequestError && (
          error.code === 'CONTENT_REVISION_CONFLICT' || error.code === 'POLL_CLOSED'
        );
        if (operation === 'vote' && notificationWriteOutcome(error) === 'unconfirmed') {
          // A vote that may have been saved shows the poll's saved choices only
          // when they could be read; otherwise its outcome stays unknown.
          const reread = await rereadDetail(id);
          if (error instanceof NotificationRequestError) error.voteRecovery = reread ? 'reread' : 'failed';
        } else if (rereadPoll && activeDetailId.current === id) {
          await detail.mutate().catch(() => undefined);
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
      if (activeListVisible.current && dismissalWrites.current === 0) void mutateCache('notification-list').catch(() => undefined);
      // A ballot cannot change the unread count. The POST is already committed,
      // so an unavailable count read cannot turn a read into a mutation failure.
      if (operation === 'read' && dismissalWrites.current === 0) void count.mutate().catch(() => undefined);
    });
    mutations.current.set(key, application);
    return application.finally(() => {
      if (mutations.current.get(key) === application) mutations.current.delete(key);
    });
  }, [cache, request, detail.mutate, mutateCache, count.mutate, markHistoryStale, rereadDetail]);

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

  const setDismissed = useCallback((summary: NotificationSummary, dismissed: boolean) => {
    const id = summary.id;
    let saved = dismissals.current.get(id);
    if (!saved) {
      saved = { summary, optimisticallyRead: !summary.unread };
      dismissals.current.set(id, saved);
    }
    const record = saved;
    dismissalWrites.current += 1;
    setDismissalPending(true);
    markHistoryStale();

    const updateList = (hidden: boolean, unread: boolean) => {
      const summary = { ...record.summary, unread };
      void mutateCache<NotificationList>('notification-list', (page) => page ? {
        ...page,
        dismissedIds: hidden
          ? [...(page.dismissedIds ?? []).filter((dismissedId) => dismissedId !== id), id]
          : (page.dismissedIds ?? []).filter((dismissedId) => dismissedId !== id),
        items: page.items.filter((item) => item.id !== id),
      } : page, { revalidate: false });
      // Restored/read rows may sort beyond the homepage; retain them like acknowledged rows.
      setHistory((pages) => [
        ...(hidden ? [] : [{ page: 0, hasMore: false, items: [summary] }]),
        ...pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== id) })),
      ]);
    };
    updateList(dismissed, false);
    const reduceCount = dismissed && !record.optimisticallyRead;
    if (reduceCount) {
      record.optimisticallyRead = true;
      void count.mutate((current) => current ? { unreadCount: Math.max(0, current.unreadCount - 1) } : current, { revalidate: false });
    }

    const key = `dismiss:${id}`;
    const mutation = (mutations.current.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      try {
        await request(
          `/api/notifications/${encodeURIComponent(id)}/dismiss`,
          dismissed ? 'dismiss' : 'restore',
          (data) => dismissNotificationResultCodec.decode(data),
          dismissNotificationCommandCodec.encodeJson({ dismissed }),
        );
        if (dismissed) record.summary = { ...record.summary, unread: false };
        else if (mutations.current.get(key) === mutation && record.summary.unread) updateList(false, true);
      } catch (error) {
        if (!disposed.current) {
          if (mutations.current.get(key) === mutation) {
            updateList(!dismissed, record.summary.unread);
          }
          if (reduceCount) {
            record.optimisticallyRead = !record.summary.unread;
            void count.mutate((current) => current ? { unreadCount: current.unreadCount + 1 } : current, { revalidate: false });
          }
        }
        throw error;
      } finally {
        dismissalWrites.current -= 1;
        if (!disposed.current && dismissalWrites.current === 0) {
          setDismissalPending(false);
          void count.mutate().catch(() => undefined);
          if (activeListVisible.current) void mutateCache('notification-list').catch(() => undefined);
        }
      }
    });
    mutations.current.set(key, mutation);
    return mutation.finally(() => {
      if (mutations.current.get(key) === mutation) {
        mutations.current.delete(key);
        dismissals.current.delete(id);
      }
    });
  }, [markHistoryStale, mutateCache, count.mutate, request]);
  const dismiss = useCallback((item: NotificationSummary) => setDismissed(item, true), [setDismissed]);
  const restore = useCallback((item: NotificationSummary) => {
    const homepage = cache.get('notification-list')?.data as NotificationList | undefined;
    if (!dismissals.current.has(item.id) && !homepage?.dismissedIds?.includes(item.id)) return Promise.resolve();
    return setDismissed({ ...item, unread: false }, false);
  }, [cache, setDismissed]);

  // Imperative one-shot read for the arrival toast. Never touches SWR caches.
  const readLatest = useCallback(async (): Promise<NotificationSummary[]> => {
    const page = await request('/api/notifications?page=0', 'read_latest', (data) => notificationListCodec.decode(data).data);
    return page.items;
  }, [request]);

  const loadMore = useCallback(async () => {
    const generation = historyGeneration.current;
    const previous = historyStale.current ? list.data : history.at(-1) ?? list.data;
    if (!listVisible || dismissalWrites.current > 0 || list.isValidating || !previous?.hasMore || pendingHistory.current === generation) return;
    if (historyStale.current) {
      historyStale.current = false;
      setHistory([]);
    }
    pendingHistory.current = generation;
    setLoadingMore(true);
    setHistoryError(undefined);
    try {
      const page = await request(
        `/api/notifications?page=${previous.page + 1}`,
        'read_history',
        (data) => notificationListCodec.decode(data).data,
      );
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
    const dismissedIds = new Set(list.data?.dismissedIds ?? []);
    const seen = new Set<string>();
    return pages.flatMap((page) => page.items).filter((item) => {
      if (dismissedIds.has(item.id) || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }).sort(compareNotificationSummaries);
  }, [list.data, history]);
  return {
    items: authRejected ? [] : items,
    unreadCount: authRejected ? 0 : count.data?.unreadCount ?? 0,
    // Arrival baselines require a resolved count, excluding optimistic dismiss/Undo changes.
    countLoaded: !authRejected && count.data !== undefined && !dismissalPending,
    hasMore: (historyStale.current ? list.data?.hasMore : (history.at(-1) ?? list.data)?.hasMore) ?? false,
    loading: !authRejected && list.isLoading,
    loadingMore: loadingMore || list.isValidating,
    error: (list.error as unknown) ?? historyError,
    // SWR keeps earlier data through a failed read; a rejected detail is no longer visible.
    detail: authRejected || (detailId !== null && rejectedDetailId === detailId) ? undefined : detail.data,
    detailLoading: Boolean(detailId) && !authRejected && detail.isLoading,
    detailError: detail.error as unknown,
    authRejected,
    loadMore,
    refresh,
    readLatest,
    vote,
    rereadDetail,
    acknowledge,
    dismiss,
    restore,
  };
}

export type NotificationsClient = ReturnType<typeof useNotifications>;
