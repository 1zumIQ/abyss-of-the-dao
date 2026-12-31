import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';
import { vi } from 'vitest';

import { liveRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import {
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_PATHS,
  NOTIFICATION_PING,
  NOTIFICATION_PONG,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  NOTIFICATION_WINDOW_SIZE,
  notificationFeedFrameSchema,
  notificationFeedRequestSchema,
  notificationRowSchema,
  notificationTicketCodec,
  notificationUserFrameSchema,
  notificationUserRequestSchema,
  type NotificationDetailResponse,
  type NotificationErrorCode,
  type NotificationFeedFrame,
  type NotificationFeedPage,
  type NotificationFeedRequest,
  type NotificationMark,
  type NotificationOptionImage,
  type NotificationPollDetails,
  type NotificationReadStage,
  type NotificationUserFrame,
  type NotificationUserRequest,
  type NotificationUserSnapshot,
} from '@daoyuan/notifications/contracts';

export const notificationId = '11111111-1111-4111-8111-111111111111';
export const notificationPollId = '22222222-2222-4222-8222-222222222222';
export const firstNotificationOptionId = '33333333-3333-4333-8333-333333333333';
export const secondNotificationOptionId = '44444444-4444-4444-8444-444444444444';

/** Where the virtual clock of a runner-driven test starts; fixture deadlines are relative to it. */
export const NOTIFICATION_FIXTURE_EPOCH = Date.UTC(2026, 11, 1);

/** A valid notification ID distinct for each number. */
export function notificationIdFixture(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
}

const themeVoteOptionIds = [
  '66666666-6666-4666-8666-666666666661',
  '66666666-6666-4666-8666-666666666662',
  '66666666-6666-4666-8666-666666666663',
  '66666666-6666-4666-8666-666666666664',
] as const;
/** Theme 1..4 carry 3, 2, 4 and 5 example/schematic images. */
export const themeVoteImageCounts = [3, 2, 4, 5] as const;

function notificationOptionImagesFixture(theme: number, count: number): NotificationOptionImage[] {
  return Array.from({ length: count }, (_, index) => ({
    src: `https://media.example.com/notifications/theme-${theme}/schematic-${index + 1}.png`,
    alt: '',
  }));
}

/** What the feed returns for one notice; the browser joins it with its own read marks. */
export function notificationDetailsFixture(overrides: Partial<NotificationDetailResponse> = {}): NotificationDetailResponse {
  return {
    id: notificationId, title: 'Weekly vote', body: 'Choose the next theme.', audience: 'global',
    contentRevision: 1, participatedPolls: 0,
    closesAt: NOTIFICATION_FIXTURE_EPOCH + 3_600_000,
    polls: [{
      id: notificationPollId, question: 'Choose a theme', type: 'single',
      selectedOptionIds: [], voterCount: 2,
      options: [{ id: firstNotificationOptionId, label: 'Forest', votes: 1, rank: 1 },
        { id: secondNotificationOptionId, label: 'Ocean', votes: 1, rank: 1 }],
    }],
    ...overrides,
  };
}

/** A site-wide illustration-theme vote; options are listed in ranked order as the feed returns them. */
export function themeVoteNotificationFixture(overrides: Partial<NotificationDetailResponse> = {}): NotificationDetailResponse {
  return notificationDetailsFixture({
    title: 'Next illustration theme',
    body: 'Review each theme’s example images and schematic, then vote for the next illustration theme.',
    polls: [{
      id: notificationPollId, question: 'Choose the next illustration theme', type: 'single',
      selectedOptionIds: [], voterCount: 22,
      options: [
        { id: themeVoteOptionIds[0], label: 'Theme 1', images: notificationOptionImagesFixture(1, themeVoteImageCounts[0]), votes: 7, rank: 1 },
        { id: themeVoteOptionIds[2], label: 'Theme 3', images: notificationOptionImagesFixture(3, themeVoteImageCounts[2]), votes: 7, rank: 1 },
        { id: themeVoteOptionIds[3], label: 'Theme 4', images: notificationOptionImagesFixture(4, themeVoteImageCounts[3]), votes: 5, rank: 3 },
        { id: themeVoteOptionIds[1], label: 'Theme 2', images: notificationOptionImagesFixture(2, themeVoteImageCounts[1]), votes: 3, rank: 4 },
      ],
    }],
    ...overrides,
  });
}

export type FakeSocketPath = 'feed' | 'user';

/**
 * - `accept`: open, then send the hello.
 * - `no-hello`: open and answer requests, but hold the hello until `sendHello`.
 * - `fail`: a refused upgrade, which a browser reports as an opaque 1006 before open.
 * - `never-open`: stay connecting and silent.
 * - `auth-close`: open, then close with the code for an expired session.
 */
export type FakeHandshake = 'accept' | 'no-hello' | 'fail' | 'never-open' | 'auth-close';

export type FakeRequest =
  | Readonly<{ path: 'feed' } & NotificationFeedRequest>
  | Readonly<{ path: 'user' } & NotificationUserRequest>;
export type FakeOperation = FakeRequest['op'];
type FakeRequestOf<Operation extends FakeOperation> = Extract<FakeRequest, { op: Operation }>;

/** How the server answers one request; a handler returning `undefined` gets the default answer. */
export type FakeReply =
  | Readonly<{ kind: 'data'; data: unknown }>
  | Readonly<{ kind: 'error'; code: NotificationErrorCode; failureId?: string }>
  | Readonly<{ kind: 'silence' }>
  | Readonly<{ kind: 'close'; code: number }>;

export const fakeReply = Object.freeze({
  data: (data: unknown): FakeReply => ({ kind: 'data', data }),
  error: (code: NotificationErrorCode, failureId?: string): FakeReply => ({ kind: 'error', code, ...(failureId === undefined ? {} : { failureId }) }),
  /** The request arrives and its response never does. */
  silence: (): FakeReply => ({ kind: 'silence' }),
  /** The connection drops instead of answering, so the response is lost. */
  close: (code = 1006): FakeReply => ({ kind: 'close', code }),
});

type FakeHandler<Operation extends FakeOperation> = (
  request: FakeRequestOf<Operation>,
) => FakeReply | undefined | Promise<FakeReply | undefined>;

/** One held request; nothing happens on the server until it is released. */
export type FakeHold<Operation extends FakeOperation> = {
  /** The held request, once it has arrived. */
  request: FakeRequestOf<Operation> | undefined;
  /** Answers with `reply`, or runs the default handling now if none is given. */
  release(reply?: FakeReply): void;
};

type FakeNotice = { detail: NotificationDetailResponse; publishedAt: number };

export type FakeSeedOptions = Readonly<{
  publishedAt?: number;
  readStage?: 0 | NotificationReadStage;
  dismissed?: boolean;
}>;

function rerankPoll(poll: NotificationPollDetails, selectedOptionIds: readonly string[]): NotificationPollDetails {
  const previous = new Set(poll.selectedOptionIds);
  const selected = new Set(selectedOptionIds);
  const tallied = poll.options.map((option) => ({
    ...option,
    votes: option.votes + Number(selected.has(option.id)) - Number(previous.has(option.id)),
  }));
  return {
    ...poll,
    selectedOptionIds: [...selectedOptionIds],
    voterCount: poll.voterCount + (previous.size === 0 ? 1 : 0),
    options: tallied
      .map((option) => ({ ...option, rank: 1 + tallied.filter((other) => other.votes > option.votes).length }))
      .sort((left, right) => left.rank - right.rank),
  };
}

/**
 * How long one network event takes on a runner-driven test's virtual clock:
 * long enough to give every event its own turn, short enough that no
 * millisecond boundary a test checks moves.
 */
const NETWORK_HOP = Duration.millis(0.001);
const MAX_FLUSH_HOPS = 10_000;

export class FakeNotificationSocket {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readyState = 0;
  /** The code of the closing side, once closed. */
  closeCode: number | null = null;
  readonly url: string;
  readonly path: FakeSocketPath;
  readonly protocols: readonly string[];

  constructor(private readonly server: FakeNotificationServer, url: string | URL, protocols: readonly string[] = []) {
    this.url = String(url);
    this.protocols = protocols;
    const { pathname } = new URL(this.url);
    if (pathname === NOTIFICATION_PATHS.feed) this.path = 'feed';
    else if (pathname === NOTIFICATION_PATHS.user) this.path = 'user';
    else throw new Error(`Unexpected notification socket path ${pathname}`);
    this.enqueue(() => server.handshake(this));
  }

  get live(): boolean {
    return this.readyState !== 3;
  }

  /** The client side of the socket. */
  send(data: string): void {
    if (this.readyState !== 1) throw new Error('Socket is not open');
    this.enqueue(() => { void this.server.receive(this, data); });
  }

  close(code = 1000): void {
    if (!this.live) return;
    this.readyState = 3;
    this.closeCode = code;
    this.enqueue(() => this.onclose?.(new CloseEvent('close', { code })));
  }

  /** Runs one server-side step in order, each in its own turn, like separate network events. */
  enqueue(step: () => void): void {
    this.server.schedule(step);
  }

  markOpen(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  /** Delivers one raw frame, which a dropped connection never receives. */
  deliver(data: unknown): void {
    this.enqueue(() => {
      if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data }));
    });
  }

  /** The server or network drops the connection. */
  drop(code: number): void {
    this.enqueue(() => {
      if (!this.live) return;
      this.readyState = 3;
      this.closeCode = code;
      this.onclose?.(new CloseEvent('close', { code }));
    });
  }
}

/**
 * An in-memory notification backend behind the global `WebSocket`. It applies the
 * Worker's visible rules: feed ordering and cursors, monotonic marks, and writes
 * that reach every tab before their own response. Every frame it sends is checked
 * against the contract, and every request the browser sends is too.
 */
export type FakeNetworkDelivery = 'virtual' | 'live';

export class FakeNotificationServer {
  private readonly network: TestRunner | undefined;
  private readonly delivery: FakeNetworkDelivery;
  private idleWaiters: (() => void)[] = [];

  /**
   * The server's clock is the test runner's virtual clock when one is given,
   * else the real one. With `virtual` delivery each network event takes one
   * hop of that virtual time and `flush` drives them; with `live` delivery
   * (the default without a runner) events run on their own, each on a later
   * task, which suits component tests that wait with `find*` queries.
   */
  constructor(clock?: TestRunner, options: Readonly<{ delivery?: FakeNetworkDelivery }> = {}) {
    this.network = clock;
    this.delivery = options.delivery ?? (clock ? 'virtual' : 'live');
  }

  readonly sockets: FakeNotificationSocket[] = [];
  readonly requests: FakeRequest[] = [];
  /** Keepalive pings received, across all sockets. */
  pings = 0;
  answerPings = true;
  /** Added to the local clock for every `now` the server reports. */
  clockSkew = 0;
  windowSize = NOTIFICATION_WINDOW_SIZE;
  pageSize = NOTIFICATION_PAGE_SIZE;
  readonly handshakes: Record<FakeSocketPath, FakeHandshake> = { feed: 'accept', user: 'accept' };
  /** Refuse every upgrade that does not present the current ticket. */
  requireTicket = false;
  /** `stalled body`: a 200 whose body never finishes until the request is aborted. */
  ticketReply: number | 'network-error' | 'stalled body' = 200;
  /** Headers of the ticket answer, such as a failed one's failure ID and Ray ID. */
  ticketHeaders: Readonly<Record<string, string>> = {};
  issuedTicket = 'test-ticket';
  ticketRequests = 0;
  busy = 0;

  private notices = new Map<string, FakeNotice>();
  private marks = new Map<string, NotificationMark>();
  private overrides: { operation: FakeOperation; once: boolean; handler: FakeHandler<FakeOperation> }[] = [];

  /** Stubs `WebSocket` and the ticket endpoint; undo with `vi.unstubAllGlobals()`. */
  install(): this {
    const connect = (url: string | URL, protocols?: string | readonly string[]) => {
      const socket = new FakeNotificationSocket(this, url, typeof protocols === 'string' ? [protocols] : protocols ?? []);
      this.sockets.push(socket);
      return socket;
    };
    // Constructing through `new` yields the socket this function returns.
    vi.stubGlobal('WebSocket', function WebSocket(url: string | URL, protocols?: string | readonly string[]) {
      return connect(url, protocols);
    });
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (input !== NOTIFICATION_PATHS.ticket || init?.method !== 'POST') {
        throw new Error(`Unexpected notification request ${init?.method ?? 'GET'} ${input}`);
      }
      this.ticketRequests += 1;
      const reply = this.ticketReply;
      const body = notificationTicketCodec.encode({ ticket: this.issuedTicket });
      // The answer travels the same network as socket frames, so `flush` covers it.
      return new Promise((resolve, reject) => {
        this.schedule(() => {
          if (reply === 'network-error') reject(new TypeError('Failed to fetch'));
          else if (reply === 'stalled body') {
            resolve({
              status: 200,
              ok: true,
              headers: new Headers(this.ticketHeaders),
              text: () => new Promise((_resolve, rejectBody) => {
                const signal = init.signal;
                signal?.addEventListener('abort', () => rejectBody(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')), { once: true });
              }),
            });
          } else resolve({ status: reply, ok: reply >= 200 && reply < 300, headers: new Headers(this.ticketHeaders), text: async () => JSON.stringify(body) });
        });
      });
    }));
    return this;
  }

  /** Stored state only; nothing is pushed to connected sockets. */
  seed(detail: NotificationDetailResponse, { publishedAt, readStage, dismissed }: FakeSeedOptions = {}): this {
    this.notices.set(detail.id, { detail, publishedAt: publishedAt ?? this.now() - 3_600_000 });
    if (readStage !== undefined || dismissed !== undefined) {
      this.marks.set(detail.id, { id: detail.id, readStage: readStage ?? 0, dismissed: dismissed ?? false });
    }
    return this;
  }

  /** Forgets all notices and marks, as if another account connected next. */
  reset(): this {
    this.notices.clear();
    this.marks.clear();
    return this;
  }

  /** Publishes or edits a notice and pushes its upsert to every feed socket. */
  publish(detail: NotificationDetailResponse, options: FakeSeedOptions = {}): void {
    const publishedAt = options.publishedAt ?? this.notices.get(detail.id)?.publishedAt;
    this.seed(detail, { ...options, ...(publishedAt === undefined ? {} : { publishedAt }) });
    // The upsert frame carries no per-account participation; its schema strips that field.
    this.push('feed', { type: 'upsert', row: notificationRowSchema.parse(this.feedRow(this.notices.get(detail.id)!)) });
  }

  /** Deletes a notice and pushes its removal to every feed socket. */
  remove(id: string): void {
    this.notices.delete(id);
    this.push('feed', { type: 'remove', id });
  }

  /** The Worker's mark write: a monotonic stage, broadcast to every tab of the account. */
  writeMark(id: string, stage: 0 | NotificationReadStage, dismissed: boolean | null = null): NotificationMark {
    const previous = this.marks.get(id);
    const mark: NotificationMark = {
      id,
      readStage: Math.max(previous?.readStage ?? 0, stage) as NotificationMark['readStage'],
      dismissed: dismissed ?? previous?.dismissed ?? false,
    };
    this.marks.set(id, mark);
    this.push('user', { type: 'mark', mark });
    return mark;
  }

  mark(id: string): NotificationMark | undefined {
    return this.marks.get(id);
  }

  push(path: 'feed', frame: NotificationFeedFrame): void;
  push(path: 'user', frame: NotificationUserFrame): void;
  push(path: FakeSocketPath, frame: NotificationFeedFrame | NotificationUserFrame): void {
    const schema = path === 'feed' ? notificationFeedFrameSchema : notificationUserFrameSchema;
    schema.parse(frame);
    for (const socket of this.connected(path)) socket.deliver(JSON.stringify(frame));
  }

  /** Delivers bytes as they are, bypassing the contract, for malformed-frame tests. */
  pushRaw(path: FakeSocketPath, data: unknown): void {
    for (const socket of this.connected(path)) socket.deliver(data);
  }

  sendHello(path: FakeSocketPath): void {
    for (const socket of this.connected(path)) this.deliverHello(socket);
  }

  /** Drops the live sockets of one path, or all of them. */
  closeAll(code: number, path?: FakeSocketPath): void {
    for (const socket of this.sockets) {
      if (socket.live && (path === undefined || socket.path === path)) socket.drop(code);
    }
  }

  /** Sockets ever constructed for a path. */
  connections(path: FakeSocketPath): FakeNotificationSocket[] {
    return this.sockets.filter((socket) => socket.path === path);
  }

  /** Sockets on a path that are open now. */
  connected(path: FakeSocketPath): FakeNotificationSocket[] {
    return this.sockets.filter((socket) => socket.path === path && socket.readyState === 1);
  }

  requestsOf<Operation extends FakeOperation>(operation: Operation): FakeRequestOf<Operation>[] {
    return this.requests.filter((request): request is FakeRequestOf<Operation> => request.op === operation);
  }

  /** Answers every matching request from `handler`; the newest handler wins. */
  onRequest<Operation extends FakeOperation>(operation: Operation, handler: FakeHandler<Operation>): void {
    this.overrides.unshift({ operation, once: false, handler: handler as unknown as FakeHandler<FakeOperation> });
  }

  /** Holds the next matching request until the returned handle is released. */
  hold<Operation extends FakeOperation>(operation: Operation): FakeHold<Operation> {
    let finish: (reply: FakeReply | undefined) => void = () => undefined;
    const answer = new Promise<FakeReply | undefined>((resolve) => { finish = resolve; });
    const hold: FakeHold<Operation> = { request: undefined, release: (reply) => finish(reply) };
    const handler: FakeHandler<Operation> = (request) => {
      hold.request = request;
      return answer;
    };
    this.overrides.unshift({ operation, once: true, handler: handler as unknown as FakeHandler<FakeOperation> });
    return hold;
  }

  /** Delivers one network event after the others already in flight. */
  schedule(step: () => void): void {
    this.busy += 1;
    const deliver = Effect.sync(() => {
      try {
        step();
      } finally {
        this.busy -= 1;
        if (this.busy === 0) for (const waiter of this.idleWaiters.splice(0)) waiter();
      }
    });
    if (this.network && this.delivery === 'virtual') this.network.runner.runFork(Effect.delay(deliver, NETWORK_HOP));
    else liveRunner.runFork(Effect.andThen(Effect.yieldNow, deliver));
  }

  /** Resolves once no network event is in flight. */
  private quiet(): Promise<void> {
    if (this.busy === 0) return Promise.resolve();
    return new Promise((resolve) => { this.idleWaiters.push(resolve); });
  }

  /**
   * Delivers every event in flight and every event they cause, until the
   * network is quiet. Each round moves the virtual clock by one network hop;
   * the clock's own wake-ups let the client react before the next round.
   */
  async flush(): Promise<void> {
    const network = this.network;
    if (!network || this.delivery === 'live') {
      // Live events deliver themselves; wait until they stop, across a scheduler turn for the reactions they set off.
      for (let round = 0; round < MAX_FLUSH_HOPS; round += 1) {
        await this.quiet();
        await liveRunner.runPromiseExit(Effect.yieldNow);
        if (this.busy === 0) return;
      }
      throw new Error('The fake notification network never went quiet');
    }
    for (let hop = 0; hop < MAX_FLUSH_HOPS; hop += 1) {
      // A reaction that crossed a Promise boundary (a fetch) resumes on a later task.
      await network.advance(0);
      if (this.busy === 0) {
        await network.advance(0);
        if (this.busy === 0) return;
      }
      await network.advance(NETWORK_HOP);
    }
    throw new Error('The fake notification network never went quiet');
  }

  handshake(socket: FakeNotificationSocket): void {
    if (!socket.live) return;
    const presented = socket.protocols.includes(`${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${this.issuedTicket}`);
    const handshake = this.requireTicket && !presented ? 'fail' : this.handshakes[socket.path];
    switch (handshake) {
      case 'never-open':
        return;
      case 'fail':
        socket.drop(1006);
        return;
      case 'auth-close':
        socket.markOpen();
        socket.drop(4401);
        return;
      case 'no-hello':
        socket.markOpen();
        return;
      case 'accept':
        socket.markOpen();
        this.deliverHello(socket);
    }
  }

  async receive(socket: FakeNotificationSocket, raw: string): Promise<void> {
    if (raw === NOTIFICATION_PING) {
      this.pings += 1;
      if (this.answerPings) socket.deliver(NOTIFICATION_PONG);
      return;
    }
    const message: unknown = JSON.parse(raw);
    const request: FakeRequest = socket.path === 'feed'
      ? { path: 'feed', ...notificationFeedRequestSchema.parse(message) }
      : { path: 'user', ...notificationUserRequestSchema.parse(message) };
    this.requests.push(request);
    const index = this.overrides.findIndex((override) => override.operation === request.op);
    const override = index === -1 ? undefined : this.overrides[index];
    if (override?.once) this.overrides.splice(index, 1);
    const reply = await override?.handler(request) ?? this.answer(request);
    switch (reply.kind) {
      case 'data':
        socket.deliver(JSON.stringify({ type: 'res', id: request.id, ok: true, data: reply.data }));
        return;
      case 'error':
        socket.deliver(JSON.stringify({
          type: 'res', id: request.id, ok: false, code: reply.code,
          ...(reply.failureId === undefined ? {} : { failureId: reply.failureId }),
        }));
        return;
      case 'silence':
        return;
      case 'close':
        socket.drop(reply.code);
    }
  }

  /** The server's clock: whole milliseconds, as the Worker reports them. */
  now(): number {
    const local = this.network ? this.network.runner.runSync(Clock.currentTimeMillis) : Date.now();
    return Math.floor(local) + this.clockSkew;
  }

  private deliverHello(socket: FakeNotificationSocket): void {
    socket.deliver(JSON.stringify(socket.path === 'feed'
      ? notificationFeedFrameSchema.parse({ type: 'hello', ...this.window() })
      : notificationUserFrameSchema.parse({ type: 'hello', ...this.userSnapshot() })));
  }

  private feedRow({ detail, publishedAt }: FakeNotice): NotificationFeedPage['rows'][number] {
    return {
      id: detail.id,
      title: detail.title,
      audience: detail.audience,
      pollCount: detail.polls.length,
      publishedAt,
      closesAt: detail.closesAt,
      revision: detail.contentRevision,
      participatedPolls: detail.participatedPolls,
    };
  }

  /** Newest first, the order the Worker's `sort_at` and ID give the feed. */
  private ordered(): NotificationFeedPage['rows'] {
    const sortAt = (row: NotificationFeedPage['rows'][number]) => row.closesAt ?? row.publishedAt;
    return [...this.notices.values()].map((notice) => this.feedRow(notice)).sort((left, right) => (
      sortAt(right) - sortAt(left) || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0)
    ));
  }

  private pageFrom(rows: NotificationFeedPage['rows'], limit: number): NotificationFeedPage {
    const visible = rows.slice(0, limit);
    const last = visible.at(-1);
    return {
      rows: visible,
      next: rows.length > limit && last ? { sortAt: last.closesAt ?? last.publishedAt, id: last.id } : null,
      now: this.now(),
    };
  }

  private window(): NotificationFeedPage {
    return this.pageFrom(this.ordered(), this.windowSize);
  }

  private userSnapshot(): NotificationUserSnapshot {
    return { marks: [...this.marks.values()], now: this.now() };
  }

  private answer(request: FakeRequest): FakeReply {
    if (request.path === 'user') {
      switch (request.op) {
        case 'snapshot': return fakeReply.data(this.userSnapshot());
        case 'read': return fakeReply.data(this.writeMark(request.notificationId, request.stage));
        case 'dismiss': return fakeReply.data(this.writeMark(request.notificationId, request.stage, true));
        case 'restore': return fakeReply.data(this.writeMark(request.notificationId, 0, false));
      }
    }
    switch (request.op) {
      case 'snapshot':
        return fakeReply.data(this.window());
      case 'page': {
        const { sortAt, id } = request.before;
        const older = this.ordered().filter((row) => {
          const rowSort = row.closesAt ?? row.publishedAt;
          return rowSort < sortAt || (rowSort === sortAt && row.id < id);
        });
        return fakeReply.data(this.pageFrom(older, this.pageSize));
      }
      case 'detail': {
        const notice = this.notices.get(request.notificationId);
        return notice ? fakeReply.data(notice.detail) : fakeReply.error('NOT_FOUND');
      }
      case 'vote':
        return this.vote(request);
    }
  }

  private vote(request: FakeRequestOf<'vote'>): FakeReply {
    const notice = this.notices.get(request.notificationId);
    if (!notice) return fakeReply.error('NOT_FOUND');
    const { detail } = notice;
    if (request.vote.contentRevision !== detail.contentRevision) return fakeReply.error('CONTENT_REVISION_CONFLICT');
    if (detail.closesAt !== null && this.now() >= detail.closesAt) return fakeReply.error('POLL_CLOSED');
    if (!detail.polls.some((poll) => poll.id === request.vote.pollId)) return fakeReply.error('INVALID_SELECTION');
    const polls = detail.polls.map((poll) => poll.id === request.vote.pollId ? rerankPoll(poll, request.vote.selectedOptionIds) : poll);
    notice.detail = { ...detail, polls, participatedPolls: polls.filter((poll) => poll.selectedOptionIds.length > 0).length };
    this.push('feed', { type: 'voted', id: detail.id, participatedPolls: notice.detail.participatedPolls });
    return fakeReply.data(notice.detail);
  }
}

/**
 * A test runner whose virtual clock reads `NOTIFICATION_FIXTURE_EPOCH`, and a
 * fake server on it. Pass `test.runner` to the store or wrap a tree in
 * `EffectRunnerProvider`; call `test.dispose()` when the test ends.
 */
export async function createNotificationNetwork(
  delivery: FakeNetworkDelivery = 'virtual',
): Promise<Readonly<{ test: TestRunner; server: FakeNotificationServer }>> {
  const test = makeTestRunner();
  await test.runner.runPromiseExit(TestClock.setTime(NOTIFICATION_FIXTURE_EPOCH));
  return { test, server: new FakeNotificationServer(test, { delivery }).install() };
}
