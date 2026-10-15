// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';

import {
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  type NotificationList,
} from '@daoyuan/notifications/contracts';
import {
  firstNotificationOptionId as optionId,
  jsonResponse as json,
  notificationDetailsFixture as details,
  notificationId as id,
  notificationListFixture,
  notificationPollId as pollId,
  TestNotificationSocket as TestSocket,
} from '../../testing/fixtures';

import { NotificationRequestError, useNotifications } from './use-notifications';

const detailPath = `/api/notifications/${id}`;
const countPath = '/api/notifications/unread-count';

function page(pageNumber: number, title = `Page ${pageNumber}`): NotificationList {
  const item = details({
    id: pageNumber === 0 ? id : `${pageNumber + 4}1111111-1111-4111-8111-111111111111`,
    title,
    unread: false,
  });
  return notificationListFixture(item, pageNumber, pageNumber < 3);
}

function response(url: string) {
  if (url === countPath) return json(notificationUnreadCountCodec.encode({ unreadCount: 1 }));
  if (url.includes('?page=')) return json(notificationListCodec.encode(page(Number(new URL(url, 'https://test.invalid').searchParams.get('page')))));
  return json(notificationDetailsCodec.encode(details()));
}

function mount(visible = false) {
  const cache = new Map();
  const initialProps: { listVisible: boolean; detailId: string | null } = { listVisible: visible, detailId: null };
  return renderHook(({ listVisible, detailId }: { listVisible: boolean; detailId: string | null }) => (
    useNotifications(detailId, listVisible)
  ), {
    initialProps,
    wrapper: ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => cache }}>{children}</SWRConfig>,
  });
}

async function openFeeds() {
  await act(() => TestSocket.connections.filter((socket) => !socket.url.pathname.includes('/detail/')).forEach((socket) => socket.open()));
}

async function mountReadyList() {
  const hook = mount(true);
  await openFeeds();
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
  it('loads only a count while the list is closed and reads page 0 when it opens', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = mount();
    await openFeeds();
    await waitFor(() => expect(hook.result.current.unreadCount).toBe(1));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([countPath]);
    await act(() => TestSocket.connections[0].signal());
    await waitFor(() => expect(fetcher.mock.calls).toHaveLength(2));
    expect(fetcher.mock.calls.every(([url]) => url === countPath)).toBe(true);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([countPath, countPath, '/api/notifications?page=0']);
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
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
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

  it('uses a committed vote response directly and keeps success when a followup count fails', async () => {
    const saved = details({ participatedPolls: 1, polls: [{ ...details().polls[0], selectedOptionIds: [optionId], voterCount: 1 }] });
    let voted = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) { voted = true; return Promise.resolve(json(notificationDetailsCodec.encode(saved))); }
      if (voted && url === countPath) return Promise.resolve(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
      if (voted && url.endsWith('?page=0')) return Promise.resolve(json(notificationListCodec.encode({ ...page(0), items: page(0).items.map((item) => ({ ...item, participatedPolls: 1 })) })));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    const before = fetcher.mock.calls.length;
    await act(async () => {
      await hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 });
    });
    expect(hook.result.current.detail?.polls[0].selectedOptionIds).toEqual([optionId]);
    expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([`${detailPath}/vote`, countPath]);
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items[0].participatedPolls).toBe(1));
  });

  it('keeps a newer homepage and another detail intact when an earlier vote response arrives late', async () => {
    const nextId = '66666666-6666-4666-8666-666666666666';
    let finishVote: ((value: Response) => void) | undefined;
    let newerHomepage = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) return new Promise<Response>((resolve) => { finishVote = resolve; });
      if (url.endsWith(`/${nextId}`)) return Promise.resolve(json(notificationDetailsCodec.encode(details({ id: nextId, title: 'Another vote' }))));
      if (newerHomepage && url.endsWith('?page=0')) {
        return Promise.resolve(json(notificationListCodec.encode({ ...page(0), items: [...page(0).items, ...page(1, 'Newly published').items] })));
      }
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    let vote: Promise<void> | undefined;
    act(() => { vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 }); });
    await waitFor(() => expect(finishVote).toBeDefined());
    newerHomepage = true;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(2));
    hook.rerender({ listVisible: false, detailId: nextId });
    await act(() => TestSocket.connections.at(-1)?.open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(nextId));
    await act(async () => { finishVote?.(json(notificationDetailsCodec.encode(details({ participatedPolls: 1 })))); await vote; });
    expect(hook.result.current.detail?.id).toBe(nextId);
    expect(hook.result.current.detail?.title).toBe('Another vote');
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(hook.result.current.items).toHaveLength(2));
    expect(hook.result.current.items.map((item) => item.title)).toEqual(['Page 0', 'Newly published']);
    expect(hook.result.current.items[0].participatedPolls).toBe(0);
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
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    let vote: Promise<void> | undefined;
    act(() => { vote = hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 }); });
    await waitFor(() => expect(finishVote).toBeDefined());
    homepagePending = true;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(finishHomepages).toHaveLength(1));
    const beforePost = fetcher.mock.calls.length;
    await act(async () => {
      finishVote?.(json(notificationDetailsCodec.encode(details({ participatedPolls: 1 }))));
      await vote;
    });
    expect(fetcher.mock.calls.slice(beforePost).map(([url]) => url).sort()).toEqual(
      ['/api/notifications?page=0', countPath].sort(),
    );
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
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    const beforeBack = fetcher.mock.calls.length;
    hook.rerender({ listVisible: true, detailId: null });
    await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(beforeBack));
    expect(hook.result.current.items).toHaveLength(3);
    expect(fetcher.mock.calls.slice(beforeBack).map(([url]) => url)).toEqual(['/api/notifications?page=0']);
    await act(() => hook.result.current.loadMore());
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/notifications?page=1');
    expect(hook.result.current.items).toHaveLength(2);
  });

  it('refreshes only the affected detail after a vote conflict and preserves the original error', async () => {
    let conflict = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/vote')) { conflict = true; return Promise.resolve(json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), 409)); }
      if (conflict && url === detailPath) return Promise.resolve(json(notificationDetailsCodec.encode(details({ contentRevision: 2 }))));
      return Promise.resolve(response(url));
    });
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
    const before = fetcher.mock.calls.length;
    await act(async () => {
      await expect(hook.result.current.vote(id, { pollId, selectedOptionIds: [optionId], contentRevision: 1 })).rejects.toBeInstanceOf(NotificationRequestError);
    });
    expect(hook.result.current.detail?.contentRevision).toBe(2);
    expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([`${detailPath}/vote`, detailPath]);
  });

  it('reads only the reconnected channel snapshot and has no periodic reads', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(response(url)));
    vi.stubGlobal('fetch', fetcher);
    const hook = await mountReadyList();
    hook.rerender({ listVisible: false, detailId: id });
    await act(() => TestSocket.connections[2].open());
    await waitFor(() => expect(hook.result.current.detail?.id).toBe(id));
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

});
