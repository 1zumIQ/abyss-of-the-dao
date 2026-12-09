import { z } from 'zod';
import {
  NOTIFICATION_PATHS,
  compareNotificationReminderFacts,
  getNotificationStage,
  notificationDetailResponseSchema,
  notificationFeedFrameSchema,
  notificationFeedPageSchema,
  notificationMarkSchema,
  notificationUserFrameSchema,
  notificationUserSnapshotSchema,
  type NotificationDetailResponse,
  type NotificationDetails,
  type NotificationFeedFrame,
  type NotificationFeedPage,
  type NotificationMark,
  type NotificationReadStage,
  type NotificationRow,
  type NotificationSummary,
  type NotificationUserFrame,
  type NotificationUserSnapshot,
  type VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';

import { NotificationChannel, NotificationTicketSource } from './notification-channel';
import {
  NotificationRequestError,
  isBrowserReportedNotificationFailure,
  notificationWriteOutcome,
  type NotificationFailureRecorder,
} from './notification-request-error';

const CONNECT_DELAY_MS = 3_000;
const ARRIVAL_FLUSH_MS = 200;
const MAX_TIMER_MS = 2 ** 31 - 1;
const BADGE_KEY = 'daoyuan:notification-badge';
const cachedBadgeSchema = z.object({ scope: z.string(), count: z.number().int().nonnegative() });

type FeedRow = NotificationFeedPage['rows'][number];
type Cursor = NotificationFeedPage['next'];
type ArrivalListener = (arrivals: readonly NotificationSummary[]) => void;

/** A rejection says the notice is gone; any other failed reread leaves the last good copy readable. */
function isDetailGone(error: unknown): boolean {
  return error instanceof NotificationRequestError && (error.code === 'NOT_FOUND');
}

export type NotificationStoreView = Readonly<{
  items: readonly NotificationSummary[];
  unreadCount: number;
  countLoaded: boolean;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: unknown;
  detail: NotificationDetails | undefined;
  detailLoading: boolean;
  detailError: unknown;
  authRejected: boolean;
}>;

/**
 * The browser side of the client join: the feed says what exists and the user
 * socket says what this account has seen, and only here do the two meet. Reminder
 * stage comes from `closesAt` and the server clock, so a deadline needs no server
 * wakeup or broadcast.
 */
export class NotificationStore {
  private readonly listeners = new Set<() => void>();
  private readonly arrivalListeners = new Set<ArrivalListener>();
  private readonly feed: NotificationChannel<NotificationFeedFrame>;
  private readonly user: NotificationChannel<NotificationUserFrame>;

  private rows = new Map<string, FeedRow>();
  private marks = new Map<string, NotificationMark>();
  private history: FeedRow[] = [];
  private next: Cursor = null;
  private historyNext: Cursor = null;
  private historyGeneration = 0;
  private feedReady = false;
  private userReady = false;
  private clockOffset = 0;
  private cachedBadge: number | null;

  private listVisible = false;
  private listError: unknown;
  private historyError: unknown;
  private loadingMore = false;
  private authRejected = false;

  private detailId: string | null = null;
  private readonly details = new Map<string, NotificationDetailResponse>();
  private detailLoading = false;
  private detailError: unknown;
  private detailGeneration = 0;

  private running = false;
  private deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingArrivals: NotificationSummary[] = [];
  private arrivalTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly announced = new Set<string>();
  private view: NotificationStoreView;

  constructor(
    private readonly scope: string,
    private readonly reporting?: NotificationFailureRecorder,
  ) {
    this.cachedBadge = this.readCachedBadge();
    const tickets = new NotificationTicketSource();
    const common = {
      onAuthRejected: () => {
        this.authRejected = true;
        this.publish();
      },
      onUnavailable: () => {
        if (this.feedReady && this.userReady) return;
        this.listError = new NotificationRequestError('UNAVAILABLE', null, { stage: 'transport', operation: 'read_list' });
        this.publish();
      },
    };
    this.feed = new NotificationChannel(NOTIFICATION_PATHS.feed, tickets, {
      ...common,
      frameSchema: notificationFeedFrameSchema,
      onFrame: (frame) => this.receiveFeed(frame),
    });
    this.user = new NotificationChannel(NOTIFICATION_PATHS.user, tickets, {
      ...common,
      frameSchema: notificationUserFrameSchema,
      onFrame: (frame) => this.receiveUser(frame),
    });
    this.view = this.buildView();
  }

  start(): void {
    this.running = true;
    this.scheduleDeadline();
    this.feed.start(CONNECT_DELAY_MS);
    this.user.start(CONNECT_DELAY_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
    if (this.listVisible || this.detailId) this.connectNow();
  }

  stop(): void {
    this.running = false;
    this.feed.stop();
    this.user.stop();
    document.removeEventListener('visibilitychange', this.onVisibility);
    clearTimeout(this.deadlineTimer);
    clearTimeout(this.arrivalTimer);
    this.arrivalTimer = undefined;
    this.pendingArrivals = [];
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getView = () => this.view;

  readonly subscribeArrivals = (listener: ArrivalListener) => {
    this.arrivalListeners.add(listener);
    return () => { this.arrivalListeners.delete(listener); };
  };

  setSurface(detailId: string | null, listVisible: boolean): void {
    const detailChanged = detailId !== this.detailId;
    const listChanged = listVisible !== this.listVisible;
    if (!detailChanged && !listChanged) return;
    this.detailId = detailId;
    this.listVisible = listVisible;
    if (detailId || listVisible) this.connectNow();
    if (detailChanged) {
      this.detailError = undefined;
      if (detailId) void this.readDetail(detailId).catch(() => undefined);
      else this.detailLoading = false;
    }
    this.publish();
  }

  private connectNow(): void {
    this.feed.connectNow();
    this.user.connectNow();
  }

  private readonly onVisibility = () => {
    if (document.visibilityState !== 'hidden') this.publish();
  };

  private now(): number {
    return Date.now() + this.clockOffset;
  }

  private receiveFeed(frame: Exclude<NotificationFeedFrame, Readonly<{ type: 'res' }>>): void {
    switch (frame.type) {
      case 'hello':
        this.applyFeedPage(frame);
        break;
      case 'upsert':
        this.applyUpsert(frame.row);
        break;
      case 'remove':
        this.rows.delete(frame.id);
        this.history = this.history.filter((row) => row.id !== frame.id);
        this.details.delete(frame.id);
        if (frame.id === this.detailId) {
          this.detailError = new NotificationRequestError('NOT_FOUND', 404, { stage: 'rejected', operation: 'read_detail' });
        }
        break;
      case 'voted': {
        const row = this.rows.get(frame.id);
        if (row) this.rows.set(frame.id, { ...row, participatedPolls: frame.participatedPolls });
        break;
      }
    }
    this.publish();
  }

  private applyFeedPage(page: NotificationFeedPage): void {
    this.clockOffset = page.now - Date.now();
    this.rows = new Map(page.rows.map((row) => [row.id, row]));
    this.next = page.next;
    // History rows were read from an older timeline; the next Load more starts over.
    this.history = [];
    this.historyNext = null;
    this.historyError = undefined;
    this.historyGeneration += 1;
    this.feedReady = true;
    if (this.userReady) this.listError = undefined;
    this.baselineAnnouncements();
    if (this.detailId) void this.readDetail(this.detailId).catch(() => undefined);
  }

  private applyUpsert(row: NotificationRow): void {
    const existing = this.rows.get(row.id);
    if (row.id === this.detailId && this.details.get(row.id)?.contentRevision !== row.revision) {
      void this.readDetail(row.id).catch(() => undefined);
    }
    // An edit to a row older than the window stays history: it is no arrival and no badge.
    if (!existing && this.next !== null && (row.closesAt ?? row.publishedAt) < this.next.sortAt) {
      this.history = this.history.map((known) => known.id === row.id ? { ...row, participatedPolls: known.participatedPolls } : known);
      return;
    }
    this.rows.set(row.id, { ...row, participatedPolls: existing?.participatedPolls ?? 0 });
    if (!existing) this.announceIfUnread(row.id);
  }

  private receiveUser(frame: Exclude<NotificationUserFrame, Readonly<{ type: 'res' }>>): void {
    if (frame.type === 'hello') this.applyUserSnapshot(frame);
    else this.marks.set(frame.mark.id, frame.mark);
    this.publish();
  }

  private applyUserSnapshot(snapshot: NotificationUserSnapshot): void {
    this.clockOffset = snapshot.now - Date.now();
    this.marks = new Map(snapshot.marks.map((mark) => [mark.id, mark]));
    this.userReady = true;
    if (this.feedReady) this.listError = undefined;
    this.baselineAnnouncements();
  }

  /** Anything already unread when both snapshots land is history, not an arrival. */
  private baselineAnnouncements(): void {
    if (!this.feedReady || !this.userReady) return;
    const now = this.now();
    for (const row of this.rows.values()) {
      this.announced.add(`${row.id}:${getNotificationStage(row.closesAt, now)}`);
    }
  }

  private announceIfUnread(id: string): void {
    if (!this.feedReady || !this.userReady) return;
    const row = this.rows.get(id);
    if (!row) return;
    const summary = this.toSummary(row, this.now(), true);
    const key = `${id}:${summary.currentStage}`;
    if (!summary.unread || this.announced.has(key)) return;
    this.announced.add(key);
    this.pendingArrivals.push(summary);
    this.arrivalTimer ??= setTimeout(() => {
      this.arrivalTimer = undefined;
      const arrivals = this.pendingArrivals;
      this.pendingArrivals = [];
      for (const listener of this.arrivalListeners) listener(arrivals);
    }, ARRIVAL_FLUSH_MS);
  }

  /** History rows sit outside the read-state window, so they always show as read. */
  private toSummary(row: FeedRow, now: number, inWindow: boolean): NotificationSummary {
    const currentStage = getNotificationStage(row.closesAt, now);
    return {
      id: row.id,
      title: row.title,
      audience: row.audience,
      pollCount: row.pollCount,
      currentStage,
      unread: inWindow && (this.marks.get(row.id)?.readStage ?? 0) < currentStage,
      participatedPolls: row.participatedPolls,
      publishedAt: row.publishedAt,
      closesAt: row.closesAt,
    };
  }

  private buildView(): NotificationStoreView {
    const now = this.now();
    const ready = this.feedReady && this.userReady;
    const visible = (id: string) => !this.marks.get(id)?.dismissed;
    const windowRows = [...this.rows.values()].filter((row) => visible(row.id));
    const windowItems = ready
      ? windowRows.map((row) => this.toSummary(row, now, true)).sort((left, right) => compareNotificationReminderFacts(
        { ...left, voting: left.pollCount > 0, stage: left.currentStage },
        { ...right, voting: right.pollCount > 0, stage: right.currentStage },
      ))
      : [];
    const historyItems = this.history
      .filter((row) => visible(row.id) && !this.rows.has(row.id))
      .map((row) => this.toSummary(row, now, false));
    const unreadCount = ready ? windowItems.filter((item) => item.unread).length : this.cachedBadge ?? 0;
    const response = this.detailId ? this.details.get(this.detailId) : undefined;
    return {
      items: this.authRejected ? [] : [...windowItems, ...historyItems],
      unreadCount: this.authRejected ? 0 : unreadCount,
      countLoaded: !this.authRejected && ready,
      hasMore: ready && (this.history.length > 0 ? this.historyNext : this.next) !== null,
      loading: !this.authRejected && this.listVisible && !ready && this.listError === undefined,
      loadingMore: this.loadingMore,
      error: this.listError ?? this.historyError,
      detail: this.authRejected || isDetailGone(this.detailError) || !response ? undefined : this.toDetails(response, now),
      detailLoading: !this.authRejected && this.detailId !== null && this.detailLoading,
      detailError: this.detailError,
      authRejected: this.authRejected,
    };
  }

  private toDetails(response: NotificationDetailResponse, now: number): NotificationDetails {
    const currentStage = getNotificationStage(response.closesAt, now);
    return {
      ...response,
      currentStage,
      unread: this.rows.has(response.id) && (this.marks.get(response.id)?.readStage ?? 0) < currentStage,
    };
  }

  private publish(): void {
    this.view = this.buildView();
    if (this.view.countLoaded) this.writeCachedBadge(this.view.unreadCount);
    this.scheduleDeadline();
    for (const listener of this.listeners) listener();
  }

  /** One timer for the nearest deadline: it re-derives stages and announces the results reminder. */
  private scheduleDeadline(): void {
    clearTimeout(this.deadlineTimer);
    if (!this.running) return;
    const now = this.now();
    let nearest: number | null = null;
    for (const row of this.rows.values()) {
      if (row.closesAt !== null && row.closesAt > now && (nearest === null || row.closesAt < nearest)) nearest = row.closesAt;
    }
    if (nearest === null) return;
    const closing = nearest;
    this.deadlineTimer = setTimeout(() => {
      // After a sleep several deadlines can pass at once; announcing is deduplicated by stage.
      const passed = (row: FeedRow | undefined) => row?.closesAt != null && row.closesAt <= this.now();
      for (const row of this.rows.values()) {
        if (passed(row)) this.announceIfUnread(row.id);
      }
      if (this.detailId && passed(this.rows.get(this.detailId))) {
        void this.readDetail(this.detailId).catch(() => undefined);
      }
      this.publish();
    }, Math.min(closing - now, MAX_TIMER_MS));
  }

  private readCachedBadge(): number | null {
    try {
      const cached = cachedBadgeSchema.safeParse(JSON.parse(localStorage.getItem(BADGE_KEY) ?? 'null'));
      return cached.success && cached.data.scope === this.scope ? cached.data.count : null;
    } catch {
      return null;
    }
  }

  private writeCachedBadge(count: number): void {
    if (this.cachedBadge === count) return;
    this.cachedBadge = count;
    try {
      localStorage.setItem(BADGE_KEY, JSON.stringify({ scope: this.scope, count }));
    } catch {
      // The badge just starts from zero on the next page.
    }
  }

  /** Adds the diagnostic ID the failure UI shows, reporting anything unexpected once. */
  private reported<Failure>(error: Failure): Failure {
    if (error instanceof NotificationRequestError && isBrowserReportedNotificationFailure(error) && error.diagnosticId === null) {
      error.diagnosticId = this.reporting?.report(error) ?? null;
    }
    return error;
  }

  private async readDetail(id: string): Promise<void> {
    const generation = ++this.detailGeneration;
    this.detailLoading = !this.details.has(id);
    this.publish();
    try {
      const response = await this.feed.request('read_detail', { op: 'detail', notificationId: id }, notificationDetailResponseSchema);
      this.details.set(id, response);
      if (generation === this.detailGeneration) {
        this.detailError = undefined;
        this.detailLoading = false;
      }
    } catch (error) {
      if (generation === this.detailGeneration) {
        this.detailError = this.reported(error);
        this.detailLoading = false;
        this.publish();
      }
      throw error;
    }
    this.publish();
  }

  readonly refresh = async (): Promise<void> => {
    this.connectNow();
    try {
      // Each applies on arrival, so it cannot overwrite an event that follows it on its socket.
      await Promise.all([
        this.feed.request('read_list', { op: 'snapshot' }, notificationFeedPageSchema).then((page) => {
          this.applyFeedPage(page);
          this.publish();
        }),
        this.user.request('read_list', { op: 'snapshot' }, notificationUserSnapshotSchema).then((snapshot) => {
          this.applyUserSnapshot(snapshot);
          this.publish();
        }),
      ]);
      this.listError = undefined;
    } catch (error) {
      this.listError = this.reported(error);
    }
    this.publish();
  };

  readonly loadMore = async (): Promise<void> => {
    const before = this.history.length > 0 ? this.historyNext : this.next;
    if (this.loadingMore || before === null) return;
    const generation = this.historyGeneration;
    this.loadingMore = true;
    this.historyError = undefined;
    this.publish();
    try {
      const page = await this.feed.request('read_history', { op: 'page', before }, notificationFeedPageSchema);
      // A snapshot that landed meanwhile moved the cursor; this page could leave a gap.
      if (generation === this.historyGeneration) {
        const seen = new Set(this.history.map((row) => row.id));
        this.history = [...this.history, ...page.rows.filter((row) => !seen.has(row.id))];
        this.historyNext = page.next;
      }
    } catch (error) {
      const failure = this.reported(error);
      if (generation === this.historyGeneration) this.historyError = failure;
    } finally {
      this.loadingMore = false;
      this.publish();
    }
  };

  readonly vote = async (id: string, command: VoteNotificationCommand): Promise<void> => {
    try {
      const response = await this.feed.request('vote', { op: 'vote', notificationId: id, vote: command }, notificationDetailResponseSchema);
      this.details.set(id, response);
      const row = this.rows.get(id);
      if (row) this.rows.set(id, { ...row, participatedPolls: response.participatedPolls });
      this.publish();
    } catch (error) {
      const failure = this.reported(error);
      if (failure instanceof NotificationRequestError) {
        if (notificationWriteOutcome(failure) === 'unconfirmed') {
          failure.voteRecovery = await this.rereadDetail(id) ? 'reread' : 'failed';
        } else if (failure.code === 'CONTENT_REVISION_CONFLICT' || failure.code === 'POLL_CLOSED') {
          await this.rereadDetail(id);
        }
      }
      throw failure;
    }
  };

  readonly rereadDetail = async (id: string): Promise<boolean> => {
    try {
      await this.readDetail(id);
      return true;
    } catch {
      return false;
    }
  };

  readonly acknowledge = async (id: string, stage: NotificationReadStage): Promise<void> => {
    try {
      const mark = await this.user.request('acknowledge', { op: 'read', notificationId: id, stage }, notificationMarkSchema);
      this.marks.set(mark.id, mark);
      this.publish();
    } catch (error) {
      throw this.reported(error);
    }
  };

  /** A history row has no read state to keep, and an open poll stays on the list. */
  readonly canDismiss = (id: string): boolean => this.rows.has(id);

  readonly dismiss = async (item: NotificationSummary): Promise<void> => {
    const stage = item.currentStage;
    const previous = this.marks.get(item.id);
    const optimistic: NotificationMark = { id: item.id, readStage: Math.max(previous?.readStage ?? 0, stage) as NotificationMark['readStage'], dismissed: true };
    this.marks.set(item.id, optimistic);
    this.publish();
    try {
      const mark = await this.user.request('dismiss', { op: 'dismiss', notificationId: item.id, stage }, notificationMarkSchema);
      this.marks.set(mark.id, mark);
    } catch (error) {
      // A mark that landed meanwhile, such as another tab's read, is newer than either.
      if (this.marks.get(item.id) === optimistic) {
        if (previous) this.marks.set(item.id, previous);
        else this.marks.delete(item.id);
      }
      this.publish();
      throw this.reported(error);
    }
    this.publish();
  };

  readonly restore = async (item: NotificationSummary): Promise<void> => {
    const previous = this.marks.get(item.id);
    const optimistic = previous && { ...previous, dismissed: false };
    if (optimistic) this.marks.set(item.id, optimistic);
    this.publish();
    try {
      const mark = await this.user.request('restore', { op: 'restore', notificationId: item.id }, notificationMarkSchema);
      this.marks.set(mark.id, mark);
    } catch (error) {
      if (previous && this.marks.get(item.id) === optimistic) this.marks.set(item.id, previous);
      this.publish();
      throw this.reported(error);
    }
    this.publish();
  };
}
