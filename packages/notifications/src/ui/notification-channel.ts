import type { z } from 'zod';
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
const MAX_BACKOFF_MS = 30_000;
const STABLE_CONNECTION_MS = 10_000;
const TICKET_REUSE_MS = 30_000;
const TICKET_MODE_KEY = 'daoyuan:notification-socket-ticket';
const TICKET_MODE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;

/** Shared by both sockets: one failed handshake pair costs one ticket request. */
export class NotificationTicketSource {
  private cached: Readonly<{ ticket: string; at: number }> | null = null;
  private pending: Promise<string | null> | null = null;

  /** This browser recently could only connect with a ticket, so try that first. */
  get preferred(): boolean {
    try {
      return Number(localStorage.getItem(TICKET_MODE_KEY) ?? 0) > Date.now() - TICKET_MODE_LIFETIME_MS;
    } catch {
      return false;
    }
  }

  markRequired(): void {
    try {
      localStorage.setItem(TICKET_MODE_KEY, String(Date.now()));
    } catch {
      // Storage only saves this browser one failed handshake on its next visit.
    }
  }

  /** Resolves a ticket, `null` if the session has ended; rejects if the server is unreachable. */
  read(): Promise<string | null> {
    if (this.cached && this.cached.at > Date.now() - TICKET_REUSE_MS) return Promise.resolve(this.cached.ticket);
    this.pending ??= this.fetchTicket().finally(() => { this.pending = null; });
    return this.pending;
  }

  private async fetchTicket(): Promise<string | null> {
    const response = await fetch(NOTIFICATION_PATHS.ticket, { method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(OPEN_TIMEOUT_MS) });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error(`Notification ticket request failed with ${response.status}`);
    const { ticket } = notificationTicketCodec.decode(await response.json()).data;
    this.cached = { ticket, at: Date.now() };
    return ticket;
  }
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
  resolve(data: unknown): void;
  reject(error: NotificationRequestError): void;
  timeout: ReturnType<typeof setTimeout>;
}>;

function transportError(operation: NotificationRequestOperation, cause?: unknown): NotificationRequestError {
  return new NotificationRequestError('UNAVAILABLE', null, { stage: 'transport', operation, cause });
}

/**
 * One hibernating socket: backoff, heartbeat, ticket fallback and request
 * correlation. A fresh hello on every connect replaces any event replay.
 */
export class NotificationChannel<Frame extends Readonly<{ type: string }>> {
  private socket: WebSocket | null = null;
  private open = false;
  private running = false;
  private rejected = false;
  private attempts = 0;
  private useTicket: boolean;
  private nextRequestId = 1;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private delayed: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private pongDeadline: ReturnType<typeof setTimeout> | undefined;
  private handshakeDeadline: ReturnType<typeof setTimeout> | undefined;
  private stableDeadline: ReturnType<typeof setTimeout> | undefined;
  private readonly pending = new Map<number, PendingRequest>();
  private openWaiters: ((opened: boolean) => void)[] = [];

  constructor(
    private readonly path: string,
    private readonly tickets: NotificationTicketSource,
    private readonly events: ChannelEvents<Frame>,
  ) {
    this.useTicket = tickets.preferred;
  }

  /** Delayed so a page the visitor immediately leaves opens no socket at all. */
  start(delayMs: number): void {
    if (this.running) return;
    this.running = true;
    window.addEventListener('online', this.resume);
    document.addEventListener('visibilitychange', this.resume);
    this.delayed = setTimeout(() => this.connect(), delayMs);
  }

  connectNow(): void {
    if (!this.running || this.socket || this.rejected) return;
    clearTimeout(this.delayed);
    clearTimeout(this.retry);
    this.retry = undefined;
    this.connect();
  }

  stop(): void {
    this.running = false;
    window.removeEventListener('online', this.resume);
    document.removeEventListener('visibilitychange', this.resume);
    clearTimeout(this.delayed);
    clearTimeout(this.retry);
    this.retry = undefined;
    this.teardownSocket(1000);
    this.settleOpenWaiters(false);
  }

  private readonly resume = () => {
    if (document.visibilityState === 'hidden' || this.rejected || !this.running) return;
    if (this.open) {
      this.sendPing(VISIBLE_PONG_TIMEOUT_MS);
      return;
    }
    if (this.socket) return;
    this.attempts = 0;
    this.connectNow();
  };

  /** Sends one request once the socket is open and resolves its validated data. */
  async request<Data>(
    operation: NotificationRequestOperation,
    fields: Readonly<Record<string, unknown>>,
    schema: z.ZodType<Data>,
  ): Promise<Data> {
    if (!this.open && !await this.waitForOpen()) throw transportError(operation);
    const socket = this.socket;
    if (!socket || !this.open) throw transportError(operation);
    const id = this.nextRequestId++;
    const data = await new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(transportError(operation));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { operation, resolve, reject, timeout });
      try {
        socket.send(JSON.stringify({ id, ...fields }));
      } catch (cause) {
        clearTimeout(timeout);
        this.pending.delete(id);
        reject(transportError(operation, cause));
      }
    });
    const parsed = schema.safeParse(data);
    if (parsed.success) return parsed.data;
    throw new NotificationRequestError('UNAVAILABLE', null, { stage: 'response', operation, cause: parsed.error });
  }

  private waitForOpen(): Promise<boolean> {
    this.connectNow();
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.openWaiters = this.openWaiters.filter((waiter) => waiter !== settle);
        resolve(false);
      }, OPEN_TIMEOUT_MS);
      const settle = (opened: boolean) => {
        clearTimeout(timeout);
        resolve(opened);
      };
      this.openWaiters.push(settle);
    });
  }

  private settleOpenWaiters(opened: boolean): void {
    const waiters = this.openWaiters;
    this.openWaiters = [];
    for (const waiter of waiters) waiter(opened);
  }

  private connect(): void {
    if (!this.running || this.socket || this.rejected) return;
    if (this.useTicket) {
      void this.tickets.read().then(
        (ticket) => {
          if (ticket === null) this.rejectAuthentication();
          else this.openSocket(ticket);
        },
        () => this.failedAttempt(),
      );
      return;
    }
    this.openSocket(null);
  }

  private openSocket(ticket: string | null): void {
    if (!this.running || this.socket || this.rejected) return;
    const url = new URL(this.path, window.location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket: WebSocket;
    try {
      socket = ticket === null
        ? new WebSocket(url)
        : new WebSocket(url, [NOTIFICATION_SOCKET_PROTOCOL, `${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${ticket}`]);
    } catch {
      this.failedAttempt();
      return;
    }
    this.socket = socket;
    let opened = false;
    // A handshake stuck after a network switch would otherwise block reconnects for minutes.
    this.handshakeDeadline = setTimeout(() => {
      if (this.socket !== socket) return;
      this.teardownSocket(1000);
      this.failedAttempt();
    }, OPEN_TIMEOUT_MS);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      clearTimeout(this.handshakeDeadline);
      opened = true;
      this.open = true;
      // Opening proves little: a socket dropped right after must not retry at full speed.
      this.stableDeadline = setTimeout(() => { this.attempts = 0; }, STABLE_CONNECTION_MS);
      if (ticket !== null) this.tickets.markRequired();
      this.startHeartbeat();
      this.settleOpenWaiters(true);
    };
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (this.socket === socket && typeof event.data === 'string') this.receive(event.data);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.clearSocket();
      if (event.code === NOTIFICATION_AUTH_CLOSE_CODE) {
        this.rejectAuthentication();
        return;
      }
      if (opened) this.scheduleReconnect();
      else this.failedHandshake();
    };
  }

  private receive(data: string): void {
    if (data === NOTIFICATION_PONG) {
      clearTimeout(this.pongDeadline);
      this.pongDeadline = undefined;
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return;
    }
    const parsed = this.events.frameSchema.safeParse(raw);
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
    clearTimeout(request.timeout);
    if (response.ok) {
      request.resolve(response.data);
      return;
    }
    const code = response.code!;
    request.reject(new NotificationRequestError(code, NOTIFICATION_ERROR_HTTP_STATUS[code], {
      stage: 'rejected',
      operation: request.operation,
      failureId: response.failureId ?? null,
    }));
  }

  /** Browsers hide a refused upgrade's status, so a ticket request tells the causes apart. */
  private failedHandshake(): void {
    this.events.onUnavailable();
    if (this.useTicket) {
      this.scheduleReconnect();
      return;
    }
    void this.tickets.read().then(
      (ticket) => {
        if (ticket === null) {
          this.rejectAuthentication();
          return;
        }
        this.useTicket = true;
        this.scheduleReconnect();
      },
      () => this.scheduleReconnect(),
    );
  }

  private failedAttempt(): void {
    this.events.onUnavailable();
    this.scheduleReconnect();
  }

  private rejectAuthentication(): void {
    this.rejected = true;
    this.settleOpenWaiters(false);
    this.events.onAuthRejected();
  }

  /** Jitter keeps clients dropped by one deployment from reconnecting in lockstep. */
  private scheduleReconnect(): void {
    if (!this.running || this.rejected || this.retry !== undefined) return;
    // A hidden tab reconnects when it next becomes visible.
    if (document.visibilityState === 'hidden') {
      this.settleOpenWaiters(false);
      return;
    }
    const ceiling = Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** this.attempts);
    this.attempts += 1;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.connect();
    }, 250 + Math.random() * ceiling);
  }

  private startHeartbeat(): void {
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => {
      if (document.visibilityState !== 'hidden') this.sendPing(PONG_TIMEOUT_MS);
    }, HEARTBEAT_MS);
  }

  private sendPing(timeoutMs: number): void {
    if (!this.socket || !this.open || this.pongDeadline !== undefined) return;
    try {
      this.socket.send(NOTIFICATION_PING);
    } catch {
      this.dropDeadSocket();
      return;
    }
    this.pongDeadline = setTimeout(() => this.dropDeadSocket(), timeoutMs);
  }

  /** A half-open socket may never fire `close`, so stop waiting for it. */
  private dropDeadSocket(): void {
    this.teardownSocket(1000);
    this.scheduleReconnect();
  }

  private teardownSocket(code: number): void {
    const socket = this.socket;
    this.clearSocket();
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    try { socket.close(code); } catch { /* Already closed. */ }
  }

  private clearSocket(): void {
    this.socket = null;
    this.open = false;
    clearTimeout(this.handshakeDeadline);
    clearTimeout(this.stableDeadline);
    clearInterval(this.heartbeat);
    clearTimeout(this.pongDeadline);
    this.pongDeadline = undefined;
    for (const [id, request] of this.pending) {
      this.pending.delete(id);
      clearTimeout(request.timeout);
      request.reject(transportError(request.operation));
    }
  }
}
