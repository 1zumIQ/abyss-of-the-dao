// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';

import {
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  voteNotificationCommandCodec,
  type NotificationList,
} from '@daoyuan/notifications/contracts';
import {
  firstNotificationOptionId as optionId,
  jsonResponse as json,
  notificationDetailsFixture as details,
  notificationId as id,
  notificationListFixture,
  notificationPollId as pollId,
  secondNotificationOptionId as secondOptionId,
  TestNotificationSocket as TestSocket,
} from '../../testing/fixtures';

import { NotificationRequestError, useNotifications, type NotificationFailureReporting } from './use-notifications';

const detailPath = `/api/notifications/${id}`;
const countPath = '/api/notifications/unread-count';
const listPath = '/api/notifications?page=0';

function page(pageNumber: number, title = `Page ${pageNumber}`): NotificationList {
  const item = details({
    id: pageNumber === 0 ? id : `${pageNumber + 4}1111111-1111-4111-8111-111111111111`,
    title,
    unread: false,
  });
  const result = notificationListFixture(item, pageNumber, pageNumber < 3);
  result.items[0].publishedAt = 1_750_000_000_000 - pageNumber * 60_000;
  return result;
}

function response(url: string) {
  if (url === countPath) return json(notificationUnreadCountCodec.encode({ unreadCount: 1 }));
  if (url.includes('?page=')) return json(notificationListCodec.encode(page(Number(new URL(url, 'https://test.invalid').searchParams.get('page')))));
  return json(notificationDetailsCodec.encode(details()));
}

function mount(visible = false, reporting?: NotificationFailureReporting) {
  const cache = new Map();
  const initialProps: { listVisible: boolean; detailId: string | null } = { listVisible: visible, detailId: null };
  return renderHook(({ listVisible, detailId }: { listVisible: boolean; detailId: string | null }) => (
    useNotifications(detailId, listVisible, reporting)
  ), {
    initialProps,
    wrapper: ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => cache }}>{children}</SWRConfig>,
  });
}

const detailReads = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === detailPath).length;
const feedReads = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === countPath || url === listPath).length;

/** Opens both feed subscriptions, which repeats each first feed read once. */
async function openFeeds() {
  const firstReads = feedReads();
  await act(() => TestSocket.connections.filter((socket) => !socket.url.pathname.includes('/detail/')).forEach((socket) => socket.open()));
  await waitFor(() => expect(feedReads()).toBe(2 * firstReads));
}

/** Shows the detail once its activation read and its settled-subscription read have both started. */
async function showDetail(hook: ReturnType<typeof mount>) {
  const before = detailReads();
  hook.rerender({ listVisible: false, detailId: id });
  await act(() => TestSocket.connections[2].open());
  await waitFor(() => expect(detailReads()).toBe(before + 2));
  await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
}

async function mountReadyList(reporting?: NotificationFailureReporting) {
  const hook = mount(true, reporting);
  await openFeeds();
  await waitFor(() => expect(hook.result.current.loadingMore).toBe(false));
  await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
  return hook;
}

beforeEach(() => {
  TestSocket.connections = [];
  vi.stubGlobal('WebSocket', TestSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Notification query ownership', () => {
  it('keeps repeated dismiss and Undo read once through socket invalidations', async () => {
    const target = details({ title: 'Dismissible notice', polls: [], closesAt: null });
    const other = details({ id: '88888888-8888-4888-8888-888888888888', title: 'Other notice', polls: [], closesAt: null });
    let hidden = false;
    let unread = true;
    const finish: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/dismiss')) {
        const { dismissed } = dismissNotificationCommandCodec.decodeJson(init.body as string).data;
        // The read acknowledgement can signal before the dismissal POST responds.
        if (dismissed) unread = false;
        return new Promise<Response>((resolve) => finish.push(() => {
          hidden = dismissed;
          resolve(json(dismissNotificationResultCodec.encode({ id, dismissed })));
        }));
      }
      if (url === countPath) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: 1 + Number(unread) })));
      const pageNumber = Number(new URL(url, 'https://test.invalid').searchParams.get('page'));
      return Promise.resolve(json(notificationListCodec.encode({
        page: pageNumber, hasMore: pageNumber === 0, dismissedIds: hidden ? [id] : [],
        items: pageNumber === 0 ? notificationListFixture(other).items : hidden ? [] : notificationListFixture({ ...target, unread }).items,
      })));
    }));
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    expect(hook.result.current.items).toHaveLength(2);
    const summary = hook.result.current.items.find((item) => item.id === id)!;
    const undo = hook.result.current.restore;
    let dismiss: Promise<void> | undefined;
    act(() => { dismiss = hook.result.current.dismiss(summary); });
    await waitFor(() => expect(finish).toHaveLength(1));
    expect(hook.result.current.items.map((item) => item.id)).toEqual([other.id]);
    expect(hook.result.current.unreadCount).toBe(1);
    await act(() => TestSocket.connections[1].signal());
    expect(hook.result.current.unreadCount).toBe(1);
    expect(hook.result.current.items.map((item) => item.id)).toEqual([other.id]);

    let restore: Promise<void> | undefined;
    act(() => { restore = undo(summary); });
    expect(hook.result.current.items.find((item) => item.id === id)?.unread).toBe(false);
    expect(hook.result.current.unreadCount).toBe(1);
    let repeated: Promise<void> | undefined;
    act(() => { repeated = hook.result.current.dismiss(summary); });
    expect(hook.result.current.items.map((item) => item.id)).toEqual([other.id]);
    expect(hook.result.current.unreadCount).toBe(1);
    await act(async () => { finish[0](); await dismiss; });
    await waitFor(() => expect(finish).toHaveLength(2));
    await act(() => TestSocket.connections[1].signal());
    expect(hook.result.current.items.map((item) => item.id)).toEqual([other.id]);
    await act(async () => { finish[1](); await restore; });
    await waitFor(() => expect(finish).toHaveLength(3));
    await act(async () => { finish[2](); await repeated; });
    expect(hook.result.current.items.map((item) => item.id)).toEqual([other.id]);
    expect(hook.result.current.unreadCount).toBe(1);

    // Undo retains its snapshot even if refreshing clears loaded history.
    await act(() => hook.result.current.refresh());
    act(() => { restore = undo(summary); });
    expect(hook.result.current.items.find((item) => item.id === id)?.unread).toBe(false);
    await waitFor(() => expect(finish).toHaveLength(4));
    await act(async () => { finish[3](); await restore; });
    expect(hook.result.current.items.find((item) => item.id === id)?.unread).toBe(false);
    expect(hook.result.current.unreadCount).toBe(1);
  });

  it('rolls a failed dismissal back into loaded history and keeps it unread on Undo', async () => {
    const target = page(1, 'Older notice');
    target.items[0].unread = true;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/dismiss')) return Promise.resolve(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
      if (url.endsWith('?page=1')) return Promise.resolve(json(notificationListCodec.encode(target)));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    await act(async () => { await expect(hook.result.current.dismiss(target.items[0])).rejects.toMatchObject({ code: 'UNAVAILABLE' }); });
    expect(hook.result.current.items.find((item) => item.id === target.items[0].id)?.unread).toBe(true);
    expect(hook.result.current.unreadCount).toBe(1);
    await act(() => hook.result.current.restore(target.items[0]));
    expect(hook.result.current.items.find((item) => item.id === target.items[0].id)?.unread).toBe(true);
    expect(hook.result.current.unreadCount).toBe(1);
  });

  it('reconciles another tab’s dismissals across retained history and a delayed read response', async () => {
    const target = details({ polls: [], closesAt: null });
    const older = details({ id: '88888888-8888-4888-8888-888888888888', title: 'Older notice', polls: [], closesAt: null });
    let dismissedIds: string[] = [];
    let acknowledged = false;
    let finishRead: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/read')) return new Promise<Response>((resolve) => { finishRead = () => {
        acknowledged = true;
        resolve(json(notificationDetailsCodec.encode({ ...target, unread: false })));
      }; });
      if (url === countPath) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: dismissedIds.length > 0 ? 0 : acknowledged ? 1 : 2 })));
      const pageNumber = Number(new URL(url, 'https://test.invalid').searchParams.get('page'));
      const snapshot = notificationListFixture(pageNumber === 0 ? { ...target, unread: !acknowledged } : older, pageNumber, pageNumber === 0);
      return Promise.resolve(json(notificationListCodec.encode({
        ...snapshot, dismissedIds,
        items: snapshot.items.filter((item) => !dismissedIds.includes(item.id)),
      })));
    }));
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    expect(new Set(hook.result.current.items.map((item) => item.id))).toEqual(new Set([id, older.id]));
    let read: Promise<void> | undefined;
    act(() => { read = hook.result.current.acknowledge(id, 1); });
    await waitFor(() => expect(finishRead).toBeDefined());

    dismissedIds = [id, older.id];
    await act(() => TestSocket.connections[1].signal());
    await waitFor(() => expect(hook.result.current.items).toEqual([]));
    await act(async () => { finishRead?.(); await read; });
    expect(hook.result.current.items).toEqual([]);

    // Another tab's Undo restores the authoritative homepage and retained older row.
    dismissedIds = [];
    await act(() => TestSocket.connections[1].signal());
    await waitFor(() => expect(new Set(hook.result.current.items.map((item) => item.id))).toEqual(new Set([id, older.id])));
    expect(hook.result.current.items.find((item) => item.id === id)?.unread).toBe(false);
  });

  it('loads only a count while the list is closed and reads page 0 when it opens', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = mount();
    await openFeeds();
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(1));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([countPath, countPath]);
    await act(() => TestSocket.connections[0].signal());
    await waitFor(() => expect(fetcher.mock.calls).toHaveLength(3));
    expect(fetcher.mock.calls.every(([url]) => url === countPath)).toBe(true);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([countPath, countPath, countPath, listPath]);
  });

  it('reads the first count and list before their subscriptions settle, then rereads once both do', async () => {
    let unreadCount = 1;
    let title = 'Before subscribing';
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url === countPath
      ? json(notificationUnreadCountCodec.encode({ unreadCount }))
      : json(notificationListCodec.encode(notificationListFixture(details({ title })))))));
    const hook = mount(true);
    // Neither socket has opened, failed or timed out, yet both HTTP snapshots are displayed.
    await waitFor(() => expect(hook.result.current.items.map((item) => item.title)).toEqual(['Before subscribing']));
    expect(hook.result.current).toMatchObject({ unreadCount: 1, loading: false });
    expect(feedReads()).toBe(2);

    // Changes committed before the subscriptions settle have no signal to announce them.
    unreadCount = 2;
    title = 'Changed before subscribing';
    await act(() => TestSocket.connections[0].open());
    expect(feedReads()).toBe(2);
    await act(() => TestSocket.connections[1].open());
    await waitFor(() => expect(hook.result.current.items.map((item) => item.title)).toEqual(['Changed before subscribing']));
    expect(hook.result.current.unreadCount).toBe(2);
    expect(feedReads()).toBe(4);
    await act(() => TestSocket.connections[1].signal());
    await waitFor(() => expect(feedReads()).toBe(6));
  });

  it('waits for an in-flight first count read before its settled-subscription reread', async () => {
    const finish: Array<(value: Response) => void> = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { finish.push(resolve); })));
    const hook = mount();
    expect(finish).toHaveLength(1);
    await act(() => TestSocket.connections.forEach((socket) => socket.open()));
    expect(finish).toHaveLength(1);
    await act(() => finish[0](json(notificationUnreadCountCodec.encode({ unreadCount: 1 }))));
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(1));
    await waitFor(() => expect(finish).toHaveLength(2));
    await act(() => finish[1](json(notificationUnreadCountCodec.encode({ unreadCount: 2 }))));
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(2));
    expect(finish).toHaveLength(2);
  });

  it.each([0, 1])('refreshes count and one homepage for feed channel %i, never loaded history pages', async (channel) => {
    let timeline = 'Original';
    const fetcher = vi.fn((url: string) => Promise.resolve(url.includes('?page=')
      ? json(notificationListCodec.encode(page(Number(new URL(url, 'https://test.invalid').searchParams.get('page')), timeline)))
      : response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    await act(() => hook.result.current.loadMore());
    expect(hook.result.current.items).toHaveLength(3);
    const before = fetcher.mock.calls.length;
    timeline = 'Updated';
    await act(() => TestSocket.connections[channel].signal());
    await waitFor(() => expect(hook.result.current.items.map((item) => item.title)).toEqual(['Updated', 'Original', 'Original']));
    expect(fetcher.mock.calls.slice(before).map(([url]) => url).sort()).toEqual([countPath, '/api/notifications?page=0'].sort());
    await act(() => hook.result.current.loadMore());
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=1');
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Updated', 'Updated']);
    expect(new Set(hook.result.current.items.map((item) => item.id)).size).toBe(2);
  });

  it('binds detail changes to one detail and feed changes to a count when viewing details', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    await showDetail(hook);
    const beforeDetail = fetcher.mock.calls.length;
    await act(() => TestSocket.connections[2].signal());
    await waitFor(() => expect(fetcher.mock.calls).toHaveLength(beforeDetail + 1));
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe(detailPath);
    const beforeFeed = fetcher.mock.calls.length;
    await act(() => TestSocket.connections[0].signal());
    await waitFor(() => expect(fetcher.mock.calls).toHaveLength(beforeFeed + 1));
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe(countPath);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=0'));
    expect(hook.result.current.items).toHaveLength(2);
    await act(() => hook.result.current.loadMore());
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=1');
    expect(hook.result.current.items).toHaveLength(2);
  });

  it('reads a first detail before its subscription settles, then rereads once it does', async () => {
    let title = 'Before subscribing';
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url === detailPath
      ? json(notificationDetailsCodec.encode(details({ title, unread: false })))
      : response(url))));
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    // The detail socket has not opened, yet the HTTP snapshot is already displayed.
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('Before subscribing'));
    expect(hook.result.current.detailLoading).toBe(false);
    expect(detailReads()).toBe(1);

    // A change committed before the subscription opens has no signal to announce it.
    title = 'Changed before subscribing';
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('Changed before subscribing'));
    expect(detailReads()).toBe(2);
    await act(() => TestSocket.connections[2].signal());
    await waitFor(() => expect(detailReads()).toBe(3));
  });

  it('waits for an in-flight first detail read before its settled-subscription reread', async () => {
    const finish: Array<(value: Response) => void> = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => url === detailPath
      ? new Promise<Response>((resolve) => { finish.push(resolve); })
      : Promise.resolve(response(url))));
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await waitFor(() => expect(finish).toHaveLength(1));
    await act(() => TestSocket.connections[2].open());
    expect(hook.result.current.detailLoading).toBe(true);
    expect(finish).toHaveLength(1);
    await act(() => finish[0](json(notificationDetailsCodec.encode(details({ title: 'First snapshot' })))));
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('First snapshot'));
    await waitFor(() => expect(finish).toHaveLength(2));
    await act(() => finish[1](json(notificationDetailsCodec.encode(details({ title: 'Settled snapshot' })))));
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('Settled snapshot'));
    expect(finish).toHaveLength(2);
  });

  it('does not reread a rejected detail after its subscription is withdrawn', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url === detailPath
      ? json(notificationErrorCodec.encode({ code: 'NOT_FOUND' }), 404)
      : response(url))));
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await waitFor(() => expect(hook.result.current.detailError).toMatchObject({ code: 'NOT_FOUND', status: 404 }));
    await waitFor(() => expect(TestSocket.connections[2].closed).toBe(true));
    await act(async () => { await Promise.resolve(); });
    expect(detailReads()).toBe(1);
    expect(hook.result.current.detailLoading).toBe(false);
  });

  it('stops showing a detail whose settled-subscription read is rejected', async () => {
    let deleted = false;
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url !== detailPath ? response(url) : deleted
      ? json(notificationErrorCodec.encode({ code: 'NOT_FOUND' }), 404)
      : json(notificationDetailsCodec.encode(details())))));
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));

    // Deleted after the first read but before the subscription opened.
    deleted = true;
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detailError).toMatchObject({ code: 'NOT_FOUND', status: 404 }));
    expect(hook.result.current.detail).toBeUndefined();
    expect(detailReads()).toBe(2);

    // A later successful read of the same notification shows it again.
    deleted = false;
    await act(() => hook.result.current.refresh());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    expect(hook.result.current.detailError).toBeUndefined();
  });

  it('rereads a cached detail changed while closed when the same notification reopens', async () => {
    let title = 'Original';
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url === detailPath
      ? json(notificationDetailsCodec.encode(details({ title, unread: false })))
      : response(url))));
    const hook = await mountReadyList();
    await showDetail(hook);
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('Original'));

    hook.rerender({ listVisible: true, detailId: null });
    title = 'Updated while closed';
    await act(() => TestSocket.connections[1].signal());
    expect(detailReads()).toBe(2);

    // Reopening reads at once instead of waiting for the new subscription.
    hook.rerender({ listVisible: false, detailId: id });
    await waitFor(() => expect(hook.result.current.detail?.title).toBe('Updated while closed'));
    expect(detailReads()).toBe(3);
    await act(() => TestSocket.connections[3].open());
    await waitFor(() => expect(detailReads()).toBe(4));
  });

  it('keeps the current homepage item when an updated timeline overlaps retained history', async () => {
    let moved = false;
    const fetcher = vi.fn((url: string) => {
      if (moved && url.endsWith('?page=0')) {
        return Promise.resolve(json(notificationListCodec.encode({ ...page(0), items: page(1, 'Moved to homepage').items })));
      }
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    await act(() => hook.result.current.loadMore());
    moved = true;
    await act(() => TestSocket.connections[0].signal());
    await waitFor(() => expect(hook.result.current.items[0].title).toBe('Moved to homepage'));
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Moved to homepage', 'Page 2']);
    expect(new Set(hook.result.current.items.map((item) => item.id)).size).toBe(2);
  });

  it('discards a history response that arrives after its timeline changed', async () => {
    let finishHistory: ((value: Response) => void) | undefined;
    const fetcher = vi.fn((url: string) => url.endsWith('?page=1')
      ? new Promise<Response>((resolve) => { finishHistory = resolve; }) : Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    let pending: Promise<void> | undefined;
    act(() => { pending = hook.result.current.loadMore(); });
    await waitFor(() => expect(finishHistory).toBeDefined());
    await act(() => TestSocket.connections[0].signal());
    await act(async () => { finishHistory?.(json(notificationListCodec.encode(page(1, 'Obsolete history')))); await pending; });
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0']);
    expect(hook.result.current.loadingMore).toBe(false);
  });

  it('keeps retained pages ordered after acknowledging a notice and restarts history from the new homepage', async () => {
    const target = { ...page(1).items[0], title: 'Notice to read', pollCount: 0, unread: true, publishedAt: 300, closesAt: null };
    const read = { ...page(2).items[0], title: 'Already read', pollCount: 0, publishedAt: 500, closesAt: null };
    const result = { ...page(2).items[0], id: 'A1111111-1111-4111-8111-111111111111', title: 'Result A', currentStage: 2 as const, publishedAt: 100, closesAt: 600 };
    const otherResult = { ...result, id: result.id.toLowerCase(), title: 'Result a' };
    const acknowledgedTarget = details({ id: target.id, title: target.title, polls: [], closesAt: null, unread: false });
    let acknowledged = false;
    let finishHistory: ((value: Response) => void) | undefined;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith(`/${target.id}/read`)) {
        acknowledged = true;
        return Promise.resolve(json(notificationDetailsCodec.encode(acknowledgedTarget)));
      }
      if (url.endsWith('?page=1')) {
        const items = [acknowledged ? { ...target, unread: false } : target, read, otherResult, result];
        return Promise.resolve(json(notificationListCodec.encode({ page: 1, hasMore: !acknowledged, items })));
      }
      if (url.endsWith('?page=2')) return new Promise<Response>((resolve) => { finishHistory = resolve; });
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Notice to read', 'Result A', 'Result a', 'Already read']);
    let pending: Promise<void> | undefined;
    act(() => { pending = hook.result.current.loadMore(); });
    await waitFor(() => expect(finishHistory).toBeDefined());
    await act(() => hook.result.current.acknowledge(target.id, 1));
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Result A', 'Result a', 'Already read', 'Notice to read']);
    await act(async () => {
      finishHistory?.(json(notificationListCodec.encode(page(2, 'Obsolete history'))));
      await pending;
    });
    await waitFor(() => expect(hook.result.current.loadingMore).toBe(false));
    await act(() => hook.result.current.loadMore());
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=1');
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Result A', 'Result a', 'Already read', 'Notice to read']);
  });

  it('uses a committed vote response directly without rereading the unread count', async () => {
    const saved = details({ participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }] });
    let voted = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) { voted = true; return Promise.resolve(json(notificationDetailsCodec.encode(saved))); }
      if (voted && url.endsWith('?page=0')) return Promise.resolve(json(notificationListCodec.encode({ ...page(0), items: page(0).items.map((item) => ({ ...item, participatedPolls: 1 })) })));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    const before = fetcher.mock.calls.length;
    await act(async () => {
      await hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    });
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([`${detailPath}/vote`]);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items[0].participatedPolls).toBe(1));
  });

  it('keeps a newer homepage and another detail intact when an earlier vote response arrives late', async () => {
    const nextId = '66666666-6666-4666-8666-666666666666';
    const nextDetail = details({ id: nextId, title: 'Another vote' });
    let finishVote: ((value: Response) => void) | undefined;
    let newerHomepage = false;
    const fetcher = vi.fn((url: string) => {
      if (url === `${detailPath}/vote`) return new Promise<Response>((resolve) => { finishVote = resolve; });
      if (url.endsWith(`/${nextId}/vote`)) return Promise.resolve(json(notificationDetailsCodec.encode({
        ...nextDetail, participatedPolls: 1, polls: [{ ...nextDetail.polls[0], selectedOptionIds: [optionId] }],
      })));
      if (url.endsWith(`/${nextId}`)) return Promise.resolve(json(notificationDetailsCodec.encode(nextDetail)));
      if (newerHomepage && url.endsWith('?page=0')) {
        return Promise.resolve(json(notificationListCodec.encode({ ...page(0), items: [...page(0).items, ...page(1, 'Newly published').items] })));
      }
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    let vote: Promise<void> | undefined;
    act(() => { vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 }); });
    await waitFor(() => expect(finishVote).toBeDefined());
    newerHomepage = true;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(2));
    hook.rerender({ listVisible: false, detailId: nextId });
    await act(() => TestSocket.connections.at(-1)?.open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(nextId));
    await act(() => hook.result.current.vote(nextId, { pollId, selectedOptionIds: [optionId], contentRevision: 1 }));
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    await act(async () => {
      finishVote?.(json(notificationDetailsCodec.encode(details({
        participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }],
      }))));
      await vote;
    });
    expect(hook.result.current.detail?.id).toBe(nextId);
    expect(hook.result.current.detail?.title).toBe('Another vote');
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(2));
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Newly published']);
    expect(hook.result.current.items[0].participatedPolls).toBe(0);
  });

  it('saves a vote while an acknowledgement is pending and preserves its eventual error', async () => {
    let finishRead: ((value: Response) => void) | undefined;
    const saved = details({ participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }] });
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/read')) return new Promise<Response>((resolve) => { finishRead = resolve; });
      if (url.endsWith('/vote')) return Promise.resolve(json(notificationDetailsCodec.encode(saved)));
      return Promise.resolve(response(url));
    }));
    const hook = await mountReadyList();
    await showDetail(hook);
    const read = hook.result.current.acknowledge(id, 1);
    const rejectedRead = expect(read).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
    await waitFor(() => expect(finishRead).toBeDefined());
    const vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    try {
      await waitFor(() => expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]));
    } finally {
      await act(async () => {
        finishRead?.(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
        await rejectedRead;
        await vote;
      });
    }
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    expect(hook.result.current.detail?.participatedPolls).toBe(1);
  });

  it('aborts active mutations and never sends queued votes after the account scope closes', async () => {
    let finishRead: ((value: Response) => void) | undefined;
    let finishVote: ((value: Response) => void) | undefined;
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith('/read') || url.endsWith('/vote')) {
        if (options?.signal) signals.push(options.signal);
        return new Promise<Response>((resolve) => {
          if (url.endsWith('/read')) finishRead = resolve;
          else finishVote = resolve;
        });
      }
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = mount();
    const read = hook.result.current.acknowledge(id, 1);
    await waitFor(() => expect(finishRead).toBeDefined());
    const vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    let settled: Promise<PromiseSettledResult<void>[]> = Promise.allSettled([read, vote]);
    let settledResults: PromiseSettledResult<void>[] | undefined;
    try {
      await waitFor(() => expect(finishVote).toBeDefined());
      const replacement = hook.result.current.vote(id, { pollId, selectedOptionIds: [secondOptionId], contentRevision: 1 });
      settled = Promise.allSettled([read, vote, replacement]);
    } finally {
      hook.unmount();
      finishRead?.(json(notificationDetailsCodec.encode(details({ unread: false }))));
      finishVote?.(json(notificationDetailsCodec.encode(details({
        participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }],
      }))));
      settledResults = await settled;
    }
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(settledResults).toEqual([
      { status: 'rejected', reason: expect.objectContaining({ name: 'AbortError' }) },
      { status: 'rejected', reason: expect.objectContaining({ name: 'AbortError' }) },
      { status: 'rejected', reason: expect.objectContaining({ name: 'AbortError' }) },
    ]);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([countPath, `${detailPath}/read`, `${detailPath}/vote`]);
  });

  it('adopts newer content returned by an acknowledgement and keeps success when a followup count fails', async () => {
    const updated = details({
      contentRevision: 2, title: 'Revised vote', body: 'Updated voting instructions.',
      closesAt: Date.now() + 120_000, unread: false,
      polls: [{ ...details().polls[0], question: 'Choose the revised theme' }],
    });
    let read = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/read')) { read = true; return Promise.resolve(json(notificationDetailsCodec.encode(updated))); }
      if (read && url === countPath) return Promise.resolve(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    const before = fetcher.mock.calls.length;
    await act(() => hook.result.current.acknowledge(id, 1));
    expect(hook.result.current.detail).toMatchObject({
      contentRevision: 2, title: updated.title, body: updated.body, closesAt: updated.closesAt,
      unread: false, polls: [{ question: updated.polls[0].question }],
    });
    expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([`${detailPath}/read`, countPath]);
  });

  it('keeps a newer result unread when an earlier stage acknowledgement arrives late', async () => {
    const original = details();
    const publishedResult = details({
      title: 'Published result', contentRevision: 2, currentStage: 2, unread: true,
      closesAt: Date.now() - 60_000, participatedPolls: 1,
      polls: [{ ...original.polls[0], selectedOptionIds: [optionId] }],
    });
    let resultPublished = false;
    let finishRead: ((value: Response) => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/read')) return new Promise<Response>((resolve) => { finishRead = resolve; });
      if (url === detailPath) return Promise.resolve(json(notificationDetailsCodec.encode(resultPublished ? publishedResult : original)));
      return Promise.resolve(response(url));
    }));
    const hook = await mountReadyList();
    await showDetail(hook);
    const read = hook.result.current.acknowledge(id, 1);
    await waitFor(() => expect(finishRead).toBeDefined());
    resultPublished = true;
    await act(() => TestSocket.connections[2].signal());
    await waitFor(() => expect(hook.result.current.detail?.currentStage).toBe(2));
    await act(async () => {
      finishRead?.(json(notificationDetailsCodec.encode({ ...original, unread: false })));
      await read;
    });
    expect(hook.result.current.detail).toMatchObject({
      title: publishedResult.title, contentRevision: 2, currentStage: 2, unread: true,
      closesAt: publishedResult.closesAt, participatedPolls: 1,
      polls: [{ selectedOptionIds: [optionId] }],
    });
  });

  it.each(['saved', 'failed'] as const)('keeps replacement votes ordered after reopening a detail when the first vote is %s', async (firstOutcome) => {
    let finishFirstVote: ((value: Response) => void) | undefined;
    const submittedSelections: string[][] = [];
    const fetcher = vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith('/vote')) {
        const { selectedOptionIds } = voteNotificationCommandCodec.decodeJson(options?.body as string).data;
        submittedSelections.push(selectedOptionIds);
        if (submittedSelections.length === 1) return new Promise<Response>((resolve) => { finishFirstVote = resolve; });
        return Promise.resolve(json(notificationDetailsCodec.encode(details({
          participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds }],
        }))));
      }
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    const first = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    const settledFirst = firstOutcome === 'saved' ? first : expect(first).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
    await waitFor(() => expect(finishFirstVote).toBeDefined());
    hook.rerender({ listVisible: true, detailId: null });
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections.at(-1)?.open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    let replacement: Promise<void> | undefined;
    await act(async () => {
      replacement = hook.result.current.vote(id, { pollId, selectedOptionIds: [secondOptionId], contentRevision: 1 });
      await Promise.resolve();
    });
    expect(submittedSelections).toEqual([[optionId]]);
    await act(async () => {
      finishFirstVote?.(firstOutcome === 'saved' ? json(notificationDetailsCodec.encode(details({
        participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }],
      }))) : json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
      await settledFirst;
      await replacement;
    });
    expect(submittedSelections).toEqual([[optionId], [secondOptionId]]);
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([secondOptionId]);
  });

  it('keeps a newer in-flight homepage when a POST completes', async () => {
    let finishVote: ((value: Response) => void) | undefined;
    const finishHomepages: Array<(value: Response) => void> = [];
    let homepagePending = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) return new Promise<Response>((resolve) => { finishVote = resolve; });
      if (homepagePending && url.endsWith('?page=0')) return new Promise<Response>((resolve) => { finishHomepages.push(resolve); });
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    let vote: Promise<void> | undefined;
    act(() => { vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 }); });
    await waitFor(() => expect(finishVote).toBeDefined());
    homepagePending = true;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(finishHomepages).toHaveLength(1));
    const beforePost = fetcher.mock.calls.length;
    await act(async () => {
      finishVote?.(json(notificationDetailsCodec.encode(details({
        participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId] }],
      }))));
      await vote;
    });
    expect(fetcher.mock.calls.slice(beforePost).filter(([url]) => url === '/api/notifications?page=0')).toHaveLength(1);
    const latestPage = {
      ...page(0),
      items: [...page(0).items.map((item) => ({ ...item, participatedPolls: 1 })), ...page(1, 'Newly published').items],
    };
    await act(() => finishHomepages.forEach((finish) => finish(json(notificationListCodec.encode(latestPage)))));
    await waitFor(() => expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Newly published']));
    expect(hook.result.current.items[0].participatedPolls).toBe(1);
  });

  it('preserves loaded history when returning from a detail without a feed change', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await act(() => hook.result.current.loadMore());
    await act(() => hook.result.current.loadMore());
    await showDetail(hook);
    const beforeBack = fetcher.mock.calls.length;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(beforeBack));
    expect(hook.result.current.items).toHaveLength(3);
    expect(fetcher.mock.calls.slice(beforeBack).map(([url]) => url)).toEqual(['/api/notifications?page=0']);
    await act(() => hook.result.current.loadMore());
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=1');
    expect(hook.result.current.items).toHaveLength(2);
  });

  it('coalesces queued detail refreshes while retaining one followup after a read starts', async () => {
    let conflict = false;
    const finishDetails: Array<(value: Response) => void> = [];
    const latest = details({ contentRevision: 4, title: 'Latest notification' });
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) {
        conflict = true;
        return Promise.resolve(json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), 409));
      }
      if (url.endsWith('/read')) return Promise.resolve(json(notificationDetailsCodec.encode({ ...latest, unread: false })));
      if (conflict && url === detailPath) return new Promise<Response>((resolve) => { finishDetails.push(resolve); });
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    const vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    const pending: Promise<unknown>[] = [expect(vote).rejects.toMatchObject({ code: 'CONTENT_REVISION_CONFLICT' })];
    try {
      await waitFor(() => expect(finishDetails).toHaveLength(1));
      await act(() => {
        for (let index = 0; index < 3; index += 1) {
          TestSocket.connections[2].signal();
          pending.push(hook.result.current.refresh().catch(() => undefined));
        }
      });
      expect(finishDetails).toHaveLength(1);
      await act(() => finishDetails[0](json(notificationDetailsCodec.encode(details({ contentRevision: 2 })))));
      await waitFor(() => expect(finishDetails).toHaveLength(2));
      await act(() => {
        for (let index = 0; index < 3; index += 1) {
          TestSocket.connections[2].signal();
          pending.push(hook.result.current.refresh().catch(() => undefined));
        }
        pending.push(hook.result.current.acknowledge(id, 1).catch(() => undefined));
      });
      await act(() => finishDetails[1](json(notificationDetailsCodec.encode(details({ contentRevision: 3 })))));
      await waitFor(() => expect(finishDetails).toHaveLength(3));
      await act(() => finishDetails[2](json(notificationDetailsCodec.encode(latest))));
      await waitFor(() => expect(hook.result.current.detail).toMatchObject({
        contentRevision: 4, title: latest.title, unread: false,
      }));
      expect(fetcher.mock.calls.filter(([url]) => url === detailPath)).toHaveLength(5);
      await Promise.all(pending);
    } finally {
      hook.unmount();
      await act(async () => {
        finishDetails.forEach((finish) => finish(json(notificationDetailsCodec.encode(latest))));
        await Promise.allSettled(pending);
      });
    }
  });

  it.each([
    { code: 'CONTENT_REVISION_CONFLICT', refresh: 'socket' },
    { code: 'POLL_CLOSED', refresh: 'manual' },
  ] as const)(
    'keeps the $code recovery snapshot when an acknowledgement and $refresh refresh overlap', async ({ code, refresh }) => {
      let conflict = false;
      let readResponseReturned = false;
      let finishRecovery: ((value: Response) => void) | undefined;
      let finishRefresh: ((value: Response) => void) | undefined;
      const recovered = details({ contentRevision: 2, title: 'Updated notification', unread: false });
      const refreshed = { ...recovered, contentRevision: 3, title: 'Latest notification' };
      const fetcher = vi.fn((url: string) => {
        if (url.endsWith('/vote')) { conflict = true; return Promise.resolve(json(notificationErrorCodec.encode({ code }), 409)); }
        if (url.endsWith('/read')) return Promise.resolve().then(() => {
          readResponseReturned = true;
          return json(notificationDetailsCodec.encode(details({ unread: false })));
        });
        if (conflict && url === detailPath) return new Promise<Response>((resolve) => {
          if (!finishRecovery) finishRecovery = resolve;
          else finishRefresh = resolve;
        });
        return Promise.resolve(response(url));
      });
      vi.stubGlobal('fetch', fetcher);
      const hook = await mountReadyList();
      await showDetail(hook);
      const before = fetcher.mock.calls.length;
      const vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
      const rejectedVote = expect(vote).rejects.toMatchObject({ name: 'NotificationRequestError', code, status: 409 });
      await waitFor(() => expect(finishRecovery).toBeDefined());
      let manualRefresh: Promise<void> | undefined;
      let refreshError: unknown;
      await act(() => {
        if (refresh === 'socket') TestSocket.connections[2].signal();
        else manualRefresh = hook.result.current.refresh().catch((error: unknown) => { refreshError = error; });
      });
      const read = hook.result.current.acknowledge(id, 1);
      try {
        await waitFor(() => expect(readResponseReturned).toBe(true));
        await act(async () => {
          finishRecovery?.(json(notificationDetailsCodec.encode(recovered)));
          await rejectedVote;
        });
        expect(hook.result.current.detail?.contentRevision).toBe(2);
        expect(hook.result.current.detail?.title).toBe(recovered.title);
        expect(hook.result.current.detail?.unread).toBe(false);
        await waitFor(() => expect(finishRefresh).toBeDefined());
      } finally {
        await act(async () => {
          finishRecovery?.(json(notificationDetailsCodec.encode(recovered)));
          await rejectedVote;
          finishRefresh?.(json(notificationDetailsCodec.encode(refreshed)));
          await read;
          await manualRefresh;
        });
      }
      await waitFor(() => expect(hook.result.current.detail?.contentRevision).toBe(3));
      expect(hook.result.current.detail?.title).toBe(refreshed.title);
      expect(hook.result.current.detail?.unread).toBe(false);
      expect(refreshError).toBeUndefined();
      expect(fetcher.mock.calls.slice(before).map(([url]) => url).sort()).toEqual([
        `${detailPath}/vote`, detailPath, detailPath, `${detailPath}/read`, countPath,
      ].sort());
    },
  );

  it('reads only the reconnected channel snapshot and has no periodic reads', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    await showDetail(hook);
    vi.useFakeTimers();
    const before = fetcher.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(fetcher.mock.calls).toHaveLength(before);
    await act(async () => {
      TestSocket.connections[2].onclose?.(new CloseEvent('close', { code: 1006 }));
      await vi.advanceTimersByTimeAsync(1_000);
      TestSocket.connections[3].open();
    });
    expect(fetcher.mock.calls.slice(before).every(([url]) => url === detailPath)).toBe(true);
    expect(fetcher.mock.calls.length).toBeGreaterThan(before);
  });
  it('keeps HTTP snapshots usable without reconnecting a rejected subscription', async () => {
    let unreadCount = 1;
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url === countPath
      ? json(notificationUnreadCountCodec.encode({ unreadCount })) : response(url))));
    const hook = mount();
    await openFeeds();
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(1));
    vi.useFakeTimers();
    unreadCount = 2;
    await act(async () => {
      TestSocket.connections[0].onclose?.(new CloseEvent('close', { code: 4403 }));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(hook.result.current.unreadCount).toBe(2);
    expect(hook.result.current.authRejected).toBe(false);
    expect(TestSocket.connections).toHaveLength(2);
  });

  it('bounds failed upgrades, resumes once on tab/network recovery, and cleans up pending work', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    vi.useFakeTimers();
    const hook = mount();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await act(async () => {
        for (const socket of TestSocket.connections.filter((connection) => !connection.closed)) {
          socket.onerror?.();
          socket.closed = true;
          socket.onclose?.(new CloseEvent('close', { code: 1006 }));
        }
        await vi.advanceTimersByTimeAsync(2_000);
      });
      if (attempt === 0) expect(hook.result.current.unreadCount).toBe(1);
    }
    expect(TestSocket.connections).toHaveLength(6);
    expect(hook.result.current.authRejected).toBe(false);
    const afterFailures = fetcher.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(TestSocket.connections).toHaveLength(6);
    expect(fetcher).toHaveBeenCalledTimes(afterFailures);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      TestSocket.connections.slice(-2).forEach((socket) => socket.open());
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(TestSocket.connections).toHaveLength(8);
    expect(fetcher).toHaveBeenCalledTimes(afterFailures + 1);

    act(() => TestSocket.connections.slice(-2).forEach((socket) => socket.close()));
    hook.unmount();
    const beforeUnmount = fetcher.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(TestSocket.connections).toHaveLength(8);
    expect(fetcher).toHaveBeenCalledTimes(beforeUnmount);
  });

  it('coalesces paired feed failures, reconnects and tab recovery into one snapshot', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    await mountReadyList();
    const before = fetcher.mock.calls.length;
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await act(async () => {
      for (const socket of TestSocket.connections) {
        socket.onerror?.();
        socket.closed = true;
        socket.onclose?.(new CloseEvent('close', { code: 1006 }));
      }
      await vi.advanceTimersByTimeAsync(500);
      TestSocket.connections.slice(-2).forEach((socket) => socket.open());
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(TestSocket.connections).toHaveLength(4);
    expect(fetcher.mock.calls.slice(before).map(([url]) => url).sort()).toEqual([
      '/api/notifications?page=0', countPath,
    ].sort());
  });

  it('lets a changed advisory satisfy a pending recovery without delaying its read', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = mount();
    await openFeeds();
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(1));
    const before = fetcher.mock.calls.length;
    vi.useFakeTimers();
    await act(() => {
      TestSocket.connections[0].close();
      TestSocket.connections[1].signal();
    });
    expect(fetcher).toHaveBeenCalledTimes(before + 1);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(fetcher).toHaveBeenCalledTimes(before + 1);
  });

});

describe('Notification request failures', () => {
  const failureId = '6f1d0c1e-8d2b-4f3a-9c1e-0a1b2c3d4e5f';

  it('keeps the status and server failure ID of an undecodable error response', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('?page=')
      ? Promise.resolve(new Response('<html>Bad gateway</html>', { status: 502, headers: { 'X-DaoYuan-Failure-Id': failureId } }))
      : Promise.resolve(response(url)))));
    const report = vi.fn(() => 'browser-report-id');
    const hook = mount(true, { report });
    await openFeeds();

    await waitFor(() => expect(hook.result.current.error).toBeInstanceOf(NotificationRequestError));
    expect(hook.result.current.error).toMatchObject({
      operation: 'read_list',
      stage: 'response',
      code: 'UNAVAILABLE',
      status: 502,
      failureId,
      diagnosticId: failureId,
    });
    expect((hook.result.current.error as Error).cause).toBeInstanceOf(SyntaxError);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('treats a vote whose response was lost as unconfirmed and rereads the saved choices', async () => {
    const fetcher = vi.fn((url: string) => (url.endsWith('/vote')
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(response(url))));
    vi.stubGlobal('fetch', fetcher);
    const report = vi.fn(() => 'browser-report-id');
    const hook = await mountReadyList({ report });
    await showDetail(hook);
    const before = detailReads();

    let error: unknown;
    await act(async () => {
      error = await hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 })
        .then(() => undefined, (reason: unknown) => reason);
    });

    expect(error).toMatchObject({ operation: 'vote', stage: 'transport', status: null, diagnosticId: 'browser-report-id' });
    expect((error as NotificationRequestError).writeOutcome).toBe('unconfirmed');
    expect((error as NotificationRequestError).voteRecovery).toBe('reread');
    expect(report).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(detailReads()).toBe(before + 1));
  });

  it('keeps the vote outcome unknown when the recovery read fails too', async () => {
    let offline = false;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (offline && (url.endsWith('/vote') || url === detailPath)) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(response(url));
    }));
    const hook = await mountReadyList({ report: () => null });
    await showDetail(hook);
    offline = true;

    let error: unknown;
    await act(async () => {
      error = await hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 })
        .then(() => undefined, (reason: unknown) => reason);
    });
    expect((error as NotificationRequestError).voteRecovery).toBe('failed');

    offline = false;
    let reread = false;
    await act(async () => { reread = await hook.result.current.rereadDetail(id); });
    expect(reread).toBe(true);
  });

  it('does not report a business rejection or a read made while offline', async () => {
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) return Promise.resolve(json(notificationErrorCodec.encode({ code: 'INVALID_SELECTION' }), 422));
      if (url.includes('?page=1')) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const report = vi.fn(() => 'browser-report-id');
    const hook = await mountReadyList({ report });

    await act(() => hook.result.current.loadMore());
    await waitFor(() => expect(hook.result.current.error).toMatchObject({ operation: 'read_history', stage: 'transport' }));
    await showDetail(hook);
    let error: unknown;
    await act(async () => {
      error = await hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 })
        .then(() => undefined, (reason: unknown) => reason);
    });

    expect(error).toMatchObject({ stage: 'rejected', code: 'INVALID_SELECTION', status: 422, diagnosticId: null });
    expect((error as NotificationRequestError).writeOutcome).toBe('not_applied');
    expect(report).not.toHaveBeenCalled();
  });
});
