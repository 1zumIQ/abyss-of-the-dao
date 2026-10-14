// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';

import {
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  readNotificationCommandCodec,
  voteNotificationCommandCodec,
} from '@daoyuan/notifications/contracts';
import {
  firstNotificationOptionId as optionA,
  jsonResponse as json,
  notificationDetailsFixture as details,
  notificationListFixture as list,
  notificationPollId as pollId,
  secondNotificationOptionId as optionB,
  TestNotificationSocket as TestSocket,
} from '../../testing/fixtures';

import { NotificationBell, NotificationProvider } from './index';

type NotificationAuth = ComponentProps<typeof NotificationProvider>['auth'];

const pollTwo = '55555555-5555-4555-8555-555555555555';

function snapshot(url: string, item = details()) {
  if (url.endsWith('/unread-count')) return notificationUnreadCountCodec.encode({ unreadCount: item.unread ? 1 : 0 });
  return url.includes('?page=') ? notificationListCodec.encode(list(item)) : notificationDetailsCodec.encode(item);
}

const auth: NotificationAuth = { loading: false, scope: 'login-a', onRequireLogin: vi.fn(), onSessionExpired: vi.fn() };

function Center({ identity = auth, double = false }: { identity?: NotificationAuth; double?: boolean }) {
  return (
    <NotificationProvider auth={identity}>
      <NotificationBell />
      {double ? <NotificationBell /> : null}
    </NotificationProvider>
  );
}

async function connectFeeds() {
  await act(() => {
    TestSocket.connections.filter((socket) => !socket.closed && !socket.url.pathname.includes('/detail/')).forEach((socket) => socket.open());
  });
}

async function openDetail() {
  fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Weekly vote/ }));
  await waitFor(() => expect(TestSocket.connections.some((socket) => socket.url.pathname.includes('/detail/'))).toBe(true));
  await act(() => TestSocket.connections.find((socket) => socket.url.pathname.includes('/detail/'))?.open());
  await screen.findByRole('heading', { name: 'Weekly vote' });
}

beforeEach(() => {
  TestSocket.connections = [];
  vi.stubGlobal('WebSocket', TestSocket);
  installSynchronousAnimationFrame();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Notification center', () => {
  it('shares subscriptions across desktop/mobile triggers and reads only a count before opening the list', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(json(snapshot(url))));
    vi.stubGlobal('fetch', fetcher);
    render(<Center double />);
    expect(TestSocket.connections).toHaveLength(2);
    expect(fetcher).not.toHaveBeenCalled();
    await act(() => TestSocket.connections[0].open());
    expect(fetcher).not.toHaveBeenCalled();
    await act(() => TestSocket.connections[1].open());
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Notifications, 1 unread' })).toHaveLength(2));
    expect(fetcher).toHaveBeenCalledWith('/api/notifications/unread-count', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
  });

  it('refreshes advisory signals without marking unseen details read, then acknowledges only the displayed stage', async () => {
    const readStages: number[] = [];
    const item = details();
    const fetcher = vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/read')) {
        const stage = readNotificationCommandCodec.decodeJson(init.body as string).data.stage;
        readStages.push(stage);
        return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, currentStage: 2, unread: stage < 2 })));
      }
      return Promise.resolve(json(snapshot(url, item)));
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    await screen.findByRole('button', { name: /1 unread/ });
    await act(() => TestSocket.connections[0].signal());
    expect(readStages).toEqual([]);
    await openDetail();
    await waitFor(() => expect(readStages[0]).toBe(1));
    // The request that loaded invitation stage 1 cannot jump directly to stage 2.
    expect(readStages[0]).not.toBe(2);
  });

  it('closes account connections and discards late account responses on a login switch', async () => {
    let finishOld: ((response: Response) => void) | undefined;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { finishOld = resolve; }))
      .mockImplementation((url: string) => Promise.resolve(json(snapshot(url, details({ title: 'New account notice' })))));
    vi.stubGlobal('fetch', fetcher);
    const mounted = render(<Center />);
    await connectFeeds();
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    const oldSockets = [...TestSocket.connections];
    mounted.rerender(<Center identity={{ ...auth, scope: 'login-b' }} />);
    expect(oldSockets.every((socket) => socket.closed)).toBe(true);
    await connectFeeds();
    await act(() => finishOld?.(json(notificationUnreadCountCodec.encode({ unreadCount: 99 }))));
    fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /New account notice/ });
    expect(screen.queryByText('Private old account')).toBeNull();
  });

  it('does not lose a changed signal received while the first count snapshot is still in flight', async () => {
    let finishFirst: ((response: Response) => void) | undefined;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { finishFirst = resolve; }))
      .mockImplementation((url: string) => Promise.resolve(json(url.endsWith('/unread-count')
        ? notificationUnreadCountCodec.encode({ unreadCount: 2 }) : snapshot(url))));
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await act(() => TestSocket.connections[0].signal());
    await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await act(() => finishFirst?.(json(notificationUnreadCountCodec.encode({ unreadCount: 1 }))));
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeTruthy();
    expect(fetcher.mock.calls.every(([url]) => url.endsWith('/unread-count'))).toBe(true);
  });

  it('invalidates app authority after socket auth rejection and reconnects after a new login', async () => {
    const expired = vi.fn();
    const fetcher = vi.fn((url: string) => Promise.resolve(json(
      snapshot(url, details({ title: 'Reauthenticated notice' })),
    )));
    vi.stubGlobal('fetch', fetcher);
    function AuthLifecycle() {
      const [identity, setIdentity] = useState({ loading: false, scope: 'login-a' as string | null });
      return <NotificationProvider auth={{
        ...identity,
        onSessionExpired: () => {
          expired();
          setIdentity({ loading: false, scope: null });
        },
        onRequireLogin: () => setIdentity({ loading: false, scope: 'login-restored' }),
      }}><NotificationBell /></NotificationProvider>;
    }
    render(<AuthLifecycle />);
    const initialSockets = [...TestSocket.connections];
    await act(() => initialSockets[0].onclose?.(new CloseEvent('close', { code: 4401 })));
    await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
    expect(initialSockets.every((socket) => socket.closed)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await waitFor(() => expect(TestSocket.connections).toHaveLength(4));
    await connectFeeds();
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    expect(await screen.findByRole('button', { name: /Reauthenticated notice/ })).toBeTruthy();
    expect(fetcher.mock.calls.every(([url]) => !url.endsWith('/read'))).toBe(true);
  });

  it('rereads an opaque failed reconnect, expires app authority, and stops further attempts', async () => {
    let sessionExpired = false;
    const expired = vi.fn();
    const fetcher = vi.fn((url: string) => Promise.resolve(json(sessionExpired
      ? notificationErrorCodec.encode({ code: 'UNAUTHENTICATED' })
      : snapshot(url), sessionExpired ? 401 : 200)));
    vi.stubGlobal('fetch', fetcher);
    function AuthLifecycle() {
      const [identity, setIdentity] = useState({ loading: false, scope: 'login-a' as string | null });
      return <NotificationProvider auth={{
        ...identity,
        onSessionExpired: () => { expired(); setIdentity({ loading: false, scope: null }); },
        onRequireLogin: () => undefined,
      }}><NotificationBell /></NotificationProvider>;
    }
    render(<AuthLifecycle />);
    await connectFeeds();
    await screen.findByRole('button', { name: /1 unread/ });
    fireEvent.click(screen.getByRole('button', { name: /1 unread/ }));
    await screen.findByRole('button', { name: /Weekly vote/ });
    vi.useFakeTimers();
    await act(async () => {
      TestSocket.connections[0].closed = true;
      TestSocket.connections[0].onclose?.(new CloseEvent('close', { code: 1006 }));
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(TestSocket.connections).toHaveLength(3);
    sessionExpired = true;
    await act(async () => {
      TestSocket.connections[2].onerror?.();
      TestSocket.connections[2].closed = true;
      TestSocket.connections[2].onclose?.(new CloseEvent('close', { code: 1006 }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(TestSocket.connections.every((socket) => socket.closed)).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(TestSocket.connections).toHaveLength(3);
  });

  it('keeps page input intact on logout and does not acknowledge hidden details', async () => {
    const readStages: number[] = [];
    const item = details();
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/read')) readStages.push(readNotificationCommandCodec.decodeJson(init.body as string).data.stage);
      return Promise.resolve(json(snapshot(url, { ...item, unread: !url.endsWith('/read') })));
    }));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    function Page({ identity }: { identity: NotificationAuth }) {
      return <NotificationProvider auth={identity}><label>Unsaved text<input defaultValue="" /></label><NotificationBell /></NotificationProvider>;
    }
    const mounted = render(<Page identity={auth} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Unsaved text' }), { target: { value: 'Keep my draft' } });
    await connectFeeds();
    await openDetail();
    expect(readStages).toEqual([]);
    mounted.rerender(<Page identity={{ ...auth, scope: null }} />);
    expect((screen.getByRole('textbox', { name: 'Unsaved text' }) as HTMLInputElement).value).toBe('Keep my draft');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('returns focus to the opened item and then the topbar trigger', async () => {
    const item = details({ unread: false });
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(
      snapshot(url, item),
    ))));
    render(<Center />);
    await connectFeeds();
    await openDetail();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back to notifications' }));
    let restoreListFocus: FrameRequestCallback | undefined;
    vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => {
      restoreListFocus = callback;
      return 1;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to notifications' }));
    await act(() => restoreListFocus?.(0));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Weekly vote/ })));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Notifications' })));
    expect(TestSocket.connections.find((socket) => socket.url.pathname.includes('/detail/'))?.closed).toBe(true);
  });

  it('requires a new user submission after stale content and keeps Markdown scripts inert', async () => {
    let item = details({ body: '[Unsafe](javascript:alert(1))\n\n<script>Hidden script</script>' });
    const votes: number[] = [];
    const fetcher = vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/read')) return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
      if (url.endsWith('/vote')) {
        votes.push(voteNotificationCommandCodec.decodeJson(init.body as string).data.contentRevision);
        if (votes.length === 1) {
          item = { ...item, contentRevision: 2, polls: [{ ...item.polls[0], question: 'Choose the updated theme' }] };
          return Promise.resolve(json(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }), 409));
        }
        return Promise.resolve(json(notificationDetailsCodec.encode(item)));
      }
      return Promise.resolve(json(snapshot(url, item)));
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    await openDetail();
    expect(screen.queryByRole('link', { name: 'Unsafe' })).toBeNull();
    expect(screen.queryByText('Hidden script')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/updated/i);
    expect(votes).toEqual([1]);
    fireEvent.click(screen.getByRole('radio', { name: 'Ocean' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));
    await waitFor(() => expect(votes).toEqual([1, 2]));
  });

  it('submits each independent single/multiple poll separately and retains result ranks', async () => {
    const item = details();
    item.polls.push({ ...item.polls[0], id: pollTwo, question: 'Choose places', type: 'multiple' });
    const ballots: Array<{ pollId: string; selectedOptionIds: string[] }> = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/vote')) ballots.push(voteNotificationCommandCodec.decodeJson(init.body as string).data);
      if (url.includes('?page=') || url.endsWith('/unread-count')) return Promise.resolve(json(snapshot(url, item)));
      return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
    }));
    render(<Center />);
    await connectFeeds();
    await openDetail();
    const single = within(screen.getByRole('region', { name: 'Choose a theme' }));
    const multiple = within(screen.getByRole('region', { name: 'Choose places' }));
    fireEvent.click(single.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(single.getByRole('radio', { name: 'Ocean' }));
    fireEvent.click(single.getByRole('button', { name: 'Submit vote' }));
    await waitFor(() => expect(ballots).toHaveLength(1));
    expect(ballots[0]).toMatchObject({ pollId, selectedOptionIds: [optionB] });
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Forest' }));
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Ocean' }));
    fireEvent.click(multiple.getByRole('button', { name: 'Submit vote' }));
    await waitFor(() => expect(ballots).toHaveLength(2));
    expect(ballots[1]).toMatchObject({ pollId: pollTwo, selectedOptionIds: [optionA, optionB] });
    expect(single.getAllByText('Rank 1')).toHaveLength(2);
  });
});
