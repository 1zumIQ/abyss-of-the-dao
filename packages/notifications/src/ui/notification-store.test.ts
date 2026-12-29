// @vitest-environment jsdom

import * as Clock from 'effect/Clock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TestRunner } from '@daoyuan/effect-kit/testing';

import {
  NOTIFICATION_SOCKET_PROTOCOL,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  NOTIFICATION_WINDOW_SIZE,
  type NotificationDetailResponse,
  type NotificationSummary,
} from '@daoyuan/notifications/contracts';
import {
  createNotificationNetwork,
  type FakeNotificationServer,
  fakeReply,
  firstNotificationOptionId as optionId,
  notificationDetailsFixture as details,
  notificationId as id,
  notificationIdFixture,
  notificationPollId as pollId,
} from '../../testing/fixtures';

import { NotificationRequestError, type NotificationFailureRecorder } from './notification-request-error';
import { NotificationStore } from './notification-store';
import { notificationFailureDiagnostics } from './request-failure';

const CONNECT_DELAY_MS = 3_000;
const ARRIVAL_FLUSH_MS = 200;
const failureId = '6f1d0c1e-8d2b-4f3a-9c1e-0a1b2c3d4e5f';
const ballot = { pollId, selectedOptionIds: [optionId], contentRevision: 1 };

let test: TestRunner;
let server: FakeNotificationServer;
const stores: NotificationStore[] = [];

/** The local clock in whole milliseconds, as fixtures carry times. */
const localNow = () => Math.floor(test.runner.runSync(Clock.currentTimeMillis));

/** How far the page's wall clock has run ahead of its timers, as after a machine sleep. */
let wallClockJump = 0;

function createStore(scope = 'login-a', reporting?: NotificationFailureRecorder) {
  const store = new NotificationStore(scope, reporting, test.runner, () => test.runner.runSync(Clock.currentTimeMillis) + wallClockJump);
  stores.push(store);
  store.start();
  return store;
}

/** A store whose list is open, connected without waiting for the delay. */
async function openStore(scope = 'login-a', reporting?: NotificationFailureRecorder) {
  const store = createStore(scope, reporting);
  store.setSurface(null, true);
  await server.flush();
  return store;
}

async function openDetailStore(reporting?: NotificationFailureRecorder) {
  const store = createStore('login-a', reporting);
  store.setSurface(id, false);
  await server.flush();
  return store;
}

/** Lets the frames in flight land, then `ms` pass, then whatever that set off land too. */
async function advance(ms: number) {
  await server.flush();
  await test.advance(ms);
  await server.flush();
}

/** Awaits an operation while the network carries its requests and responses. */
async function settle<Value>(operation: Promise<Value>): Promise<Value> {
  const outcome = operation.then((value) => ({ value }), (error: unknown) => ({ error }));
  await server.flush();
  const settled = await outcome;
  if ('error' in settled) throw settled.error;
  return settled.value;
}

function notice(number: number, overrides: Partial<NotificationDetailResponse> = {}) {
  return details({ id: notificationIdFixture(number), title: `Notice ${number}`, polls: [], closesAt: null, ...overrides });
}

function poll(number: number, closesAt: number, overrides: Partial<NotificationDetailResponse> = {}) {
  return details({ id: notificationIdFixture(number), title: `Poll ${number}`, closesAt, ...overrides });
}

const titles = (store: NotificationStore) => store.getView().items.map((item) => item.title);
const item = (store: NotificationStore, title: string) => {
  const found = store.getView().items.find((candidate) => candidate.title === title);
  if (!found) throw new Error(`${title} is not listed`);
  return found;
};

function recordArrivals(store: NotificationStore) {
  const batches: (readonly NotificationSummary[])[] = [];
  store.subscribeArrivals((arrivals) => batches.push(arrivals));
  return batches;
}

/** Settles a promise that should reject, keeping it from being reported as unhandled meanwhile. */
function failure(promise: Promise<unknown>) {
  return promise.then(
    () => { throw new Error('Expected the request to fail'); },
    (error: unknown) => error as NotificationRequestError,
  );
}

beforeEach(async () => {
  localStorage.clear();
  wallClockJump = 0;
  // No jitter: the shortest reconnect delay is 250 ms.
  vi.spyOn(Math, 'random').mockReturnValue(0);
  ({ test, server } = await createNotificationNetwork());
});

afterEach(async () => {
  for (const store of stores.splice(0)) store.stop();
  await test.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('connecting', () => {
  it('opens no socket before the delay, then one socket per path and no reads', async () => {
    server.seed(notice(1));
    createStore();
    await advance(CONNECT_DELAY_MS - 1);
    expect(server.sockets).toHaveLength(0);
    await advance(1);
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
    expect(server.requests).toEqual([]);
    expect(server.ticketRequests).toBe(0);
  });

  it('opens no socket at all for a page left within the delay', async () => {
    const store = createStore();
    store.stop();
    await advance(60_000);
    expect(server.sockets).toHaveLength(0);
  });

  it.each([
    ['the list', null, true],
    ['a detail', id, false],
  ] as const)('connects at once when %s opens, without a second connection after the delay', async (_surface, detailId, listVisible) => {
    server.seed(details());
    const store = createStore();
    store.setSurface(detailId, listVisible);
    await server.flush();
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
    await advance(CONNECT_DELAY_MS);
    expect(server.sockets).toHaveLength(2);
  });

  it('connects at once when started with a surface already open', async () => {
    const store = createStore();
    store.setSurface(null, true);
    store.stop();
    store.start();
    await server.flush();
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
  });

  it('has no periodic reads on live sockets', async () => {
    server.seed(details());
    await openDetailStore();
    const before = server.requests.length;
    await advance(10 * 60_000);
    expect(server.requests).toHaveLength(before);
  });

  it('does not read when a tab returns to a live socket', async () => {
    server.seed(details());
    await openDetailStore();
    const before = server.requests.length;
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(1_000);
    expect(server.requests).toHaveLength(before);
    expect(server.sockets).toHaveLength(2);
  });
});

describe('joining the feed with read marks', () => {
  it.each(['feed', 'user'] as const)('shows no real badge or rows until both hellos land (%s last)', async (last) => {
    server.seed(notice(1));
    server.handshakes[last] = 'no-hello';
    const store = await openStore();
    expect(store.getView()).toMatchObject({ countLoaded: false, unreadCount: 0, items: [], loading: true, hasMore: false });

    server.sendHello(last);
    await server.flush();
    expect(store.getView()).toMatchObject({ countLoaded: true, unreadCount: 1, loading: false });
    expect(titles(store)).toEqual(['Notice 1']);
  });

  it('counts unread rows from marks and hides dismissed ones', async () => {
    server
      .seed(notice(1))
      .seed(notice(2), { readStage: 1 })
      .seed(notice(3), { dismissed: true, readStage: 1 })
      .seed(poll(4, localNow() - 60_000), { readStage: 1 })
      .seed(poll(5, localNow() - 60_000), { readStage: 2 });
    const store = await openStore();
    expect(titles(store).sort()).toEqual(['Notice 1', 'Notice 2', 'Poll 4', 'Poll 5']);
    expect(store.getView().unreadCount).toBe(2);
    expect(item(store, 'Notice 1').unread).toBe(true);
    expect(item(store, 'Notice 2').unread).toBe(false);
    // A results stage newer than the mark is unread again; the same stage is not.
    expect(item(store, 'Poll 4')).toMatchObject({ currentStage: 2, unread: true });
    expect(item(store, 'Poll 5')).toMatchObject({ currentStage: 2, unread: false });
  });

  it('shows the cached badge before the join, for the same account only', async () => {
    server.seed(notice(1)).seed(notice(2));
    (await openStore('login-a')).stop();

    server.handshakes.user = 'no-hello';
    const sameAccount = await openStore('login-a');
    expect(sameAccount.getView()).toMatchObject({ unreadCount: 2, countLoaded: false });
    sameAccount.stop();

    const otherAccount = await openStore('login-b');
    expect(otherAccount.getView()).toMatchObject({ unreadCount: 0, countLoaded: false });
  });

  it('abandons a stuck handshake and connects on the next attempt', async () => {
    server.seed(notice(1));
    server.handshakes.feed = 'never-open';
    const store = createStore();
    store.setSurface(null, true);
    await server.flush();
    const stuck = server.connections('feed').length;

    server.handshakes.feed = 'accept';
    await advance(8_000);
    await advance(35_000);
    await server.flush();

    expect(server.connections('feed').length).toBeGreaterThan(stuck);
    expect(store.getView().items.map((row) => row.title)).toEqual(['Notice 1']);
  });

  it('ignores an unreadable cached badge', async () => {
    localStorage.setItem('daoyuan:notification-badge', '{"scope":"login-a","count":"many"}');
    server.handshakes.feed = 'never-open';
    const store = createStore();
    expect(store.getView().unreadCount).toBe(0);
  });

  it('keeps the cached badge and an unavailable center while sockets are blocked', async () => {
    server.seed(notice(1));
    (await openStore()).stop();

    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 503;
    const store = await openStore();
    expect(store.getView()).toMatchObject({ unreadCount: 1, countLoaded: false, items: [], loading: false, authRejected: false });
    expect(store.getView().error).toMatchObject({ code: 'UNAVAILABLE', stage: 'transport', operation: 'read_list' });

    server.handshakes.feed = 'accept';
    server.handshakes.user = 'accept';
    await advance(2_000);
    expect(store.getView()).toMatchObject({ unreadCount: 1, countLoaded: true, error: undefined });
  });

  it('orders open polls, then other unread, then read, by reminder time', async () => {
    const now = localNow();
    server
      .seed(notice(1, { title: 'Read newest' }), { publishedAt: now - 1_000, readStage: 1 })
      .seed(notice(2, { title: 'Unread older' }), { publishedAt: now - 50_000 })
      .seed(notice(3, { title: 'Unread newer' }), { publishedAt: now - 20_000 })
      .seed(poll(4, now + 60_000, { title: 'Open poll, read' }), { publishedAt: now - 90_000, readStage: 1 })
      .seed(poll(5, now + 60_000, { title: 'Open poll, unread' }), { publishedAt: now - 80_000 })
      // A results reminder is timed by its deadline, not its publication.
      .seed(poll(6, now - 10_000, { title: 'Results' }), { publishedAt: now - 500_000, readStage: 1 })
      .seed(poll(7, now - 40_000, { title: 'Results already read' }), { publishedAt: now - 500, readStage: 2 });
    const store = await openStore();
    expect(titles(store)).toEqual([
      'Open poll, unread',
      'Open poll, read',
      'Results',
      'Unread newer',
      'Unread older',
      'Read newest',
      'Results already read',
    ]);
  });
});

describe('window and history', () => {
  it('moves the lowest ID at a tied window boundary into history when a live notice arrives', async () => {
    const publishedAt = localNow();
    for (let index = 1; index <= NOTIFICATION_WINDOW_SIZE; index++) {
      server.seed(notice(index), { publishedAt, readStage: index === 1 ? 0 : 1 });
    }
    const store = await openStore();
    server.publish(notice(NOTIFICATION_WINDOW_SIZE + 1), { publishedAt });
    await server.flush();

    expect(store.getView()).toMatchObject({ unreadCount: 1, hasMore: true });
    expect(store.canDismiss(notificationIdFixture(1))).toBe(false);
    await settle(store.loadMore());
    expect(store.getView().items.at(-1)).toMatchObject({ id: notificationIdFixture(1), unread: false });
    await settle(store.refresh());
    expect(store.getView()).toMatchObject({ unreadCount: 1, hasMore: true });
  });

  it('keeps the displaced row between the window and a page already in flight', async () => {
    server.windowSize = 2;
    for (let index = 1; index <= 4; index++) server.seed(notice(index), { publishedAt: index });
    const store = await openStore();
    const page = server.hold('page');
    const loading = store.loadMore();
    await server.flush();
    server.publish(notice(5), { publishedAt: 5 });
    await server.flush();
    page.release();
    await settle(loading);

    expect(titles(store)).toEqual(['Notice 5', 'Notice 4', 'Notice 3', 'Notice 2', 'Notice 1']);
    expect(store.getView()).toMatchObject({ unreadCount: 2, hasMore: false });
    expect(store.canDismiss(notificationIdFixture(3))).toBe(false);
  });

  it('restores a displaced row automatically when the live arrival is retracted', async () => {
    for (let index = 1; index <= NOTIFICATION_WINDOW_SIZE; index++) server.seed(notice(index), { publishedAt: index });
    const store = await openStore();
    const arrival = notice(NOTIFICATION_WINDOW_SIZE + 1);
    server.publish(arrival, { publishedAt: localNow() });
    await server.flush();
    expect(store.canDismiss(notificationIdFixture(1))).toBe(false);
    server.remove(arrival.id);
    await server.flush();

    expect(store.canDismiss(notificationIdFixture(1))).toBe(true);
    expect(store.getView()).toMatchObject({ unreadCount: NOTIFICATION_WINDOW_SIZE, hasMore: false });
    const listed = titles(store);
    await settle(store.refresh());
    expect(titles(store)).toEqual(listed);
  });

  it('refills simultaneous vacancies with a single read and leaves the remaining history for Load more', async () => {
    server.windowSize = 3;
    for (let index = 1; index <= 6; index++) server.seed(notice(index), { publishedAt: index });
    const store = await openStore();
    const page = server.hold('page');
    server.remove(notificationIdFixture(6));
    server.remove(notificationIdFixture(5));
    await server.flush();
    page.release();
    await server.flush();

    expect(server.requestsOf('page')).toHaveLength(1);
    expect(titles(store)).toEqual(['Notice 4', 'Notice 3', 'Notice 2']);
    expect(store.getView()).toMatchObject({ unreadCount: 3, hasMore: true });
    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Notice 4', 'Notice 3', 'Notice 2', 'Notice 1']);
  });

  it('keeps the entire history the reader opened when a live notice arrives', async () => {
    server.windowSize = 2;
    for (let index = 1; index <= 4; index++) server.seed(notice(index), { publishedAt: index });
    const store = await openStore();
    await settle(store.loadMore());
    server.publish(notice(5), { publishedAt: 5 });
    await server.flush();

    expect(titles(store)).toEqual(['Notice 5', 'Notice 4', 'Notice 3', 'Notice 2', 'Notice 1']);
    expect(store.getView()).toMatchObject({ unreadCount: 2, hasMore: false });
  });

  it('bounds a closed list and continues from the new tail after a background arrival', async () => {
    server.windowSize = 2;
    server.pageSize = 2;
    for (let index = 1; index <= 5; index++) server.seed(notice(index), { publishedAt: index });
    const store = await openStore();
    await settle(store.loadMore());
    store.setSurface(null, false);
    server.publish(notice(6), { publishedAt: 6 });
    await server.flush();
    store.setSurface(null, true);
    expect(titles(store)).toEqual(['Notice 6', 'Notice 5', 'Notice 4', 'Notice 3']);
    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Notice 6', 'Notice 5', 'Notice 4', 'Notice 3', 'Notice 2', 'Notice 1']);
    expect(store.getView()).toMatchObject({ unreadCount: 2, hasMore: false });
  });

  it('counts only the newest window toward the badge and shows older rows as read', async () => {
    const now = localNow();
    for (let index = 0; index < NOTIFICATION_WINDOW_SIZE + 25; index += 1) {
      server.seed(notice(index + 1), { publishedAt: now - index * 1_000 });
    }
    const store = await openStore();
    expect(store.getView()).toMatchObject({ unreadCount: NOTIFICATION_WINDOW_SIZE, hasMore: true });
    expect(store.getView().items).toHaveLength(NOTIFICATION_WINDOW_SIZE);

    await settle(store.loadMore());
    await server.flush();
    const { items, unreadCount, hasMore } = store.getView();
    expect(items).toHaveLength(NOTIFICATION_WINDOW_SIZE + 20);
    expect(unreadCount).toBe(NOTIFICATION_WINDOW_SIZE);
    expect(hasMore).toBe(true);
    expect(items.slice(NOTIFICATION_WINDOW_SIZE).every((row) => !row.unread)).toBe(true);

    await settle(store.loadMore());
    expect(store.getView().items).toHaveLength(NOTIFICATION_WINDOW_SIZE + 25);
    expect(store.getView().hasMore).toBe(false);
  });

  it('appends history pages in server order without re-ranking and only window rows can be dismissed', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.pageSize = 1;
    server
      .seed(poll(1, now + 120_000, { title: 'Window' }), { publishedAt: now - 1_000 })
      // Server order follows deadlines; reminder order would put the later publication first.
      .seed(poll(2, now + 60_000, { title: 'Earlier publication' }), { publishedAt: now - 900_000 })
      .seed(poll(3, now + 30_000, { title: 'Later publication' }), { publishedAt: now - 100_000 });
    const store = await openStore();
    expect(titles(store)).toEqual(['Window']);

    await settle(store.loadMore());
    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Window', 'Earlier publication', 'Later publication']);
    expect(store.canDismiss(item(store, 'Window').id)).toBe(true);
    expect(store.canDismiss(item(store, 'Earlier publication').id)).toBe(false);
    expect(store.getView().items.slice(1).every((row) => !row.unread)).toBe(true);
    expect(store.getView().hasMore).toBe(false);
  });

  it('keeps the window copy of a row that history also returned', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.seed(notice(1, { title: 'Newest' }), { publishedAt: now - 1_000 });
    server.seed(notice(2, { title: 'Older' }), { publishedAt: now - 2_000 });
    const store = await openStore();
    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Newest', 'Older']);

    // An edit puts the history row into the window: it must not appear twice.
    server.publish(notice(2, { title: 'Older, edited', contentRevision: 2 }));
    await server.flush();
    expect(titles(store)).toEqual(['Newest', 'Older, edited']);
  });

  it('treats an edit to a row older than the window as history, not an arrival', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.seed(notice(1, { title: 'Newest' }), { publishedAt: now - 1_000 });
    server.seed(notice(2, { title: 'Older' }), { publishedAt: now - 2_000 });
    const store = await openStore();
    const arrivals: string[] = [];
    store.subscribeArrivals((items) => arrivals.push(...items.map((item) => item.title)));
    const badge = store.getView().unreadCount;
    await settle(store.loadMore());

    server.publish(notice(2, { title: 'Older, edited', contentRevision: 2 }), { publishedAt: now - 2_000 });
    await server.flush();
    await test.advance(250);

    expect(store.getView().unreadCount).toBe(badge);
    expect(arrivals).toEqual([]);
    expect(titles(store)).toEqual(['Newest', 'Older, edited']);
  });

  it('keeps loaded history when moving between the list and a detail', async () => {
    server.windowSize = 1;
    server.seed(details()).seed(notice(2), { publishedAt: 1 });
    const store = await openStore();
    await settle(store.loadMore());
    const before = titles(store);
    store.setSurface(id, false);
    await server.flush();
    store.setSurface(null, true);
    await server.flush();
    expect(titles(store)).toEqual(before);
    expect(server.requestsOf('page')).toHaveLength(1);
  });

  it('drops a history page that was overtaken by a newer timeline', async () => {
    server.windowSize = 1;
    const now = localNow();
    server.seed(notice(1), { publishedAt: now - 1_000 }).seed(notice(2), { publishedAt: now - 2_000 });
    const store = await openStore();
    const page = server.hold('page');
    const loading = store.loadMore();
    await server.flush();
    expect(store.getView().loadingMore).toBe(true);

    await settle(store.refresh());
    await server.flush();
    page.release();
    await settle(loading);
    await server.flush();
    expect(store.getView().loadingMore).toBe(false);
    expect(titles(store)).toEqual(['Notice 1']);
    expect(store.getView().hasMore).toBe(true);

    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Notice 1', 'Notice 2']);
  });

  it('shows a failed history load, and a retried snapshot clears it', async () => {
    server.windowSize = 1;
    const now = localNow();
    server.seed(notice(1), { publishedAt: now - 1_000 }).seed(notice(2), { publishedAt: now - 2_000 });
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    server.hold('page').release(fakeReply.error('UNAVAILABLE'));
    await settle(store.loadMore());
    expect(store.getView().error).toMatchObject({ operation: 'read_history', stage: 'rejected', status: 503 });
    expect(store.getView().loadingMore).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);

    await settle(store.refresh());
    expect(store.getView().error).toBeUndefined();
    expect(store.getView().hasMore).toBe(true);
  });
});

describe('deadlines and the server clock', () => {
  it('derives stages from the server clock instead of the local one', async () => {
    server.clockSkew = 60_000;
    const now = localNow();
    server
      .seed(poll(1, now + 30_000, { title: 'Past by the server clock' }))
      .seed(poll(2, now + 90_000, { title: 'Open by the server clock' }));
    const store = await openStore();
    expect(item(store, 'Past by the server clock').currentStage).toBe(2);
    expect(item(store, 'Open by the server clock').currentStage).toBe(1);
    await advance(29_999);
    expect(item(store, 'Open by the server clock').currentStage).toBe(1);
    await advance(1);
    expect(item(store, 'Open by the server clock').currentStage).toBe(2);
  });

  it('flips a poll at its deadline and announces its results reminder once', async () => {
    const now = localNow();
    server.seed(poll(1, now + 30_000), { readStage: 1 });
    const store = await openStore();
    const arrivals = recordArrivals(store);
    const onChange = vi.fn();
    store.subscribe(onChange);
    expect(store.getView()).toMatchObject({ unreadCount: 0 });

    await advance(30_000);
    expect(onChange).toHaveBeenCalled();
    expect(store.getView().unreadCount).toBe(1);
    expect(arrivals).toEqual([]);
    await advance(ARRIVAL_FLUSH_MS);
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]).toMatchObject([{ title: 'Poll 1', currentStage: 2, unread: true }]);
    // No server wakeup or broadcast was needed for any of this.
    expect(server.requests).toEqual([]);

    await advance(10 * 60_000);
    server.publish(poll(1, now + 30_000, { contentRevision: 2 }));
    await advance(ARRIVAL_FLUSH_MS);
    expect(arrivals).toHaveLength(1);
  });

  it('announces every deadline that passed while the machine slept', async () => {
    const now = localNow();
    server.seed(poll(1, now + 30_000), { readStage: 1 });
    server.seed(poll(2, now + 60_000), { readStage: 1 });
    const store = await openStore();
    const arrivals = recordArrivals(store);

    // The wall clock jumps past both deadlines before the first timer gets to run.
    wallClockJump = 120_000;
    await advance(30_000);
    await advance(ARRIVAL_FLUSH_MS);

    expect(arrivals.flat().map((arrival) => arrival.title).sort()).toEqual(['Poll 1', 'Poll 2']);
    expect(store.getView().unreadCount).toBe(2);
  });

  it('announces nothing at a deadline whose results are already read', async () => {
    const now = localNow();
    server.seed(poll(1, now + 30_000), { readStage: 2 });
    const store = await openStore();
    const arrivals = recordArrivals(store);
    await advance(30_000 + ARRIVAL_FLUSH_MS);
    expect(arrivals).toEqual([]);
    expect(store.getView().unreadCount).toBe(0);
  });

  it('flips each of several deadlines in turn', async () => {
    const now = localNow();
    server.seed(poll(1, now + 30_000), { readStage: 1 }).seed(poll(2, now + 60_000), { readStage: 1 });
    const store = await openStore();
    await advance(30_000);
    expect(store.getView().unreadCount).toBe(1);
    await advance(30_000);
    expect(store.getView().unreadCount).toBe(2);
  });

  it('rereads an open detail at its deadline', async () => {
    server.seed(details({ closesAt: localNow() + 30_000 }));
    const store = await openDetailStore();
    const before = server.requestsOf('detail').length;
    await advance(30_000);
    expect(server.requestsOf('detail').length).toBe(before + 1);
    expect(store.getView().detail).toMatchObject({ currentStage: 2, unread: true });
  });

  it('flips a poll in loaded history at its deadline, without announcing it', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.seed(poll(1, now + 120_000), { readStage: 1 }).seed(poll(2, now + 30_000));
    const store = await openStore();
    const arrivals = recordArrivals(store);
    await settle(store.loadMore());
    expect(item(store, 'Poll 2').currentStage).toBe(1);

    await advance(30_000 + ARRIVAL_FLUSH_MS);
    expect(item(store, 'Poll 2')).toMatchObject({ currentStage: 2, unread: false });
    expect(item(store, 'Poll 1').currentStage).toBe(1);
    expect(arrivals).toEqual([]);
  });

  it('closes and rereads an open detail outside the window at its deadline', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.seed(poll(1, now + 120_000)).seed(poll(2, now + 30_000));
    const store = createStore();
    store.setSurface(notificationIdFixture(2), false);
    await server.flush();
    expect(store.getView().detail).toMatchObject({ title: 'Poll 2', currentStage: 1 });
    const before = server.requestsOf('detail').length;

    await advance(30_000);
    expect(store.getView().detail).toMatchObject({ title: 'Poll 2', currentStage: 2, unread: false });
    expect(server.requestsOf('detail').length).toBe(before + 1);
  });
});

describe('arrivals', () => {
  it('treats rows unread at connect as history and announces a live upsert', async () => {
    server.seed(notice(1));
    const store = createStore();
    const arrivals = recordArrivals(store);
    await advance(CONNECT_DELAY_MS + ARRIVAL_FLUSH_MS);
    expect(store.getView().unreadCount).toBe(1);
    expect(arrivals).toEqual([]);

    server.publish(notice(2, { title: 'Live' }));
    await advance(ARRIVAL_FLUSH_MS);
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]).toMatchObject([{ title: 'Live', unread: true }]);
    expect(store.getView().unreadCount).toBe(2);
  });

  it('coalesces arrivals within one flush', async () => {
    const store = await openStore();
    const arrivals = recordArrivals(store);
    server.publish(notice(1));
    server.publish(notice(2));
    await advance(ARRIVAL_FLUSH_MS);
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0].map((arrival) => arrival.title).sort()).toEqual(['Notice 1', 'Notice 2']);
  });

  it('does not announce an edit, or a new row that is already read', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const arrivals = recordArrivals(store);
    server.publish(notice(1, { title: 'Edited', contentRevision: 2 }));
    await advance(ARRIVAL_FLUSH_MS);
    expect(titles(store)).toEqual(['Edited']);

    server.writeMark(notificationIdFixture(2), 1);
    await server.flush();
    server.publish(notice(2));
    await advance(ARRIVAL_FLUSH_MS);
    expect(arrivals).toEqual([]);
  });

  it('does not announce what landed before the join or while disconnected', async () => {
    server.handshakes.user = 'no-hello';
    const store = await openStore();
    const arrivals = recordArrivals(store);
    server.publish(notice(1, { title: 'Before the join' }));
    await server.flush();
    server.sendHello('user');
    await advance(ARRIVAL_FLUSH_MS);
    expect(store.getView().unreadCount).toBe(1);
    expect(arrivals).toEqual([]);

    server.handshakes.user = 'accept';
    server.closeAll(1006);
    await server.flush();
    server.seed(notice(2, { title: 'While disconnected' }));
    await advance(1_000 + ARRIVAL_FLUSH_MS);
    expect(store.getView().unreadCount).toBe(2);
    expect(arrivals).toEqual([]);
  });

  it('does not repeat a results reminder when a reconnect follows the local deadline flip', async () => {
    const now = localNow();
    server.seed(poll(1, now + 2_000), { readStage: 1 });
    const store = await openStore();
    const arrivals = recordArrivals(store);
    await advance(2_000 + ARRIVAL_FLUSH_MS);
    expect(arrivals).toHaveLength(1);

    server.closeAll(1006);
    await advance(60_000);
    expect(store.getView().unreadCount).toBe(1);
    expect(arrivals).toHaveLength(1);
  });

  it('does not announce a results stage first seen in a reconnect hello', async () => {
    const now = localNow();
    const store = await openStore();
    const arrivals = recordArrivals(store);
    server.closeAll(1006);
    await server.flush();
    server.seed(poll(1, now - 1_000), { readStage: 1 });
    await advance(1_000 + ARRIVAL_FLUSH_MS);
    expect(store.getView().unreadCount).toBe(1);
    expect(arrivals).toEqual([]);
  });

  it('forgets pending arrivals when stopped', async () => {
    const store = await openStore();
    const arrivals = recordArrivals(store);
    server.publish(notice(1));
    await server.flush();
    store.stop();
    await advance(60_000);
    expect(arrivals).toEqual([]);
  });
});

describe('marks', () => {
  it('hides a dismissed row at once and confirms the mark', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const hold = server.hold('dismiss');
    const dismissing = store.dismiss(item(store, 'Notice 1'));
    expect(titles(store)).toEqual([]);
    expect(store.getView().unreadCount).toBe(0);
    await server.flush();
    expect(hold.request).toMatchObject({ notificationId: notificationIdFixture(1), stage: 1 });

    hold.release();
    await settle(dismissing);
    expect(titles(store)).toEqual([]);
    expect(server.mark(notificationIdFixture(1))).toEqual({ id: notificationIdFixture(1), readStage: 1, dismissed: true });
  });

  it.each([
    ['unread', undefined, 1],
    ['read', { readStage: 1 } as const, 0],
  ])('rolls a failed dismissal of a(n) %s row back', async (_state, mark, unread) => {
    server.seed(notice(1), mark);
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    server.onRequest('dismiss', () => fakeReply.error('UNAVAILABLE'));
    const error = await failure(settle(store.dismiss(item(store, 'Notice 1'))));
    expect(titles(store)).toEqual(['Notice 1']);
    expect(store.getView().unreadCount).toBe(unread);
    expect(error).toMatchObject({ operation: 'dismiss', stage: 'rejected', status: 503, diagnosticId: 'browser-report-id' });
    expect(error.outcome).toBe('unknown');
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('keeps what another tab wrote when a dismissal rolls back', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const hold = server.hold('dismiss');
    const dismissing = failure(store.dismiss(item(store, 'Notice 1')));
    await server.flush();
    server.writeMark(notificationIdFixture(1), 1);
    await server.flush();

    hold.release(fakeReply.error('UNAVAILABLE'));
    await settle(dismissing);
    expect(item(store, 'Notice 1').unread).toBe(false);
  });

  it('restores a dismissed row as read, and rolls back a failed restore', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const dismissed = item(store, 'Notice 1');
    await settle(store.dismiss(dismissed));

    const hold = server.hold('restore');
    const restoring = store.restore(dismissed);
    expect(titles(store)).toEqual(['Notice 1']);
    expect(item(store, 'Notice 1').unread).toBe(false);
    await server.flush();
    hold.release(fakeReply.error('UNAVAILABLE'));
    expect(await failure(settle(restoring))).toMatchObject({ operation: 'restore' });
    expect(titles(store)).toEqual([]);

    await settle(store.restore(dismissed));
    expect(item(store, 'Notice 1').unread).toBe(false);
    expect(server.mark(notificationIdFixture(1))).toEqual({ id: notificationIdFixture(1), readStage: 1, dismissed: false });
    expect(store.getView().unreadCount).toBe(0);
  });

  it('keeps marks monotonic across tabs of an account', async () => {
    server.seed(poll(1, localNow() - 60_000));
    const older = await openStore();
    const newer = await openStore();
    expect(older.getView().unreadCount).toBe(1);

    await settle(newer.acknowledge(notificationIdFixture(1), 2));
    await server.flush();
    expect(older.getView().unreadCount).toBe(0);

    // An older tab still acknowledging the first stage cannot undo the newer one.
    await settle(older.acknowledge(notificationIdFixture(1), 1));
    await server.flush();
    expect(server.mark(notificationIdFixture(1))?.readStage).toBe(2);
    for (const tab of [older, newer]) {
      expect(tab.getView().unreadCount).toBe(0);
      expect(item(tab, 'Poll 1').unread).toBe(false);
    }
  });

  it('applies another tab’s dismissal and restore, including across a delayed read response', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const other = await openStore();
    const read = server.hold('read');
    const reading = store.acknowledge(notificationIdFixture(1), 1);
    await server.flush();

    await settle(other.dismiss(item(other, 'Notice 1')));
    await server.flush();
    expect(titles(store)).toEqual([]);

    read.release();
    await settle(reading);
    await server.flush();
    expect(titles(store)).toEqual([]);

    server.writeMark(notificationIdFixture(1), 0, false);
    await server.flush();
    expect(titles(store)).toEqual(['Notice 1']);
    expect(item(store, 'Notice 1').unread).toBe(false);
  });

  it('keeps a newer results stage unread when an earlier acknowledgement arrives late', async () => {
    const now = localNow();
    server.seed(poll(1, now + 5_000));
    const store = await openStore();
    const read = server.hold('read');
    const reading = store.acknowledge(notificationIdFixture(1), 1);
    await server.flush();
    await advance(5_000);
    read.release();
    await settle(reading);
    expect(item(store, 'Poll 1')).toMatchObject({ currentStage: 2, unread: true });
    expect(store.getView().unreadCount).toBe(1);
  });

  it('loses an acknowledgement while the user socket is down', async () => {
    server.seed(notice(1));
    const store = await openStore();
    server.handshakes.user = 'never-open';
    server.closeAll(1006, 'user');
    await server.flush();

    const acknowledging = failure(store.acknowledge(notificationIdFixture(1), 1));
    await advance(8_000);
    expect(await settle(acknowledging)).toMatchObject({ operation: 'acknowledge', stage: 'transport' });
    expect(item(store, 'Notice 1').unread).toBe(true);

    server.handshakes.user = 'accept';
    for (const socket of server.connections('user')) socket.drop(1006);
    await advance(60_000);
    expect(server.requestsOf('read')).toEqual([]);
    expect(store.getView().unreadCount).toBe(1);
  });
});

describe('reconnecting', () => {
  it('replaces all state with fresh hellos', async () => {
    server.windowSize = 1;
    const now = localNow();
    server
      .seed(notice(1, { title: 'Removed while away' }), { publishedAt: now - 1_000 })
      .seed(notice(2, { title: 'Read elsewhere' }), { publishedAt: now - 2_000 });
    const store = await openStore();
    await settle(store.loadMore());
    expect(titles(store)).toHaveLength(2);

    server.closeAll(1006);
    await server.flush();
    expect(titles(store)).toHaveLength(2);
    server.reset().seed(notice(3, { title: 'Published while away' }), { publishedAt: now }).seed(notice(2, { title: 'Read elsewhere' }), { publishedAt: now - 2_000, readStage: 1 });
    await advance(1_000);
    expect(titles(store)).toEqual(['Published while away']);
    expect(store.getView()).toMatchObject({ unreadCount: 1, hasMore: true, error: undefined });

    await settle(store.loadMore());
    expect(titles(store)).toEqual(['Published while away', 'Read elsewhere']);
  });

  it('reconnects only the socket that dropped, and rereads an open detail', async () => {
    server.seed(details());
    await openDetailStore();
    const reads = server.requestsOf('detail').length;
    const userSocket = server.connected('user')[0];
    server.closeAll(1006, 'feed');
    await advance(1_000);
    expect(server.connections('feed')).toHaveLength(2);
    expect(server.connections('user')).toEqual([userSocket]);
    expect(server.requestsOf('detail').length).toBeGreaterThan(reads);
  });

  it.each([1001, 1006, 1011, 4403])('reconnects after a %i close', async (code) => {
    server.seed(notice(1));
    const store = await openStore();
    server.closeAll(code);
    await advance(1_000);
    expect(server.connected('feed')).toHaveLength(1);
    expect(store.getView().authRejected).toBe(false);
  });

  it('backs off between attempts, and a recovered network retries at once', async () => {
    vi.mocked(Math.random).mockReturnValue(1);
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'never-open';
    server.ticketReply = 503;
    const store = await openStore();
    const attempts = () => server.connections('feed').length;
    expect(attempts()).toBe(1);
    await advance(1_249);
    expect(attempts()).toBe(1);
    await advance(1);
    expect(attempts()).toBe(2);
    await advance(2_249);
    expect(attempts()).toBe(2);
    await advance(1);
    expect(attempts()).toBe(3);
    await advance(10 * 60_000);
    const settled = attempts();
    expect(settled).toBeLessThan(30);
    expect(store.getView().authRejected).toBe(false);

    window.dispatchEvent(new Event('online'));
    await server.flush();
    expect(attempts()).toBe(settled + 1);
  });

  it('keeps its place in the backoff when a request connects at once during an outage', async () => {
    vi.mocked(Math.random).mockReturnValue(1);
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'never-open';
    server.ticketReply = 503;
    const store = await openStore();
    const attempts = () => server.connections('feed').length;
    await advance(1_250);
    await advance(2_250);
    expect(attempts()).toBe(3);

    // The third failure waits 4.25 s; a request connects now instead.
    void store.refresh();
    await server.flush();
    expect(attempts()).toBe(4);
    // The fourth failure waits on the next rung, 8.25 s, not the first rung's 1.25 s.
    await advance(8_249);
    expect(attempts()).toBe(4);
    await advance(1);
    expect(attempts()).toBe(5);
  });

  it('keeps backing off while sockets drop soon after opening, and resets once one stays up', async () => {
    vi.mocked(Math.random).mockReturnValue(1);
    await openStore();
    const attempts = () => server.connections('feed').length;
    server.closeAll(1006, 'feed');
    await advance(1_250);
    expect(attempts()).toBe(2);

    server.closeAll(1006, 'feed');
    await advance(2_249);
    expect(attempts()).toBe(2);
    await advance(1);
    expect(attempts()).toBe(3);

    await advance(10_000);
    server.closeAll(1006, 'feed');
    await advance(1_250);
    expect(attempts()).toBe(4);
  });

  it('stops every timer, socket and retry when stopped', async () => {
    server.seed(poll(1, localNow() + 60_000));
    const store = await openStore();
    server.handshakes.feed = 'fail';
    server.closeAll(1006, 'feed');
    await server.flush();
    store.stop();
    await server.flush();
    expect(server.sockets.filter((socket) => socket.live)).toEqual([]);
    const before = server.sockets.length;
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(10 * 60_000);
    expect(server.sockets).toHaveLength(before);
  });

  it('waits for a hidden tab to return before reconnecting', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('visible');
    server.seed(notice(1));
    await openStore();
    visibility.mockReturnValue('hidden');
    server.closeAll(1006);
    await advance(10 * 60_000);
    expect(server.sockets).toHaveLength(2);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await server.flush();
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
  });
});

describe('authentication', () => {
  it('treats close 4401 as auth rejection and does not reconnect', async () => {
    server.seed(details());
    const store = await openStore();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(titles(store)).toEqual(['Weekly vote']);

    server.closeAll(4401, 'feed');
    await server.flush();
    expect(listener).toHaveBeenCalled();
    expect(store.getView()).toMatchObject({ authRejected: true, items: [], unreadCount: 0, countLoaded: false, loading: false, detail: undefined });
    await advance(10 * 60_000);
    expect(server.connections('feed')).toHaveLength(1);
    expect(server.ticketRequests).toBe(0);
  });

  it('stays rejected when a rejected store is stopped and started again', async () => {
    server.handshakes.feed = 'auth-close';
    server.handshakes.user = 'auth-close';
    const store = await openStore();
    expect(store.getView().authRejected).toBe(true);

    store.stop();
    store.start();
    await advance(60_000);

    expect(server.sockets).toHaveLength(2);
  });

  it('ends a failed handshake with a ticket 401 as auth rejection', async () => {
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 401;
    const store = await openStore();
    expect(store.getView().authRejected).toBe(true);
    // One failed handshake pair costs one ticket request.
    expect(server.ticketRequests).toBe(1);
    await advance(60_000);
    expect(server.sockets).toHaveLength(2);
    expect(server.ticketRequests).toBe(1);
  });

  it('reconnects a failed handshake with a ticket subprotocol and remembers ticket mode', async () => {
    server.requireTicket = true;
    server.seed(notice(1));
    const store = await openStore();
    expect(store.getView().countLoaded).toBe(false);
    expect(server.ticketRequests).toBe(1);

    await advance(1_000);
    expect(store.getView()).toMatchObject({ countLoaded: true, unreadCount: 1, error: undefined, authRejected: false });
    for (const socket of server.connected('feed').concat(server.connected('user'))) {
      expect(socket.protocols).toEqual([NOTIFICATION_SOCKET_PROTOCOL, `${NOTIFICATION_TICKET_PROTOCOL_PREFIX}${server.issuedTicket}`]);
    }
    expect(server.ticketRequests).toBe(1);
    store.stop();

    // The next visit tries a ticket first, so no plain upgrade fails first.
    const before = server.sockets.length;
    const next = await openStore();
    expect(next.getView().countLoaded).toBe(true);
    expect(server.sockets.slice(before)).toHaveLength(2);
    expect(server.sockets.slice(before).every((socket) => socket.protocols.length === 2)).toBe(true);
  });

  it('forgets ticket mode after it has gone unused for a week', async () => {
    server.requireTicket = true;
    const first = await openStore();
    await advance(1_000);
    first.stop();

    server.requireTicket = false;
    await advance(8 * 24 * 60 * 60 * 1_000);
    const before = server.sockets.length;
    await openStore();
    expect(server.sockets.slice(before).map((socket) => socket.protocols)).toEqual([[], []]);
  });

  it('rejects when a remembered ticket mode finds the session gone', async () => {
    server.requireTicket = true;
    const first = await openStore();
    await advance(1_000);
    first.stop();

    server.ticketReply = 401;
    const before = server.sockets.length;
    const store = await openStore();
    expect(store.getView().authRejected).toBe(true);
    expect(server.sockets).toHaveLength(before);
  });

  it('gives up on a ticket whose answer stalls after its headers, and reconnects', async () => {
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 'stalled body';
    const store = await openStore();
    expect(server.ticketRequests).toBe(1);

    server.handshakes.feed = 'accept';
    server.handshakes.user = 'accept';
    // The ticket's deadline ends the stalled read; the retry then connects.
    await advance(8_000);
    await advance(2_000);

    expect(store.getView()).toMatchObject({ countLoaded: true, authRejected: false });
  });

  it.each([503, 'network-error'] as const)('keeps retrying when the ticket request answers %s', async (reply) => {
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = reply;
    const store = await openStore();
    expect(store.getView().authRejected).toBe(false);
    expect(store.getView().error).toMatchObject({ stage: 'transport' });

    server.handshakes.feed = 'accept';
    server.handshakes.user = 'accept';
    await advance(2_000);
    expect(store.getView()).toMatchObject({ countLoaded: true, authRejected: false, error: undefined });
  });
});

describe('requests', () => {
  /** An acknowledgement the server receives and never answers. */
  async function unansweredRead(reporting?: NotificationFailureRecorder) {
    server.seed(notice(1));
    const store = await openStore('login-a', reporting);
    server.onRequest('read', () => fakeReply.silence());
    const acknowledging = failure(store.acknowledge(notificationIdFixture(1), 1));
    await server.flush();
    return { store, acknowledging };
  }

  it.each([
    [1006, 'closed-abnormally'],
    [1011, 'server-error'],
    [4999, 'closed-otherwise'],
  ])('keeps the close code of a socket that drops with a request in flight (%i)', async (code, reason) => {
    const { acknowledging } = await unansweredRead();
    server.closeAll(code, 'user');
    await server.flush();
    expect(await acknowledging).toMatchObject({
      reason: 'connection-lost', cause: { _tag: 'NotificationConnectionLost', reason, code },
    });
  });

  it('carries the server record of a refused ticket into the shown error, a waiting request and the copied report', async () => {
    const report = vi.fn(() => 'browser-report-id');
    const rayId = '9f2b3c4d5e6f7a8b-HKG';
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 503;
    server.ticketHeaders = { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': rayId };
    const store = await openStore('login-a', { report });
    const shown = store.getView().error;
    expect(shown).toMatchObject({ reason: 'socket-not-open', status: 503, failureId, rayId });

    const voting = failure(store.vote(id, ballot));
    await advance(8_000);
    // The recovery read of an unconfirmed vote waits as long.
    await advance(8_000);
    expect(await voting).toMatchObject({ reason: 'open-timeout', status: 503, failureId, rayId, diagnosticId: failureId });
    expect(report).not.toHaveBeenCalled();

    const copied = notificationFailureDiagnostics(shown, null).report;
    expect(copied).toContain(failureId);
    expect(copied).toContain(rayId);
  });

  it('settles a request at once when its answer does not match the contract', async () => {
    const report = vi.fn(() => 'browser-report-id');
    const { acknowledging } = await unansweredRead({ report });
    const [request] = server.requestsOf('read');
    server.pushRaw('user', JSON.stringify({ type: 'res', id: request.id, ok: false, code: 'CODE_OF_A_NEWER_WORKER' }));
    await server.flush();
    expect(await acknowledging).toMatchObject({ reason: 'response-incompatible', stage: 'result', operation: 'acknowledge' });
    expect(report).toHaveBeenCalledTimes(1);
    expect(server.connected('user')).toHaveLength(1);
  });

  it.each([
    ['the page closes the channel', (store: NotificationStore) => { store.stop(); }, { reason: 'channel-stopped' }],
    ['the session ends', () => { server.closeAll(4401); }, { code: 'UNAUTHENTICATED', status: 401 }],
  ])('reports nothing for a request in flight when %s', async (_case, end, expected) => {
    const report = vi.fn(() => 'browser-report-id');
    const { store, acknowledging } = await unansweredRead({ report });
    end(store);
    await server.flush();
    expect(await acknowledging).toMatchObject(expected);
    expect(report).not.toHaveBeenCalled();
  });

  it('shows a defect while applying a refresh and raises it to the page', async () => {
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    const raised: unknown[] = [];
    vi.stubGlobal('reportError', (error: unknown) => { raised.push(error); });
    const defect = new TypeError('broken listener');
    store.subscribe(vi.fn().mockImplementationOnce(() => { throw defect; }));
    // The other read would clear the error when it lands.
    server.onRequest('snapshot', (request) => request.path === 'user' ? fakeReply.silence() : undefined);

    await settle(store.refresh());

    expect(raised).toEqual([defect]);
    expect(store.getView().error).toBe(defect);
    expect(report).not.toHaveBeenCalled();
  });

  it('raises a defect of an operation whose caller only shows what it rejects with', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const raised: unknown[] = [];
    vi.stubGlobal('reportError', (error: unknown) => { raised.push(error); });
    const defect = new TypeError('broken listener');
    store.subscribe(vi.fn().mockImplementationOnce(() => { throw defect; }));
    server.onRequest('read', () => fakeReply.data({ id: notificationIdFixture(1), readStage: 1, dismissed: false }));

    expect(await failure(settle(store.acknowledge(notificationIdFixture(1), 1)))).toBe(defect);
    expect(raised).toEqual([defect]);
  });

  it('rejects pending requests as transport failures when the socket closes', async () => {
    server.seed(notice(1));
    const store = await openStore();
    server.onRequest('read', () => fakeReply.silence());
    const acknowledging = failure(store.acknowledge(notificationIdFixture(1), 1));
    await server.flush();
    server.closeAll(1006, 'user');
    await server.flush();
    const error = await settle(acknowledging);
    expect(error).toBeInstanceOf(NotificationRequestError);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', stage: 'transport', operation: 'acknowledge', status: null });
  });

  it('settles a refresh at the first failed snapshot and shows that failure', async () => {
    const store = await openStore();
    server.onRequest('snapshot', (request) => request.path === 'feed' ? fakeReply.error('UNAVAILABLE') : fakeReply.silence());

    // The user snapshot never answers; the refresh still settles once the feed's fails.
    await settle(store.refresh());

    expect(store.getView().error).toMatchObject({ operation: 'read_list', code: 'UNAVAILABLE', stage: 'rejected' });
  });

  it('rejects a request the server never answers as a transport failure', async () => {
    server.seed(notice(1));
    const store = await openStore();
    server.onRequest('read', () => fakeReply.silence());
    const acknowledging = failure(store.acknowledge(notificationIdFixture(1), 1));
    await advance(10_000);
    expect(await settle(acknowledging)).toMatchObject({ reason: 'response-timeout', stage: 'transport', operation: 'acknowledge' });
  });

  it('never sends a queued vote after the account scope closes', async () => {
    server.seed(details());
    server.handshakes.feed = 'never-open';
    const store = createStore();
    store.setSurface(null, true);
    await server.flush();
    const voting = failure(store.vote(id, ballot));
    await server.flush();
    store.stop();
    // Neither the vote nor its recovery read waits for a socket a stopped store will not open.
    await server.flush();
    expect(await voting).toMatchObject({ operation: 'vote', reason: 'channel-stopped', stage: 'transport', voteRecovery: 'failed' });
    expect(server.requests).toEqual([]);
    expect(server.connections('feed').every((socket) => !socket.live)).toBe(true);
  });

  it('ignores malformed frames and stays connected', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const before = store.getView();
    const listener = vi.fn();
    store.subscribe(listener);
    for (const data of [
      'not json',
      '{"type":"unknown"}',
      '{"type":"upsert","row":{"id":"not-a-uuid"}}',
      '{"type":"hello","rows":"nope","next":null,"now":1}',
      '{"type":"mark","mark":{"id":"not-a-uuid","readStage":9,"dismissed":false}}',
      '{"type":"res","id":987654,"ok":true,"data":{}}',
      '{"type":"res","id":"not-a-number","ok":true}',
      new ArrayBuffer(4),
      'null',
    ]) {
      server.pushRaw('feed', data);
      server.pushRaw('user', data);
    }
    await server.flush();
    expect(store.getView()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
  });

  it('reports an undecodable response once, as a response failure', async () => {
    server.seed(details());
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    server.onRequest('snapshot', () => fakeReply.data({ nonsense: true }));
    await settle(store.refresh());
    expect(store.getView().error).toMatchObject({ operation: 'read_list', stage: 'result', reason: 'response-incompatible', code: 'UNAVAILABLE', status: null, diagnosticId: 'browser-report-id' });
    expect((store.getView().error as Error).cause).toBeDefined();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('keeps the server failure ID of a rejected request without reporting it again', async () => {
    server.seed(details());
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    server.onRequest('snapshot', () => fakeReply.error('UNAVAILABLE', failureId));
    await settle(store.refresh());
    expect(store.getView().error).toMatchObject({ status: 503, failureId, diagnosticId: failureId });
    expect(report).not.toHaveBeenCalled();
  });

  it('does not report a business rejection or a read made while offline', async () => {
    server.windowSize = 1;
    server.seed(details()).seed(notice(2), { publishedAt: 1 });
    const report = vi.fn(() => 'browser-report-id');
    const store = await openStore('login-a', { report });
    server.onRequest('page', () => fakeReply.close());
    await settle(store.loadMore());
    expect(store.getView().error).toMatchObject({ operation: 'read_history', stage: 'transport' });
    await advance(1_000);

    server.onRequest('vote', () => fakeReply.error('INVALID_SELECTION'));
    const error = await failure(settle(store.vote(id, ballot)));
    expect(error).toMatchObject({ stage: 'rejected', code: 'INVALID_SELECTION', status: 400, diagnosticId: null });
    expect(error.outcome).toBe('rejected');
    expect(report).not.toHaveBeenCalled();
  });
});

describe('details', () => {
  it('shares an opening read with the first hello and same-revision updates', async () => {
    server.seed(details());
    const held = server.hold('detail');
    const store = await openDetailStore();
    server.publish(details());
    await server.flush();
    expect(server.requestsOf('detail')).toHaveLength(1);
    held.release();
    await server.flush();
    expect(store.getView().detail?.id).toBe(id);
  });

  it('keeps a newer edit when the opening response arrives last', async () => {
    server.seed(details());
    const store = await openStore();
    const held = server.hold('detail');
    store.setSurface(id, false);
    await server.flush();
    server.publish(details({ title: 'Edited', contentRevision: 2 }));
    await server.flush();
    held.release(fakeReply.data(details()));
    await server.flush();
    expect(store.getView().detail).toMatchObject({ title: 'Edited', contentRevision: 2 });
  });

  it('reads a detail on opening and shows a cached copy while rereading it', async () => {
    server.seed(details());
    const store = await openStore();
    const first = server.hold('detail');
    store.setSurface(id, false);
    await server.flush();
    expect(store.getView()).toMatchObject({ detail: undefined, detailLoading: true });
    first.release();
    await server.flush();
    expect(store.getView()).toMatchObject({ detail: { id, currentStage: 1, unread: true }, detailLoading: false });

    store.setSurface(null, true);
    await server.flush();
    server.seed(details({ title: 'Changed while closed', contentRevision: 2 }));
    const second = server.hold('detail');
    store.setSurface(id, false);
    await server.flush();
    expect(store.getView()).toMatchObject({ detail: { title: 'Weekly vote' }, detailLoading: false });
    second.release();
    await server.flush();
    expect(store.getView().detail).toMatchObject({ title: 'Changed while closed' });
  });

  it('rereads an open detail only for a new revision of that notification', async () => {
    server.seed(details()).seed(notice(2));
    const store = await openDetailStore();
    const reads = () => server.requestsOf('detail').length;
    const before = reads();

    server.publish(notice(2, { title: 'Another edit', contentRevision: 2 }));
    server.publish(details());
    await server.flush();
    expect(reads()).toBe(before);

    server.publish(details({ title: 'Edited', contentRevision: 2 }));
    await server.flush();
    expect(reads()).toBe(before + 1);
    expect(store.getView().detail).toMatchObject({ title: 'Edited', contentRevision: 2 });
  });

  it('stops showing a removed notification', async () => {
    server.seed(details());
    const store = await openDetailStore();
    expect(store.getView().detail).toBeDefined();
    server.remove(id);
    await server.flush();
    expect(store.getView().detail).toBeUndefined();
    expect(store.getView().detailError).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(titles(store)).toEqual([]);
  });

  it('stops showing a detail whose reread is rejected as gone', async () => {
    server.seed(details());
    const store = await openDetailStore();
    server.onRequest('detail', () => fakeReply.error('NOT_FOUND'));
    expect(await settle(store.rereadDetail(id))).toBe(false);
    expect(store.getView().detail).toBeUndefined();
    expect(store.getView().detailError).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps showing a detail whose reread cannot reach the server, and recovers', async () => {
    server.seed(details());
    const store = await openDetailStore();
    const offline = fakeReply.error('UNAVAILABLE');
    let reply: typeof offline | undefined = offline;
    server.onRequest('detail', () => reply);
    expect(await settle(store.rereadDetail(id))).toBe(false);
    expect(store.getView().detail).toMatchObject({ id });
    expect(store.getView().detailError).toMatchObject({ code: 'UNAVAILABLE' });

    reply = undefined;
    expect(await settle(store.rereadDetail(id))).toBe(true);
    expect(store.getView().detail).toMatchObject({ id });
    expect(store.getView().detailError).toBeUndefined();
  });

  it('shows a history detail as read', async () => {
    server.windowSize = 1;
    server.seed(notice(1), { publishedAt: localNow() }).seed(notice(2), { publishedAt: 1 });
    const store = await openStore();
    await settle(store.loadMore());
    store.setSurface(notificationIdFixture(2), false);
    await server.flush();
    expect(store.getView().detail).toMatchObject({ id: notificationIdFixture(2), unread: false });
  });

  it('adopts a mark for the displayed detail', async () => {
    server.seed(details());
    const store = await openDetailStore();
    await settle(store.acknowledge(id, 1));
    expect(store.getView().detail).toMatchObject({ unread: false });
    expect(server.requestsOf('read')).toMatchObject([{ notificationId: id, stage: 1 }]);
    expect(store.getView().unreadCount).toBe(0);
  });
});

describe('votes', () => {
  it('uses a committed vote response directly, without any read', async () => {
    server.seed(details());
    const store = await openDetailStore();
    const before = server.requests.length;
    await settle(store.vote(id, ballot));
    expect(server.requests.slice(before).map((request) => request.op)).toEqual(['vote']);
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    store.setSurface(null, true);
    expect(item(store, 'Weekly vote').participatedPolls).toBe(1);
  });

  it('updates vote counts on opening and on the own vote only', async () => {
    server.seed(details());
    const store = await openDetailStore();
    const counts = () => store.getView().detail?.polls[0].options.map((option) => option.votes);
    expect(counts()).toEqual([1, 1]);

    // Another account's vote changes the server, which does not tell this browser.
    server.seed(details({ polls: details().polls.map((entry) => ({ ...entry, voterCount: 3, options: entry.options.map((option, index) => ({ ...option, votes: index === 0 ? 2 : 1, rank: index + 1 })) })) }));
    await advance(10 * 60_000);
    expect(counts()).toEqual([1, 1]);

    await settle(store.vote(id, { ...ballot, selectedOptionIds: [details().polls[0].options[1].id] }));
    expect(store.getView().detail?.polls[0].voterCount).toBe(4);
    expect(counts()?.sort()).toEqual([2, 2]);
  });

  it('learns another tab’s participation from a voted frame', async () => {
    server.seed(details());
    const store = await openStore();
    const other = await openStore();
    await settle(other.vote(id, ballot));
    await server.flush();
    expect(item(store, 'Weekly vote').participatedPolls).toBe(1);
  });

  it.each(['vote response', 'voted frame'])('updates a poll displaced into history from the %s', async (source) => {
    server.windowSize = 1;
    server.seed(details()).seed(notice(1));
    const store = await openStore();
    await settle(store.loadMore());
    store.setSurface(id, false);
    await server.flush();
    server.publish(poll(2, localNow() + 7_200_000));
    await server.flush();
    expect(store.canDismiss(id)).toBe(false);

    if (source === 'vote response') {
      // Deliver the response alone so the broadcast cannot mask a stale row.
      server.onRequest('vote', () => fakeReply.data(details({ participatedPolls: 1 })));
      await settle(store.vote(id, ballot));
    } else {
      server.push('feed', { type: 'voted', id, participatedPolls: 1 });
      await server.flush();
    }
    store.setSurface(null, true);
    expect(item(store, 'Weekly vote').participatedPolls).toBe(1);
  });

  it('keeps another open detail intact when an earlier vote response arrives late', async () => {
    const nextId = notificationIdFixture(2);
    server.seed(details()).seed(details({ id: nextId, title: 'Another vote' }));
    const store = await openDetailStore();
    const held = server.hold('vote');
    const voting = store.vote(id, ballot);
    await server.flush();

    store.setSurface(nextId, false);
    await server.flush();
    expect(store.getView().detail?.id).toBe(nextId);
    await settle(store.vote(nextId, ballot));
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);

    held.release();
    await settle(voting);
    await server.flush();
    expect(store.getView().detail).toMatchObject({ id: nextId, title: 'Another vote' });
    store.setSurface(id, false);
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);
  });

  it('keeps loading the next detail while a vote on the previous one recovers', async () => {
    const nextId = notificationIdFixture(2);
    server.seed(details()).seed(details({ id: nextId, title: 'Another vote' }));
    const store = await openDetailStore();
    const vote = server.hold('vote');
    const voting = failure(store.vote(id, ballot));
    await server.flush();

    const next = server.hold('detail');
    store.setSurface(nextId, false);
    await server.flush();
    vote.release(fakeReply.error('CONTENT_REVISION_CONFLICT'));
    await settle(voting);
    expect(store.getView().detailLoading).toBe(true);

    next.release();
    await server.flush();
    expect(store.getView().detail?.id).toBe(nextId);
  });

  it('saves a vote while an acknowledgement is pending and preserves the acknowledgement’s error', async () => {
    server.seed(details());
    const store = await openDetailStore();
    const read = server.hold('read');
    const reading = failure(store.acknowledge(id, 1));
    await server.flush();

    await settle(store.vote(id, ballot));
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);

    read.release(fakeReply.error('UNAVAILABLE'));
    expect(await settle(reading)).toMatchObject({ operation: 'acknowledge', code: 'UNAVAILABLE', status: 503 });
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    expect(store.getView().detail?.unread).toBe(true);
  });

  it.each(['CONTENT_REVISION_CONFLICT', 'POLL_CLOSED'] as const)('rereads the poll after %s', async (code) => {
    server.seed(details());
    const store = await openDetailStore();
    server.seed(details({ title: 'Updated notification', contentRevision: 2 }));
    server.hold('vote').release(fakeReply.error(code));
    const error = await failure(settle(store.vote(id, ballot)));
    expect(error).toMatchObject({ name: 'NotificationRequestError', code, status: 409, voteRecovery: null });
    expect(store.getView().detail).toMatchObject({ title: 'Updated notification', contentRevision: 2 });
  });

  it('treats a vote whose response was lost as unconfirmed and rereads the saved choices', async () => {
    server.seed(details());
    const report = vi.fn(() => 'browser-report-id');
    const store = await openDetailStore({ report });
    server.onRequest('vote', (request) => {
      // The ballot is committed before the connection drops.
      const saved = details({ participatedPolls: 1, polls: details().polls.map((entry) => ({ ...entry, selectedOptionIds: request.vote.selectedOptionIds })) });
      server.seed(saved);
      return fakeReply.close();
    });
    const voting = failure(store.vote(id, ballot));
    await server.flush();
    await advance(1_000);

    const error = await settle(voting);
    expect(error).toMatchObject({ operation: 'vote', stage: 'transport', status: null, diagnosticId: 'browser-report-id', voteRecovery: 'reread' });
    expect(error.outcome).toBe('unknown');
    expect(report).toHaveBeenCalledTimes(1);
    expect(store.getView().detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    expect(store.getView().detailError).toBeUndefined();
  });

  it('keeps the vote outcome unknown when the recovery read fails too', async () => {
    server.seed(details());
    const store = await openDetailStore({ report: () => null });
    let offline = true;
    server.onRequest('vote', () => fakeReply.error('UNAVAILABLE'));
    server.onRequest('detail', () => offline ? fakeReply.error('UNAVAILABLE') : undefined);
    const error = await failure(settle(store.vote(id, ballot)));
    expect(error.voteRecovery).toBe('failed');
    expect(store.getView().detail).toMatchObject({ id });

    offline = false;
    expect(await settle(store.rereadDetail(id))).toBe(true);
    expect(store.getView().detailError).toBeUndefined();
  });
});

describe('heartbeat', () => {
  it('pings on an interval and keeps a socket that answers', async () => {
    server.seed(notice(1));
    await openStore();
    const sockets = [...server.sockets];
    await advance(44_999);
    expect(server.pings).toBe(0);
    await advance(1);
    expect(server.pings).toBe(2);
    await advance(45_000);
    expect(server.pings).toBe(4);
    expect(server.sockets).toEqual(sockets);
    expect(sockets.every((socket) => socket.live)).toBe(true);
  });

  it('does not ping from a hidden tab', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    await openStore();
    await advance(10 * 60_000);
    expect(server.pings).toBe(0);
  });

  it('drops a socket with no pong and reconnects with a fresh hello', async () => {
    server.seed(notice(1));
    const store = await openStore();
    const [feed, user] = server.sockets;
    server.answerPings = false;
    await advance(45_000 + 9_999);
    expect(feed.live).toBe(true);
    await advance(1);
    expect(feed.live).toBe(false);
    expect(user.live).toBe(false);
    expect(feed.closeCode).toBe(1000);
    server.answerPings = true;
    server.seed(notice(2));
    await advance(1_000);
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
    expect(store.getView().unreadCount).toBe(2);
  });

  it('probes a returning tab’s socket and drops it sooner when it stays silent', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('visible');
    await openStore();
    server.answerPings = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await server.flush();
    expect(server.pings).toBe(2);
    await advance(2_999);
    expect(server.sockets[0].live).toBe(true);
    await advance(1);
    expect(server.sockets[0].live).toBe(false);
  });
});
