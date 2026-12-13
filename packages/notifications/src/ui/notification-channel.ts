import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Deferred from 'effect/Deferred';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as Random from 'effect/Random';
import * as Schedule from 'effect/Schedule';
import * as Scope from 'effect/Scope';
import type { z } from 'zod';

import { listen } from '@daoyuan/effect-kit/dom';
import type { CauseReport } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  NOTIFICATION_AUTH_CLOSE_CODE,
  NOTIFICATION_ERROR_HTTP_STATUS,
  NOTIFICATION_PATHS,
  NOTIFICATION_PING,
  NOTIFICATION_PONG,
  NOTIFICATION_SOCKET_PROTOCOL,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  notificationTicketCodec,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';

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

/** The ticket endpoint could not be reached or answered something other than a ticket or 401. */
export class NotificationTicketUnavailable extends Data.TaggedError('NotificationTicketUnavailable')<{
  readonly stage: 'network' | 'timeout' | 'status' | 'response';
  readonly status?: number;
  readonly cause?: unknown;
}> {}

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
    // Readers handle the request's failure; only a defect is left for the kit to report.
    this.pending ??= fork(this.fetchTicket.pipe(Effect.ensuring(Effect.sync(() => { this.pending = null; }))), {
      runner: this.runner,
      onFailure: reportDefectsOnly,
    });
    return Fiber.join(this.pending);
  });

  /**
   * The request and the reading of its answer under one deadline: running out
   * of time interrupts both and aborts the request, so a body that stalls
   * after its headers ends the attempt too.
   */
  private readonly fetchTicket = Effect.gen({ self: this }, function* () {
    // One signal for the request and its body, aborted when the deadline interrupts either.
    const controller = new AbortController();
    const exchange = Effect.gen(function* () {
      const response = yield* portStep(() => fetch(NOTIFICATION_PATHS.ticket, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      })).pipe(Effect.mapError((cause) => new NotificationTicketUnavailable({ stage: 'network', cause })));
      if (response.status === 401) return null;
      if (!response.ok) return yield* Effect.fail(new NotificationTicketUnavailable({ stage: 'status', status: response.status }));
      return yield* portStep((): Promise<unknown> => response.json()).pipe(
        Effect.flatMap((raw) => Effect.try({
          try: () => notificationTicketCodec.decode(raw).data.ticket,
          catch: (cause) => cause,
        })),
        Effect.mapError((cause) => new NotificationTicketUnavailable({ stage: 'response', status: response.status, cause })),
      );
    }).pipe(Effect.onInterrupt(() => Effect.sync(() => controller.abort())));
    const ticket = yield* exchange.pipe(Effect.timeoutOrElse({
      duration: OPEN_TIMEOUT_MS,
      orElse: () => Effect.fail(new NotificationTicketUnavailable({ stage: 'timeout' })),
    }));
    if (ticket !== null) this.cached = { ticket, at: yield* Clock.currentTimeMillis };
    return ticket;
  }).pipe(Effect.withSpan('notifications.ticket'));
}

/** Background work whose expected failures its joiners handle: only a defect is raised. */
function reportDefectsOnly(report: CauseReport): void {
  if (report.kind !== 'defect') return;
  const defect = report.primary?.error;
  if (typeof globalThis.reportError === 'function') globalThis.reportError(defect);
  else queueMicrotask(() => { throw defect; });
}

type ChannelEvents<Frame> = Readonly<{
  /** Validates one server frame; responses are routed before `onFrame` sees the rest. */
  frameSchema: z.ZodType<Frame>;
  onFrame(frame: Exclude<Frame, Readonly<{ type: 'res' }>>): void;
  onAuthRejected(): void;
  /** A connection attempt failed; reconnection continues in the background. */
  onUnavailable(): void;
}>;

type PendingRequest = Readonly<{
  operation: NotificationRequestOperation;
  settle(outcome: Effect.Effect<unknown, NotificationRequestError>): void;
}>;

function transportError(operation: NotificationRequestOperation, cause?: unknown): NotificationRequestError {
  return new NotificationRequestError('UNAVAILABLE', null, { stage: 'transport', operation, cause });
}

/** The server refused this browser's session; the channel stops for good. */
class AuthRejected extends Data.TaggedError('NotificationChannelAuthRejected') {}

/** A connection attempt that never opened a socket. */
class AttemptFailed extends Data.TaggedError('NotificationChannelAttemptFailed')<{
  readonly stage: 'ticket' | 'socket' | 'handshake-timeout' | 'handshake-refused';
  readonly cause?: unknown;
}> {}

/** An open socket that closed or stopped answering. */
class ConnectionLost extends Data.TaggedError('NotificationChannelConnectionLost')<{
  readonly stage: 'closed' | 'unresponsive';
  /** It stayed open long enough that backoff starts over. */
  readonly stable: boolean;
}> {}

type ConnectionFailure = AuthRejected | AttemptFailed | ConnectionLost;

/** How many reconnects back the channel is; the backoff reads and advances it. */
type BackoffState = { attempts: number };

/**
 * Exponential backoff from 1 s, capped at 30 s, with full jitter above a
 * 250 ms floor so clients dropped by one deployment do not reconnect in
 * lockstep. A connection that stayed up starts the backoff over. The count
 * lives on the channel, so connecting at once for a request keeps its place
 * on the ladder; only a returning page or network starts it over.
 */
function reconnectBackoff(state: BackoffState): Schedule.Schedule<number, ConnectionFailure> {
  return Schedule.fromStep(Effect.sync(() => (_now: number, failure: ConnectionFailure) => {
    if (failure._tag === 'NotificationChannelConnectionLost' && failure.stable) state.attempts = 0;
    const ceiling = Math.min(MAX_BACKOFF_MS, FIRST_BACKOFF_MS * 2 ** state.attempts);
    state.attempts += 1;
    return Effect.map(Random.next, (random) => [state.attempts, Duration.millis(MIN_RECONNECT_MS + random * ceiling)] as [number, Duration.Duration]);
  }));
}

type SocketEnd = CloseEvent | 'unresponsive';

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

/**
 * One hibernating socket: backoff, heartbeat, ticket fallback and request
 * correlation. A fresh hello on every connect replaces any event replay.
 *
 * Each `start` opens a scope that holds the page listeners and the connection
 * loop; each socket lives in a child scope with its own heartbeat and
 * deadlines, so closing either releases everything it acquired.
 */
export class NotificationChannel<Frame extends Readonly<{ type: string }>> {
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
    this.teardown(1000);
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
        if (failure._tag === 'NotificationChannelAuthRejected') this.rejectAuthentication();
        // A hidden tab reconnects when it next becomes visible.
        else this.settleOpenWaiters(false);
      })),
    );
    FiberHandle.setUnsafe(run.connection, fork(loop, { runner: this.runner }));
  }

  private canRetry(failure: ConnectionFailure): boolean {
    return failure._tag !== 'NotificationChannelAuthRejected'
      && this.run !== null
      && !this.rejected
      && document.visibilityState !== 'hidden';
  }

  /** Sends one request once the socket is open and resolves its validated data. */
  request<Data>(
    operation: NotificationRequestOperation,
    fields: Readonly<Record<string, unknown>>,
    schema: z.ZodType<Data>,
  ): Effect.Effect<Data, NotificationRequestError> {
    return Effect.gen({ self: this }, function* () {
      if (!this.open && !(yield* this.waitForOpen)) return yield* Effect.fail(transportError(operation));
      const live = this.live;
      if (!live?.open) return yield* Effect.fail(transportError(operation));
      const id = this.nextRequestId++;
      const data = yield* Effect.callback<unknown, NotificationRequestError>((resume) => {
        this.pending.set(id, { operation, settle: resume });
        try {
          live.socket.send(JSON.stringify({ id, ...fields }));
        } catch (cause) {
          this.pending.delete(id);
          resume(Effect.fail(transportError(operation, cause)));
        }
        return Effect.sync(() => { this.pending.delete(id); });
      }).pipe(Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT_MS,
        orElse: () => Effect.fail(transportError(operation)),
      }));
      const parsed = schema.safeParse(data);
      if (parsed.success) return parsed.data;
      return yield* Effect.fail(new NotificationRequestError('UNAVAILABLE', null, { stage: 'response', operation, cause: parsed.error }));
    }).pipe(Effect.withSpan(`notifications.${operation}`));
  }

  /** `true` once a socket opens; `false` when the channel gives up or the wait runs out. */
  private readonly waitForOpen: Effect.Effect<boolean> = Effect.suspend(() => {
    this.connectNow();
    return Effect.callback<boolean>((resume) => {
      const waiter = (opened: boolean) => { resume(Effect.succeed(opened)); };
      this.openWaiters.add(waiter);
      return Effect.sync(() => { this.openWaiters.delete(waiter); });
    }).pipe(Effect.timeoutOrElse({ duration: OPEN_TIMEOUT_MS, orElse: () => Effect.succeed(false) }));
  });

  private settleOpenWaiters(opened: boolean): void {
    const waiters = [...this.openWaiters];
    this.openWaiters.clear();
    for (const waiter of waiters) waiter(opened);
  }

  /**
   * One connection: a ticket if needed, the handshake, then the open socket
   * until it ends. It never succeeds; how it failed decides what comes next.
   */
  private readonly attempt: Effect.Effect<never, ConnectionFailure> = Effect.scoped(Effect.gen({ self: this }, function* () {
    this.attempting = true;
    yield* Effect.addFinalizer(() => Effect.sync(() => { this.attempting = false; }));
    let ticket: string | null = null;
    if (this.useTicket) {
      ticket = yield* this.tickets.read.pipe(Effect.mapError((cause) => this.unavailable(new AttemptFailed({ stage: 'ticket', cause }))));
      if (ticket === null) return yield* new AuthRejected();
    }
    const handshake = yield* Deferred.make<'open' | CloseEvent>();
    const ended = yield* Deferred.make<SocketEnd>();
    yield* Effect.acquireRelease(
      this.openSocket(ticket, handshake, ended),
      (live) => Effect.sync(() => { if (this.live === live) this.teardown(1000); }),
    );
    // A handshake stuck after a network switch would otherwise block reconnects for minutes.
    const outcome = yield* Deferred.await(handshake).pipe(Effect.timeoutOrElse({
      duration: OPEN_TIMEOUT_MS,
      orElse: () => Effect.fail(this.unavailable(new AttemptFailed({ stage: 'handshake-timeout' }))),
    }));
    if (outcome !== 'open') {
      if (outcome.code === NOTIFICATION_AUTH_CLOSE_CODE) return yield* new AuthRejected();
      return yield* this.failedHandshake;
    }
    const openedAt = yield* Clock.monotonicTimeNanos;
    this.attempting = false;
    if (ticket !== null) this.tickets.markRequired();
    yield* Effect.forkScoped(Effect.repeat(
      Effect.sync(() => { if (document.visibilityState !== 'hidden') this.sendPing(PONG_TIMEOUT_MS); }),
      Schedule.spaced(HEARTBEAT_MS),
    ).pipe(Effect.delay(HEARTBEAT_MS)));
    this.settleOpenWaiters(true);
    const end = yield* Deferred.await(ended);
    if (end !== 'unresponsive' && end.code === NOTIFICATION_AUTH_CLOSE_CODE) return yield* new AuthRejected();
    // Opening proves little: a socket dropped right after must not retry at full speed.
    const stable = Number((yield* Clock.monotonicTimeNanos) - openedAt) / 1_000_000 >= STABLE_CONNECTION_MS;
    return yield* new ConnectionLost({ stage: end === 'unresponsive' ? 'unresponsive' : 'closed', stable });
  }).pipe(Effect.withSpan('notifications.connect')));

  private unavailable<Failure>(failure: Failure): Failure {
    this.events.onUnavailable();
    return failure;
  }

  /** Browsers hide a refused upgrade's status, so a ticket request tells the causes apart. */
  private readonly failedHandshake: Effect.Effect<never, AuthRejected | AttemptFailed> = Effect.gen({ self: this }, function* () {
    this.events.onUnavailable();
    if (!this.useTicket) {
      const ticket = yield* this.tickets.read.pipe(Effect.mapError((cause) => new AttemptFailed({ stage: 'handshake-refused', cause })));
      if (ticket === null) return yield* new AuthRejected();
      this.useTicket = true;
    }
    return yield* new AttemptFailed({ stage: 'handshake-refused' });
  });

  private openSocket(
    ticket: string | null,
    handshake: Deferred.Deferred<'open' | CloseEvent>,
    ended: Deferred.Deferred<SocketEnd>,
  ): Effect.Effect<LiveSocket, AttemptFailed, Scope.Scope> {
    return Effect.gen({ self: this }, function* () {
      const url = new URL(this.path, window.location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = yield* Effect.try({
        try: () => ticket === null
          ? new WebSocket(url)
          : new WebSocket(url, [NOTIFICATION_SOCKET_PROTOCOL, `${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${ticket}`]),
        catch: (cause) => this.unavailable(new AttemptFailed({ stage: 'socket', cause })),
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
          this.teardown(1000);
          Deferred.doneUnsafe(ended, Exit.succeed('unresponsive'));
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
        this.clearSocket();
        if (opened) Deferred.doneUnsafe(ended, Exit.succeed(event));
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
    // A frame outside the contract (from a newer server, say) is skipped like an unknown event.
    if (!parsed.success) return;
    const frame = parsed.data;
    if (frame.type !== 'res') {
      this.events.onFrame(frame as Exclude<Frame, Readonly<{ type: 'res' }>>);
      return;
    }
    const response = frame as unknown as Readonly<{ id: number; ok: boolean; data?: unknown; code?: NotificationErrorCode; failureId?: string }>;
    const request = this.pending.get(response.id);
    if (!request) return;
    this.pending.delete(response.id);
    if (response.ok) {
      request.settle(Effect.succeed(response.data));
      return;
    }
    const code = response.code!;
    request.settle(Effect.fail(new NotificationRequestError(code, NOTIFICATION_ERROR_HTTP_STATUS[code], {
      stage: 'rejected',
      operation: request.operation,
      failureId: response.failureId ?? null,
    })));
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

  /** Forgets the current socket and closes it from this side. */
  private teardown(code: number): void {
    const live = this.live;
    this.clearSocket();
    if (!live) return;
    live.socket.onopen = null;
    live.socket.onmessage = null;
    live.socket.onclose = null;
    if (live.closed) return;
    live.closed = true;
    // close() with a valid code never throws, even on a closing socket; an
    // invalid code is a defect the caller's fiber reports.
    live.socket.close(code);
  }

  private clearSocket(): void {
    const live = this.live;
    this.live = null;
    if (live) {
      live.open = false;
      live.pong = null;
    }
    for (const [id, request] of this.pending) {
      this.pending.delete(id);
      request.settle(Effect.fail(transportError(request.operation)));
    }
  }
}
