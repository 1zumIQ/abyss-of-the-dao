import * as Clock from 'effect/Clock';
import * as Deferred from 'effect/Deferred';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as Random from 'effect/Random';
import * as Schedule from 'effect/Schedule';
import * as Scope from 'effect/Scope';
import * as z from 'zod';

import { listen } from '@daoyuan/effect-kit/dom';
import { portStep, withExchangeSignal } from '@daoyuan/effect-kit/ports';
import { fork, raiseDefects, type EffectRunner } from '@daoyuan/effect-kit/run';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readResponseJson, type RequestFailureReason } from '@daoyuan/monitoring/request-failure';
import {
  NOTIFICATION_AUTH_CLOSE_CODE,
  NOTIFICATION_ERROR_HTTP_STATUS,
  NOTIFICATION_PATHS,
  NOTIFICATION_PING,
  NOTIFICATION_PONG,
  NOTIFICATION_SOCKET_PROTOCOL,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  notificationTicketCodec,
  type NotificationResponseFrame,
} from '@daoyuan/notifications/contracts';

import {
  NotificationConnectionLost,
  NotificationHandshakeFailed,
  NotificationSessionEnded,
  NotificationTicketUnavailable,
  closeReason,
  connectionRequestError,
  type NotificationConnectionFailure,
} from './connection-failure';
import { NotificationRequestError, type NotificationRequestOperation } from './notification-request-error';

const HEARTBEAT_MS = 45_000;
const PONG_TIMEOUT_MS = 10_000;
const VISIBLE_PONG_TIMEOUT_MS = 3_000;
const OPEN_TIMEOUT_MS = 8_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MIN_RECONNECT_MS = 250;
const FIRST_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const STABLE_CONNECTION_MS = 10_000;
const TICKET_REUSE_MS = 30_000;
const TICKET_MODE_KEY = 'daoyuan:notification-socket-ticket';
const TICKET_MODE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;

/** Shared by both sockets: one failed handshake pair costs one ticket request. */
export class NotificationTicketSource {
  private cached: Readonly<{ ticket: string; at: number }> | null = null;
  private pending: Fiber.Fiber<string | null, NotificationTicketUnavailable> | null = null;

  constructor(private readonly runner: EffectRunner) {}

  private now(): number {
    return this.runner.runSync(Clock.currentTimeMillis);
  }

  /** This browser recently could only connect with a ticket, so try that first. */
  get preferred(): boolean {
    try {
      return Number(localStorage.getItem(TICKET_MODE_KEY) ?? 0) > this.now() - TICKET_MODE_LIFETIME_MS;
    } catch {
      // Unreadable storage only costs this browser one failed plain handshake.
      return false;
    }
  }

  markRequired(): void {
    try {
      localStorage.setItem(TICKET_MODE_KEY, String(this.now()));
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Local Storage is refused in private mode and storage-partitioned frames, or full; losing the hint only costs this browser one failed plain handshake on its next visit.
    } catch {
      // Storage only saves this browser one failed handshake on its next visit.
    }
  }

  /**
   * A ticket, or `null` if the session has ended. Concurrent readers share one
   * request, which a reader's interruption does not cancel: the other socket
   * may still be waiting for it, and its own deadline bounds it.
   */
  readonly read: Effect.Effect<string | null, NotificationTicketUnavailable> = Effect.suspend(() => {
    const cached = this.cached;
    if (cached && cached.at > this.now() - TICKET_REUSE_MS) return Effect.succeed(cached.ticket);
    // Readers handle the request's failure; only its defects are left for the kit to report.
    this.pending ??= fork(this.fetchTicket.pipe(Effect.ensuring(Effect.sync(() => { this.pending = null; }))), {
      runner: this.runner,
      onFailure: raiseDefects,
    });
    return Fiber.join(this.pending);
  });

  /**
   * The request and the reading of its answer under one deadline: running out
   * of time interrupts both and aborts the request, so a body that stalls
   * after its headers ends the attempt too.
   */
  private readonly fetchTicket = Effect.gen({ self: this }, function* () {
    const exchange = withExchangeSignal(Effect.fnUntraced(function* (signal) {
      const response = yield* portStep(() => fetch(NOTIFICATION_PATHS.ticket, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      })).pipe(Effect.mapError((cause) => new NotificationTicketUnavailable({ reason: 'request-failed', cause })));
      if (response.status === 401) return null;
      const refused = (reason: RequestFailureReason, cause?: unknown) => new NotificationTicketUnavailable({
        reason,
        status: response.status,
        failureId: readFailureIdHeader(response.headers),
        rayId: readRayIdHeader(response.headers),
        cause,
      });
      if (!response.ok) return yield* Effect.fail(refused('http-status'));
      const raw = yield* readResponseJson(response).pipe(Effect.mapError(({ reason, cause }) => refused(reason, cause)));
      return yield* Effect.try({
        try: () => notificationTicketCodec.decode(raw).data.ticket,
        catch: (cause) => refused('response-incompatible', cause),
      });
    }));
    const ticket = yield* exchange.pipe(Effect.timeoutOrElse({
      duration: OPEN_TIMEOUT_MS,
      orElse: () => Effect.fail(new NotificationTicketUnavailable({ reason: 'timeout' })),
    }));
    if (ticket !== null) this.cached = { ticket, at: yield* Clock.currentTimeMillis };
    return ticket;
  }).pipe(Effect.withSpan('notifications.ticket'));
}

/** Each request of a protocol without the ID the channel gives it. */
type WithoutId<Request_> = Request_ extends unknown ? Omit<Request_, 'id'> : never;

type ChannelEvents<Frame> = Readonly<{
  /** Validates one server frame; responses are routed before `onFrame` sees the rest. */
  frameSchema: z.ZodType<Frame | NotificationResponseFrame>;
  onFrame(frame: Exclude<Frame, Readonly<{ type: 'res' }>>): void;
  onAuthRejected(): void;
  /** A connection attempt failed; reconnection continues in the background. */
  onUnavailable(failure: NotificationConnectionFailure): void;
}>;

type PendingRequest = Readonly<{
  operation: NotificationRequestOperation;
  settle(outcome: Effect.Effect<unknown, NotificationRequestError>): void;
}>;

/** The failure of each request a lost or closed socket leaves unanswered. */
type RequestFailureOf = (operation: NotificationRequestOperation) => NotificationRequestError;

function incompatibleResponse(operation: NotificationRequestOperation, cause: unknown): NotificationRequestError {
  return new NotificationRequestError('UNAVAILABLE', null, { reason: 'response-incompatible', operation, cause });
}

/** What a frame must hold to answer a request, whatever else a newer server put in it. */
const responseIdSchema = z.object({ type: z.literal('res'), id: z.number() });

/** How many reconnects back the channel is; the backoff reads and advances it. */
type BackoffState = { attempts: number };

/**
 * Exponential backoff from 1 s, capped at 30 s, with full jitter above a
 * 250 ms floor so clients dropped by one deployment do not reconnect in
 * lockstep. A connection that stayed up starts the backoff over. The count
 * lives on the channel, so connecting at once for a request keeps its place
 * on the ladder; only a returning page or network starts it over.
 */
function reconnectBackoff(state: BackoffState): Schedule.Schedule<number> {
  return Schedule.fromStep(Effect.sync(() => () => {
    const ceiling = Math.min(MAX_BACKOFF_MS, FIRST_BACKOFF_MS * 2 ** state.attempts);
    state.attempts += 1;
    return Effect.map(Random.next, (random) => [state.attempts, Duration.millis(MIN_RECONNECT_MS + random * ceiling)] as [number, Duration.Duration]);
  }));
}

/** What one socket holds while it is current. */
type LiveSocket = {
  readonly socket: WebSocket;
  open: boolean;
  /** The peer or the network closed it, so releasing it sends no close frame. */
  closed: boolean;
  /** Resolves the outstanding ping, if any. */
  pong: (() => void) | null;
  readonly pongDeadline: FiberHandle.FiberHandle;
  /** Drops a socket that stopped answering; it may never fire `close`. */
  readonly markUnresponsive: () => void;
};

type Run = Readonly<{
  scope: Scope.Closeable;
  connection: FiberHandle.FiberHandle;
}>;

function isResponseFrame<Frame extends Readonly<{ type: string }>>(frame: Frame | NotificationResponseFrame): frame is NotificationResponseFrame {
  return frame.type === 'res';
}

/**
 * One hibernating socket: backoff, heartbeat, ticket fallback and request
 * correlation. A fresh hello on every connect replaces any event replay.
 *
 * Each `start` opens a scope that holds the page listeners and the connection
 * loop; each socket lives in a child scope with its own heartbeat and
 * deadlines, so closing either releases everything it acquired.
 */
export class NotificationChannel<Frame extends Readonly<{ type: string }>, Request_ extends Readonly<{ id: number }>> {
  private run: Run | null = null;
  private live: LiveSocket | null = null;
  /** A connection attempt is reading a ticket or waiting for a handshake. */
  private attempting = false;
  private rejected = false;
  private readonly backoff: BackoffState = { attempts: 0 };
  private useTicket: boolean;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly openWaiters = new Set<(opened: boolean) => void>();
  /** Why there is no open socket, once an attempt or a connection has failed. */
  private lastFailure: NotificationConnectionFailure | undefined;

  constructor(
    private readonly path: string,
    private readonly tickets: NotificationTicketSource,
    private readonly events: ChannelEvents<Frame>,
    private readonly runner: EffectRunner,
  ) {
    this.useTicket = tickets.preferred;
  }

  private get open(): boolean {
    return this.live?.open === true;
  }

  /** Delayed so a page the visitor immediately leaves opens no socket at all. */
  start(delayMs: number): void {
    if (this.run) return;
    const scope = this.runner.runSync(Scope.make());
    const connection = this.runner.runSync(Scope.provide(FiberHandle.make(), scope));
    this.runner.runSync(Scope.provide(Effect.all([
      listen(window, 'online', this.resume),
      listen(document, 'visibilitychange', this.resume),
    ]), scope));
    this.run = { scope, connection };
    this.supervise(delayMs);
  }

  connectNow(): void {
    if (!this.run || this.live || this.attempting || this.rejected) return;
    this.supervise(0);
  }

  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.teardown((operation) => connectionRequestError(operation, 'channel-stopped'));
    this.settleOpenWaiters(false);
    fork(Scope.close(run.scope, Exit.void), { runner: this.runner });
  }

  private readonly resume = () => {
    if (document.visibilityState === 'hidden' || this.rejected || !this.run) return;
    if (this.open) {
      this.sendPing(VISIBLE_PONG_TIMEOUT_MS);
      return;
    }
    if (this.live || this.attempting) return;
    // A returning page or network starts the backoff over.
    this.backoff.attempts = 0;
    this.supervise(0);
  };

  /** Starts the connection loop, replacing any loop that is waiting to retry. */
  private supervise(delayMs: number): void {
    const run = this.run;
    // The server refused this browser's session; nothing reconnects until a new channel.
    if (!run || this.rejected) return;
    const loop = Effect.sleep(delayMs).pipe(
      Effect.andThen(this.attempt.pipe(Effect.retry({ schedule: reconnectBackoff(this.backoff), while: (failure) => this.canRetry(failure) }))),
      Effect.catch((failure) => Effect.sync(() => {
        if (failure._tag === 'NotificationSessionEnded') this.rejectAuthentication();
        // A hidden tab reconnects when it next becomes visible.
        else this.settleOpenWaiters(false);
      })),
    );
    FiberHandle.setUnsafe(run.connection, fork(loop, { runner: this.runner }));
  }

  private canRetry(failure: NotificationConnectionFailure): boolean {
    return failure._tag !== 'NotificationSessionEnded'
      && this.run !== null
      && !this.rejected
      && document.visibilityState !== 'hidden';
  }

  /** Sends one request once the socket is open and resolves its validated data. */
  request<Data>(
    operation: NotificationRequestOperation,
    fields: WithoutId<Request_>,
    schema: z.ZodType<Data>,
  ): Effect.Effect<Data, NotificationRequestError> {
    return Effect.gen({ self: this }, function* () {
      yield* this.waitForOpen(operation);
      const live = this.live;
      if (!live?.open) return yield* Effect.fail(this.notOpen(operation));
      const id = this.nextRequestId++;
      const data = yield* Effect.callback<unknown, NotificationRequestError>((resume) => {
        this.pending.set(id, { operation, settle: resume });
        try {
          live.socket.send(JSON.stringify({ id, ...fields }));
        } catch (cause) {
          this.pending.delete(id);
          resume(Effect.fail(new NotificationRequestError('UNAVAILABLE', null, { reason: 'send-failed', operation, cause })));
        }
        return Effect.sync(() => { this.pending.delete(id); });
      }).pipe(Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT_MS,
        orElse: () => Effect.fail(connectionRequestError(operation, 'response-timeout')),
      }));
      const parsed = schema.safeParse(data);
      if (parsed.success) return parsed.data;
      return yield* Effect.fail(incompatibleResponse(operation, parsed.error));
    }).pipe(Effect.withSpan(`notifications.${operation}`));
  }

  /** Succeeds once a socket opens; fails when the channel gives up or the wait runs out. */
  private waitForOpen(operation: NotificationRequestOperation): Effect.Effect<void, NotificationRequestError> {
    return Effect.suspend(() => {
      if (this.open) return Effect.void;
      // Nothing will open a socket for a stopped channel or an ended session.
      if (!this.run || this.rejected) return Effect.fail(this.notOpen(operation));
      this.connectNow();
      return Effect.callback<void, NotificationRequestError>((resume) => {
        const waiter = (opened: boolean) => { resume(opened ? Effect.void : Effect.fail(this.notOpen(operation))); };
        this.openWaiters.add(waiter);
        return Effect.sync(() => { this.openWaiters.delete(waiter); });
      }).pipe(Effect.timeoutOrElse({
        duration: OPEN_TIMEOUT_MS,
        orElse: () => Effect.fail(connectionRequestError(operation, 'open-timeout', this.lastFailure)),
      }));
    });
  }

  private notOpen(operation: NotificationRequestOperation): NotificationRequestError {
    return this.run || this.rejected
      ? connectionRequestError(operation, 'socket-not-open', this.lastFailure)
      : connectionRequestError(operation, 'channel-stopped');
  }

  private settleOpenWaiters(opened: boolean): void {
    const waiters = [...this.openWaiters];
    this.openWaiters.clear();
    for (const waiter of waiters) waiter(opened);
  }

  /**
   * One connection: a ticket if needed, the handshake, then the open socket
   * until it ends. It never succeeds; how it failed decides what comes next.
   */
  private readonly attempt: Effect.Effect<never, NotificationConnectionFailure> = Effect.scoped(Effect.gen({ self: this }, function* () {
    this.attempting = true;
    yield* Effect.addFinalizer(() => Effect.sync(() => { this.attempting = false; }));
    const ticket = this.useTicket ? yield* this.tickets.read : undefined;
    if (ticket === null) return yield* new NotificationSessionEnded();
    const handshake = yield* Deferred.make<'open' | CloseEvent>();
    const ended = yield* Deferred.make<never, NotificationSessionEnded | NotificationConnectionLost>();
    yield* Effect.acquireRelease(
      this.openSocket(ticket, handshake, ended),
      // No request is in flight here unless `stop` interrupted the attempt.
      (live) => Effect.sync(() => {
        if (this.live === live) this.teardown((operation) => connectionRequestError(operation, 'channel-stopped'));
      }),
    );
    // A handshake stuck after a network switch would otherwise block reconnects for minutes.
    const outcome = yield* Deferred.await(handshake).pipe(Effect.timeoutOrElse({
      duration: OPEN_TIMEOUT_MS,
      orElse: () => Effect.fail(new NotificationHandshakeFailed({ reason: 'handshake-timeout' })),
    }));
    if (outcome !== 'open') return yield* this.refusedHandshake(outcome.code);
    const openedAt = yield* Clock.monotonicTimeNanos;
    this.attempting = false;
    this.lastFailure = undefined;
    if (ticket !== undefined) this.tickets.markRequired();
    yield* Effect.forkScoped(Effect.repeat(
      Effect.sync(() => { if (document.visibilityState !== 'hidden') this.sendPing(PONG_TIMEOUT_MS); }),
      Schedule.spaced(HEARTBEAT_MS),
    ).pipe(Effect.delay(HEARTBEAT_MS)));
    this.settleOpenWaiters(true);
    const failure = yield* Effect.flip(Deferred.await(ended));
    // Opening proves little: a socket dropped right after must not retry at full speed.
    const openMs = Number((yield* Clock.monotonicTimeNanos) - openedAt) / 1_000_000;
    if (openMs >= STABLE_CONNECTION_MS) this.backoff.attempts = 0;
    return yield* Effect.fail(failure);
  })).pipe(
    Effect.tapError((failure) => Effect.sync(() => {
      this.lastFailure = failure;
      if (failure._tag === 'NotificationTicketUnavailable' || failure._tag === 'NotificationHandshakeFailed') {
        this.events.onUnavailable(failure);
      }
    })),
    Effect.withSpan('notifications.connect'),
  );

  /** Browsers hide a refused upgrade's status, so a ticket request tells the causes apart. */
  private refusedHandshake(
    code: number,
  ): Effect.Effect<never, NotificationSessionEnded | NotificationTicketUnavailable | NotificationHandshakeFailed> {
    return Effect.gen({ self: this }, function* () {
      if (code === NOTIFICATION_AUTH_CLOSE_CODE) return yield* new NotificationSessionEnded();
      if (!this.useTicket) {
        const ticket = yield* this.tickets.read;
        if (ticket === null) return yield* new NotificationSessionEnded();
        this.useTicket = true;
      }
      return yield* new NotificationHandshakeFailed({ reason: 'handshake-refused', code });
    });
  }

  private openSocket(
    ticket: string | undefined,
    handshake: Deferred.Deferred<'open' | CloseEvent>,
    ended: Deferred.Deferred<never, NotificationSessionEnded | NotificationConnectionLost>,
  ): Effect.Effect<LiveSocket, NotificationHandshakeFailed, Scope.Scope> {
    return Effect.gen({ self: this }, function* () {
      const url = new URL(this.path, window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = yield* Effect.try({
        try: () => ticket === undefined
          ? new WebSocket(url)
          : new WebSocket(url, [NOTIFICATION_SOCKET_PROTOCOL, `${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${ticket}`]),
        catch: (cause) => new NotificationHandshakeFailed({ reason: 'socket-blocked', cause }),
      });
      const pongDeadline = yield* FiberHandle.make();
      const live: LiveSocket = {
        socket,
        open: false,
        closed: false,
        pong: null,
        pongDeadline,
        markUnresponsive: () => {
          if (this.live !== live) return;
          const failure = new NotificationConnectionLost({ reason: 'unresponsive' });
          this.teardown((operation) => connectionRequestError(operation, 'connection-lost', failure));
          Deferred.doneUnsafe(ended, Exit.fail(failure));
        },
      };
      this.live = live;
      socket.onopen = () => {
        if (this.live !== live) return;
        live.open = true;
        Deferred.doneUnsafe(handshake, Exit.succeed('open'));
      };
      socket.onmessage = (event: MessageEvent<unknown>) => {
        if (this.live === live && typeof event.data === 'string') this.receive(live, event.data);
      };
      socket.onclose = (event) => {
        if (this.live !== live) return;
        live.closed = true;
        const opened = live.open;
        const { code } = event;
        const failure = code === NOTIFICATION_AUTH_CLOSE_CODE
          ? new NotificationSessionEnded()
          : new NotificationConnectionLost({ reason: closeReason(code), code });
        this.clearSocket((operation) => connectionRequestError(operation, 'connection-lost', failure));
        if (opened) Deferred.doneUnsafe(ended, Exit.fail(failure));
        else Deferred.doneUnsafe(handshake, Exit.succeed(event));
      };
      return live;
    });
  }

  private receive(live: LiveSocket, data: string): void {
    if (data === NOTIFICATION_PONG) {
      const pong = live.pong;
      live.pong = null;
      pong?.();
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      // A frame that is not JSON carries nothing this client can act on.
      return;
    }
    const parsed = this.events.frameSchema.safeParse(raw);
    if (!parsed.success) {
      // An event outside the contract (from a newer server, say) is skipped. An
      // answer is not: its request would otherwise wait for one that already came.
      const answer = responseIdSchema.safeParse(raw);
      if (answer.success) {
        this.settleRequest(answer.data.id, ({ operation }) => Effect.fail(incompatibleResponse(operation, parsed.error)));
      }
      return;
    }
    if (!isResponseFrame(parsed.data)) {
      this.events.onFrame(parsed.data as Exclude<Frame, Readonly<{ type: 'res' }>>);
      return;
    }
    const response = parsed.data;
    this.settleRequest(response.id, ({ operation }) => {
      if (response.ok) return Effect.succeed(response.data);
      const { code, failureId } = response;
      return Effect.fail(new NotificationRequestError(code, NOTIFICATION_ERROR_HTTP_STATUS[code], {
        reason: 'http-status', operation, failureId,
      }));
    });
  }

  private settleRequest(
    id: number,
    outcome: (request: PendingRequest) => Effect.Effect<unknown, NotificationRequestError>,
  ): void {
    const request = this.pending.get(id);
    if (!request) return;
    this.pending.delete(id);
    request.settle(outcome(request));
  }

  private rejectAuthentication(): void {
    this.rejected = true;
    this.settleOpenWaiters(false);
    this.events.onAuthRejected();
  }

  /** One ping at a time; a socket that does not answer in time is treated as dead. */
  private sendPing(timeoutMs: number): void {
    const live = this.live;
    if (!live?.open || live.pong) return;
    try {
      live.socket.send(NOTIFICATION_PING);
    } catch {
      live.markUnresponsive();
      return;
    }
    const answered = Deferred.makeUnsafe<void>();
    live.pong = () => { Deferred.doneUnsafe(answered, Exit.void); };
    // A half-open socket may never fire `close`, so stop waiting for it.
    const deadline = Deferred.await(answered).pipe(Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.sync(() => { live.markUnresponsive(); }),
    }));
    FiberHandle.setUnsafe(live.pongDeadline, fork(deadline, { runner: this.runner }));
  }

  /** Forgets the current socket and closes it from this side. `failure` is what its requests fail with. */
  private teardown(failure: RequestFailureOf): void {
    const live = this.live;
    this.clearSocket(failure);
    if (!live) return;
    live.socket.onopen = null;
    live.socket.onmessage = null;
    live.socket.onclose = null;
    if (live.closed) return;
    live.closed = true;
    // close() with a valid code never throws, even on a closing socket.
    live.socket.close(1000);
  }

  private clearSocket(failure: RequestFailureOf): void {
    const live = this.live;
    this.live = null;
    if (live) {
      live.open = false;
      live.pong = null;
    }
    for (const id of [...this.pending.keys()]) this.settleRequest(id, ({ operation }) => Effect.fail(failure(operation)));
  }
}
