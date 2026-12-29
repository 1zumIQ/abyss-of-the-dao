import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as FiberSet from 'effect/FiberSet';
import * as Scope from 'effect/Scope';
import * as z from 'zod';

import { listen } from '@daoyuan/effect-kit/dom';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { failWithRaisedDefects, fork, liveRunner, raiseDefects, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  NOTIFICATION_PATHS,
  NOTIFICATION_WINDOW_SIZE,
  compareNotificationReminders,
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
  type NotificationFeedRequest,
  type NotificationMark,
  type NotificationReadStage,
  type NotificationRow,
  type NotificationSummary,
  type NotificationUserFrame,
  type NotificationUserRequest,
  type NotificationUserSnapshot,
  type VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';

import { connectionRequestError, type NotificationConnectionFailure } from './connection-failure';
import { NotificationChannel, NotificationTicketSource } from './notification-channel';
import {
  NotificationRequestError,
  isBrowserReportedNotificationFailure,
  notificationWriteOutcome,
  type NotificationFailureRecorder,
} from './notification-request-error';

const CONNECT_DELAY_MS = 3_000;
const ARRIVAL_FLUSH_MS = 200;
const BADGE_KEY = 'daoyuan:notification-badge';
const cachedBadgeSchema = z.object({ scope: z.string(), count: z.number().int().nonnegative() });

type FeedRow = NotificationFeedPage['rows'][number];
type Cursor = NotificationFeedPage['next'];
type ArrivalListener = (arrivals: readonly NotificationSummary[]) => void;

/** Match the feed's (sort_at, id) descending cursor order before ranking reminders. */
function feedCursor(row: NotificationRow): NonNullable<Cursor> {
  return { sortAt: row.closesAt ?? row.publishedAt, id: row.id };
}

function beforeCursor(row: NotificationRow, cursor: NonNullable<Cursor>): boolean {
  const time = row.closesAt ?? row.publishedAt;
  return time < cursor.sortAt || (time === cursor.sortAt && row.id < cursor.id);
}

/** What one `start` holds until `stop`: page listeners, both timers and background reads. */
type Run = Readonly<{
  scope: Scope.Closeable;
  deadline: FiberHandle.FiberHandle;
  arrivals: FiberHandle.FiberHandle;
  reads: FiberSet.FiberSet;
}>;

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
  private readonly feed: NotificationChannel<NotificationFeedFrame, NotificationFeedRequest>;
  private readonly user: NotificationChannel<NotificationUserFrame, NotificationUserRequest>;

  private rows = new Map<string, FeedRow>();
  private marks = new Map<string, NotificationMark>();
  private history: FeedRow[] = [];
  private next: Cursor = null;
  private windowSize = NOTIFICATION_WINDOW_SIZE;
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
  // A vote may recover its original detail while the reader opens another one.
  private readonly pendingDetails = new Map<string, { revision: number | undefined }>();
  private detailError: unknown;

  private run: Run | null = null;
  private pendingArrivals: NotificationSummary[] = [];
  private arrivalsArmed = false;
  private readonly announced = new Map<string, NotificationReadStage>();
  private view: NotificationStoreView;

  constructor(
    private readonly scope: string,
    private readonly reporting?: NotificationFailureRecorder,
    private readonly runner: EffectRunner = liveRunner,
    /**
     * The page's wall clock, which a sleeping machine moves past its timers;
     * the runner's Clock unless given.
     */
    private readonly wallClock: () => number = () => runner.runSync(Clock.currentTimeMillis),
  ) {
    this.cachedBadge = this.readCachedBadge();
    const tickets = new NotificationTicketSource(runner);
    const common = {
      onAuthRejected: () => {
        this.authRejected = true;
        this.publish();
      },
      onUnavailable: (failure: NotificationConnectionFailure) => {
        if (this.feedReady && this.userReady) return;
        this.listError = connectionRequestError('read_list', 'socket-not-open', failure);
        this.publish();
      },
    };
    this.feed = new NotificationChannel(NOTIFICATION_PATHS.feed, tickets, {
      ...common,
      frameSchema: notificationFeedFrameSchema,
      onFrame: (frame) => this.receiveFeed(frame),
    }, runner);
    this.user = new NotificationChannel(NOTIFICATION_PATHS.user, tickets, {
      ...common,
      frameSchema: notificationUserFrameSchema,
      onFrame: (frame) => this.receiveUser(frame),
    }, runner);
    this.view = this.buildView();
  }

  start(): void {
    if (this.run) return;
    const scope = this.runner.runSync(Scope.make());
    this.run = this.runner.runSync(Scope.provide(Effect.gen(function* () {
      return { scope, deadline: yield* FiberHandle.make(), arrivals: yield* FiberHandle.make(), reads: yield* FiberSet.make() };
    }), scope));
    this.runner.runSync(Scope.provide(listen(document, 'visibilitychange', this.onVisibility), scope));
    this.scheduleDeadline();
    this.feed.start(CONNECT_DELAY_MS);
    this.user.start(CONNECT_DELAY_MS);
    if (this.listVisible || this.detailId) this.connectNow();
  }

  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.pendingDetails.clear();
    this.feed.stop();
    this.user.stop();
    this.arrivalsArmed = false;
    this.pendingArrivals = [];
    fork(Scope.close(run.scope, Exit.void), { runner: this.runner });
  }

  /**
   * Rereads a detail in the background. Its failure is already the detail's
   * shown and reported error, so the read's own rejection carries nothing more.
   */
  private rereadInBackground(id: string, revision?: number): void {
    // The detail already shows and reports this failure.
    const fiber = fork(this.readDetail(id, revision).pipe(Effect.ignore), { runner: this.runner });
    if (this.run) FiberSet.addUnsafe(this.run.reads, fiber);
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
      if (detailId) this.rereadInBackground(detailId);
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

  private wallNow(): number {
    return this.wallClock();
  }

  /** The server's clock, by which every notice's stage and voting progress is read. */
  readonly now = (): number => this.wallNow() + this.clockOffset;

  private receiveFeed(frame: Exclude<NotificationFeedFrame, Readonly<{ type: 'res' }>>): void {
    switch (frame.type) {
      case 'hello':
        this.applyFeedPage(frame);
        break;
      case 'upsert':
        this.applyUpsert(frame.row);
        break;
      case 'remove':
        if (this.rows.delete(frame.id)) {
          this.announced.delete(frame.id);
          this.fillWindow();
          if (this.rows.size < this.windowSize && this.next && !this.loadingMore && this.run) {
            FiberSet.addUnsafe(this.run.reads, fork(this.readPage(true), { runner: this.runner }));
          }
        } else this.history = this.history.filter((row) => row.id !== frame.id);
        this.details.delete(frame.id);
        this.pendingDetails.delete(frame.id);
        if (frame.id === this.detailId) {
          this.detailError = new NotificationRequestError('NOT_FOUND', 404, { reason: 'http-status', operation: 'read_detail' });
        }
        break;
      case 'voted':
        if (!this.updateParticipation(frame.id, frame.participatedPolls)) return;
        break;
    }
    this.publish();
  }

  private updateParticipation(id: string, participatedPolls: number): boolean {
    const row = this.rows.get(id) ?? this.history.find((entry) => entry.id === id);
    if (!row || row.participatedPolls === participatedPolls) return false;
    row.participatedPolls = participatedPolls;
    return true;
  }

  private applyFeedPage(page: NotificationFeedPage): void {
    this.clockOffset = page.now - this.wallNow();
    this.rows = new Map(page.rows.map((row) => [row.id, row]));
    this.next = page.next;
    this.windowSize = page.next && page.rows.length ? page.rows.length : NOTIFICATION_WINDOW_SIZE;
    // History rows were read from an older timeline; the next Load more starts over.
    this.history = [];
    this.historyError = undefined;
    this.historyGeneration += 1;
    this.feedReady = true;
    if (this.userReady) this.listError = undefined;
    this.baselineAnnouncements();
    if (this.detailId) {
      const pending = this.pendingDetails.get(this.detailId);
      const revision = this.rows.get(this.detailId)?.revision;
      // Opening a detail can already be waiting on this connection's first hello.
      if (pending && pending.revision === undefined) pending.revision = revision;
      else if (!pending || pending.revision !== revision) this.rereadInBackground(this.detailId);
    }
  }

  /** Deletions can make room for older rows, including rows that a page read has yet to return. */
  private fillWindow(): void {
    while (this.rows.size < this.windowSize && this.history.length > 0) {
      const promoted = this.history.shift()!;
      this.rows.set(promoted.id, promoted);
      this.announced.set(promoted.id, getNotificationStage(promoted.closesAt, this.now()));
    }
  }

  private applyUpsert(row: NotificationRow): void {
    if (row.id === this.detailId) {
      const knownRevision = this.pendingDetails.get(row.id)?.revision ?? this.details.get(row.id)?.contentRevision;
      if (knownRevision !== row.revision) this.rereadInBackground(row.id, row.revision);
    }
    const existing = this.rows.get(row.id);
    if (existing && existing.closesAt === row.closesAt) {
      this.rows.set(row.id, { ...row, participatedPolls: existing.participatedPolls });
      return;
    }
    const cursor = feedCursor(row);
    const loaded = [...this.rows.values(), ...this.history];
    const index = loaded.findIndex((known) => known.id === row.id);
    if (index < 0 && this.next && beforeCursor(row, this.next)) return;

    // Keep the loaded prefix in feed order. A new arrival can push its last
    // row onto the next page, even when the previous page had no successor.
    const capacity = Math.max(this.windowSize, loaded.length);
    const previous = index < 0 ? undefined : loaded.splice(index, 1)[0];
    const position = loaded.findIndex((known) => beforeCursor(known, cursor));
    loaded.splice(position < 0 ? loaded.length : position, 0, { ...row, participatedPolls: previous?.participatedPolls ?? 0 });
    // A pending page starts at the old cursor. Keep the intervening rows and
    // any history the reader has open. Background pushes cannot grow the list.
    const readingHistory = this.history.length > 0 && (this.listVisible || this.detailId !== null)
      && document.visibilityState !== 'hidden';
    if (loaded.length > capacity && !this.loadingMore && !readingHistory) {
      loaded.pop();
      this.next = feedCursor(loaded.at(-1)!);
    }
    this.rows = new Map(loaded.slice(0, this.windowSize).map((entry) => [entry.id, entry]));
    this.history = loaded.slice(this.windowSize);
    for (const id of this.announced.keys()) if (!this.rows.has(id)) this.announced.delete(id);
    if (!previous) this.announceIfUnread(row.id);
  }

  private receiveUser(frame: Exclude<NotificationUserFrame, Readonly<{ type: 'res' }>>): void {
    if (frame.type === 'hello') this.applyUserSnapshot(frame);
    else this.marks.set(frame.mark.id, frame.mark);
    this.publish();
  }

  private applyUserSnapshot(snapshot: NotificationUserSnapshot): void {
    this.clockOffset = snapshot.now - this.wallNow();
    this.marks = new Map(snapshot.marks.map((mark) => [mark.id, mark]));
    this.userReady = true;
    if (this.feedReady) this.listError = undefined;
    this.baselineAnnouncements();
  }

  /** Anything already unread when both snapshots land is history, not an arrival. */
  private baselineAnnouncements(): void {
    if (!this.feedReady || !this.userReady) return;
    this.announced.clear();
    const now = this.now();
    for (const row of this.rows.values()) {
      this.announced.set(row.id, getNotificationStage(row.closesAt, now));
    }
  }

  private announceIfUnread(id: string): void {
    if (!this.feedReady || !this.userReady) return;
    const row = this.rows.get(id);
    if (!row) return;
    const summary = this.toSummary(row, this.now(), true);
    if (!summary.unread || this.announced.get(id) === summary.currentStage) return;
    this.announced.set(id, summary.currentStage);
    this.pendingArrivals.push(summary);
    const run = this.run;
    if (!run || this.arrivalsArmed) return;
    this.arrivalsArmed = true;
    const flush = Effect.sync(() => {
      this.arrivalsArmed = false;
      const arrivals = this.pendingArrivals;
      this.pendingArrivals = [];
      for (const listener of this.arrivalListeners) listener(arrivals);
    });
    FiberHandle.setUnsafe(run.arrivals, fork(Effect.delay(flush, ARRIVAL_FLUSH_MS), { runner: this.runner }));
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
      ? windowRows.map((row) => this.toSummary(row, now, true)).sort(compareNotificationReminders)
      : [];
    const historyItems = this.history
      .filter((row) => visible(row.id))
      .map((row) => this.toSummary(row, now, false));
    const unreadCount = ready ? windowItems.filter((item) => item.unread).length : this.cachedBadge ?? 0;
    const response = this.detailId ? this.details.get(this.detailId) : undefined;
    return {
      items: this.authRejected ? [] : [...windowItems, ...historyItems],
      unreadCount: this.authRejected ? 0 : unreadCount,
      countLoaded: !this.authRejected && ready,
      hasMore: ready && this.next !== null,
      loading: !this.authRejected && this.listVisible && !ready && this.listError === undefined,
      loadingMore: this.loadingMore,
      error: this.listError ?? this.historyError,
      detail: this.authRejected || isDetailGone(this.detailError) || !response ? undefined : this.toDetails(response, now),
      detailLoading: !this.authRejected && !response && this.detailId !== null && this.pendingDetails.has(this.detailId),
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

  /**
   * One timer for the nearest deadline on show, in the window, loaded history or the open detail:
   * it re-derives stages and announces the results reminder, which only window rows have.
   */
  private scheduleDeadline(): void {
    const run = this.run;
    if (!run) return;
    const now = this.now();
    const detail = this.detailId ? this.details.get(this.detailId) : undefined;
    let nearest: number | null = null;
    for (const { closesAt } of [...this.rows.values(), ...this.history, ...(detail ? [detail] : [])]) {
      if (closesAt !== null && closesAt > now && (nearest === null || closesAt < nearest)) nearest = closesAt;
    }
    if (nearest === null) {
      fork(FiberHandle.clear(run.deadline), { runner: this.runner });
      return;
    }
    const reached = Effect.sync(() => {
      // After a sleep several deadlines can pass at once; announcing is deduplicated by stage.
      const passed = (notice: Pick<FeedRow, 'closesAt'> | undefined) => notice?.closesAt != null && notice.closesAt <= this.now();
      for (const row of this.rows.values()) {
        if (passed(row)) this.announceIfUnread(row.id);
      }
      if (this.detailId && (passed(this.rows.get(this.detailId)) || passed(detail))) this.rereadInBackground(this.detailId);
      this.publish();
    });
    FiberHandle.setUnsafe(run.deadline, fork(Effect.delay(reached, nearest - now), { runner: this.runner }));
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
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Local Storage is refused in private mode and storage-partitioned frames, or full; the cached badge only seeds the next page's first paint.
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

  private readDetail(id: string, revision = this.rows.get(id)?.revision): Effect.Effect<void, NotificationRequestError> {
    return Effect.gen({ self: this }, function* () {
      const pending = { revision };
      this.pendingDetails.set(id, pending);
      if (id === this.detailId) this.publish();
      const response = yield* this.feed.request('read_detail', { op: 'detail', notificationId: id }, notificationDetailResponseSchema).pipe(
        Effect.tapError((error) => Effect.sync(() => {
          if (pending !== this.pendingDetails.get(id)) return;
          this.pendingDetails.delete(id);
          const failure = this.reported(error);
          if (id === this.detailId) {
            this.detailError = failure;
            this.publish();
          }
        })),
      );
      if (pending !== this.pendingDetails.get(id)) return;
      this.pendingDetails.delete(id);
      this.details.set(id, response);
      if (id === this.detailId) {
        this.detailError = undefined;
        this.publish();
      }
    });
  }

  /**
   * Runs one operation for a caller that awaits it, on this store's clock.
   * The caller shows what it rejects with, and `reported` files only request
   * failures, so a defect is also raised for the page's own reporter.
   */
  private perform<A>(operation: Effect.Effect<A, NotificationRequestError>): Promise<A> {
    return runPromise(failWithRaisedDefects(operation), { runner: this.runner });
  }

  /**
   * Rereads both snapshots. It settles at the first failure and shows that
   * one, as each read applies on arrival; the other read keeps going and
   * still applies when it lands.
   */
  readonly refresh = (): Promise<void> => runPromise(Effect.suspend(() => {
    this.connectNow();
    // Each applies on arrival, so it cannot overwrite an event that follows it on its socket.
    // A read keeps going after the other fails and still applies when it lands; only the first
    // failure is shown. A defect of either is raised for the page's reporter.
    const options = { runner: this.runner, onFailure: raiseDefects };
    const reads = [
      fork(this.feed.request('read_list', { op: 'snapshot' }, notificationFeedPageSchema).pipe(
        Effect.map((page) => {
          this.applyFeedPage(page);
          this.publish();
        }),
      ), options),
      fork(this.user.request('read_list', { op: 'snapshot' }, notificationUserSnapshotSchema).pipe(
        Effect.map((snapshot) => {
          this.applyUserSnapshot(snapshot);
          this.publish();
        }),
      ), options),
    ];
    return Effect.all(reads.map((read) => Fiber.join(read)), { concurrency: 'unbounded' }).pipe(
      // A defect was raised by its read; here it is shown like a failed one.
      failWithRecordedDefects,
      Effect.match({
        onSuccess: () => { this.listError = undefined; },
        onFailure: (error) => { this.listError = this.reported(error); },
      }),
      Effect.andThen(Effect.sync(() => this.publish())),
    );
  }), { runner: this.runner });

  readonly loadMore = (): Promise<void> => this.perform(this.readPage(false));

  /** Removals share the same in-flight page as Load more, but do not open history by themselves. */
  private readonly readPage = Effect.fn('notifications.load-more')({ self: this }, function* (refill: boolean) {
    if (this.loadingMore || this.next === null) return;
    const generation = this.historyGeneration;
    this.loadingMore = true;
    this.historyError = undefined;
    this.publish();
    yield* Effect.gen({ self: this }, function* () {
      while (this.next) {
        const page = yield* this.feed.request('read_history', { op: 'page', before: this.next }, notificationFeedPageSchema);
        // A snapshot that landed meanwhile moved the cursor; this page could leave a gap.
        if (generation !== this.historyGeneration) return;
        const needed = this.windowSize - this.rows.size;
        if (refill && needed === 0) return;
        const seen = new Set(this.history.map((row) => row.id));
        const rows = page.rows.filter((row) => !this.rows.has(row.id) && !seen.has(row.id));
        if (refill && rows.length > needed) {
          rows.length = needed;
          this.next = feedCursor(rows.at(-1)!);
        } else this.next = page.next;
        this.history.push(...rows);
        this.fillWindow();
        if (this.rows.size === this.windowSize) return;
      }
    }).pipe(
      Effect.catch((error) => Effect.sync(() => {
        const failure = this.reported(error);
        if (generation === this.historyGeneration) this.historyError = failure;
      })),
      Effect.ensuring(Effect.sync(() => {
        this.loadingMore = false;
        this.publish();
      })),
    );
  });

  readonly vote = (id: string, command: VoteNotificationCommand): Promise<void> => this.perform(
    this.feed.request('vote', { op: 'vote', notificationId: id, vote: command }, notificationDetailResponseSchema).pipe(
      Effect.map((response) => {
        this.details.set(id, response);
        this.updateParticipation(id, response.participatedPolls);
        this.publish();
      }),
      Effect.catch((error) => Effect.gen({ self: this }, function* () {
        const failure = this.reported(error);
        if (notificationWriteOutcome(failure) === 'unknown') {
          failure.voteRecovery = (yield* this.reread(id)) ? 'reread' : 'failed';
        } else if (failure.code === 'CONTENT_REVISION_CONFLICT' || failure.code === 'POLL_CLOSED') {
          yield* this.reread(id);
        }
        return yield* Effect.fail(failure);
      })),
      Effect.withSpan('notifications.vote'),
    ),
  );

  /** Whether the detail could be read again. */
  private reread(id: string): Effect.Effect<boolean> {
    // The detail already shows and reports this failure.
    return this.readDetail(id).pipe(Effect.match({ onSuccess: () => true, onFailure: () => false }));
  }

  readonly rereadDetail = (id: string): Promise<boolean> => this.perform(this.reread(id));

  readonly acknowledge = (id: string, stage: NotificationReadStage): Promise<void> => this.perform(
    this.user.request('acknowledge', { op: 'read', notificationId: id, stage }, notificationMarkSchema).pipe(
      Effect.map((mark) => {
        this.marks.set(mark.id, mark);
        this.publish();
      }),
      Effect.mapError((error) => this.reported(error)),
      Effect.withSpan('notifications.acknowledge'),
    ),
  );

  /** A history row has no read state to keep, and an open poll stays on the list. */
  readonly canDismiss = (id: string): boolean => this.rows.has(id);

  readonly dismiss = (item: NotificationSummary): Promise<void> => this.perform(Effect.suspend(() => {
    const stage = item.currentStage;
    const previous = this.marks.get(item.id);
    const optimistic: NotificationMark = { id: item.id, readStage: Math.max(previous?.readStage ?? 0, stage) as NotificationMark['readStage'], dismissed: true };
    this.marks.set(item.id, optimistic);
    this.publish();
    return this.user.request('dismiss', { op: 'dismiss', notificationId: item.id, stage }, notificationMarkSchema).pipe(
      Effect.map((mark) => {
        this.marks.set(mark.id, mark);
        this.publish();
      }),
      Effect.mapError((error) => {
        // A mark that landed meanwhile, such as another tab's read, is newer than either.
        if (this.marks.get(item.id) === optimistic) {
          if (previous) this.marks.set(item.id, previous);
          else this.marks.delete(item.id);
        }
        this.publish();
        return this.reported(error);
      }),
    );
  }).pipe(Effect.withSpan('notifications.dismiss')));

  readonly restore = (item: NotificationSummary): Promise<void> => this.perform(Effect.suspend(() => {
    const previous = this.marks.get(item.id);
    const optimistic = previous && { ...previous, dismissed: false };
    if (optimistic) this.marks.set(item.id, optimistic);
    this.publish();
    return this.user.request('restore', { op: 'restore', notificationId: item.id }, notificationMarkSchema).pipe(
      Effect.map((mark) => {
        this.marks.set(mark.id, mark);
        this.publish();
      }),
      Effect.mapError((error) => {
        if (previous && this.marks.get(item.id) === optimistic) this.marks.set(item.id, previous);
        this.publish();
        return this.reported(error);
      }),
    );
  }).pipe(Effect.withSpan('notifications.restore')));
}
