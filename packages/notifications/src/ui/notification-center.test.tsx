// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { Bell } from 'lucide-react';

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';

import {
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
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
  themeVoteImageCounts,
  themeVoteNotificationFixture as themeVote,
} from '../../testing/fixtures';

import { NotificationBell, NotificationProvider, useNotificationMenuItem } from './index';

type NotificationAuth = ComponentProps<typeof NotificationProvider>['auth'];

const pollTwo = '55555555-5555-4555-8555-555555555555';

function snapshot(url: string, item = details()) {
  if (url.endsWith('/unread-count')) return notificationUnreadCountCodec.encode({ unreadCount: item.unread ? 1 : 0 });
  return url.includes('?page=') ? notificationListCodec.encode(list(item)) : notificationDetailsCodec.encode(item);
}

const auth: NotificationAuth = { loading: false, scope: 'login-a', onRequireLogin: vi.fn(), onSessionExpired: vi.fn() };

function Center({ identity = auth, double = false }: { identity?: NotificationAuth; double?: boolean }) {
  return (
    <ToastProvider>
      <NotificationProvider auth={identity}>
        <NotificationBell />
        {double ? <NotificationBell /> : null}
      </NotificationProvider>
    </ToastProvider>
  );
}

function MobileLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function MobileEntry() {
  const notificationMenuItem = useNotificationMenuItem();
  return (
    <MobileShell
      tabs={[{ key: 'home', label: 'Home', icon: Bell, href: '/' }]}
      title="Test"
      menuFooterItems={[notificationMenuItem]}
      linkComponent={MobileLink}
    />
  );
}

function MobileCenter({ identity }: { identity: NotificationAuth }) {
  return (
    <ToastProvider>
      <NotificationProvider auth={identity}>
        <MobileEntry />
      </NotificationProvider>
    </ToastProvider>
  );
}

function openMobileMenu() {
  const trigger = screen.getByRole('button', { name: 'Open filters and settings' });
  fireEvent.pointerDown(trigger);
  fireEvent.click(trigger);
}

function selectMobileMenuItem(name: string) {
  const item = screen.getByRole('menuitem', { name });
  fireEvent.pointerDown(item);
  fireEvent.pointerUp(item);
  fireEvent.click(item);
  return item;
}

async function connectFeeds() {
  await act(() => {
    TestSocket.connections.filter((socket) => !socket.closed && !socket.url.pathname.includes('/detail/')).forEach((socket) => socket.open());
  });
}

async function openDetail(name: RegExp = /Weekly vote/) {
  fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name.source}`, name.flags) }));
  await waitFor(() => expect(TestSocket.connections.some((socket) => socket.url.pathname.includes('/detail/'))).toBe(true));
  await act(() => TestSocket.connections.find((socket) => socket.url.pathname.includes('/detail/'))?.open());
  await screen.findByRole('heading', { name });
}

beforeEach(() => {
  TestSocket.connections = [];
  vi.stubGlobal('WebSocket', TestSocket);
  // Base UI completes mount/exit transitions synchronously without real CSS animations.
  (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED = true;
  installSynchronousAnimationFrame();
});

afterEach(() => {
  cleanup();
  setClientLocale('en');
  delete (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Notification center', () => {
  it('dismisses an unread row immediately, moves focus to its neighbor and restores it as read with Undo', async () => {
    const target = details({ title: 'Dismissible notice', polls: [], closesAt: null });
    const neighbor = details({ id: '88888888-8888-4888-8888-888888888888', title: 'Neighbor notice', polls: [], closesAt: null, unread: false });
    let hidden = false;
    let unread = true;
    let finishRestore: () => void = () => { throw new Error('Restore has not started'); };
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/dismiss')) {
        const { dismissed } = dismissNotificationCommandCodec.decodeJson(init.body as string).data;
        hidden = dismissed;
        unread = false;
        if (!dismissed) return new Promise<Response>((resolve) => {
          finishRestore = () => resolve(json(dismissNotificationResultCodec.encode({ id: target.id, dismissed })));
        });
        return Promise.resolve(json(dismissNotificationResultCodec.encode({ id: target.id, dismissed })));
      }
      if (url.endsWith('/unread-count')) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: Number(unread) })));
      return Promise.resolve(json(notificationListCodec.encode({
        page: 0, hasMore: false, dismissedIds: hidden ? [target.id] : [],
        items: [...(hidden ? [] : list({ ...target, unread }).items), ...list(neighbor).items],
      })));
    }));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    const dismissButton = await screen.findByRole('button', { name: 'Dismiss notification: Dismissible notice' });
    dismissButton.focus();
    fireEvent.click(dismissButton);
    expect(screen.queryByRole('button', { name: /^Dismissible notice/ })).toBeNull();
    await screen.findByRole('button', { name: 'Notifications' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Neighbor notice/ }));
    expect(screen.queryByRole('button', { name: 'Back to notifications' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Restoring notification…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await waitFor(() => expect(hidden).toBe(false));
    await act(async () => { finishRestore(); });
    expect(await screen.findByText('Notification restored.')).toBeTruthy();
    expect(screen.queryByText('Notification dismissed.')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications' }).getAttribute('aria-expanded')).toBe('false'));
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const restored = await screen.findByRole('button', { name: /^Dismissible notice/ });
    expect(within(restored).getByText('Read')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  });

  it('does not recreate a closed pending Undo toast when restoration fails', async () => {
    const item = details({ title: 'Restorable notice', polls: [], closesAt: null });
    let hidden = false;
    let failRestore: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/dismiss')) {
        const { dismissed } = dismissNotificationCommandCodec.decodeJson(init.body as string).data;
        if (!dismissed) return new Promise<Response>((resolve) => {
          failRestore = () => resolve(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503));
        });
        hidden = true;
        return Promise.resolve(json(dismissNotificationResultCodec.encode({ id: item.id, dismissed })));
      }
      if (url.endsWith('/unread-count')) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: hidden ? 0 : 1 })));
      return Promise.resolve(json(notificationListCodec.encode({ ...list(item), dismissedIds: hidden ? [item.id] : [], items: hidden ? [] : list(item).items })));
    }));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification: Restorable notice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(failRestore).toBeDefined());
    expect(screen.getByText('Restoring notification…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => { failRestore!(); });
    expect(screen.queryByText('Restoring notification…')).toBeNull();
    expect(screen.queryByText('Notification restored.')).toBeNull();
    expect(screen.queryByText('Could not restore this notification.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it.each([false, true])('localizes an active dismissal and a pending Undo result (failed: %s)', async (failed) => {
    const item = details({ title: 'Authored notification', polls: [], closesAt: null });
    let hidden = false;
    let finishRestore: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/dismiss')) {
        const { dismissed } = dismissNotificationCommandCodec.decodeJson(init.body as string).data;
        if (!dismissed) return new Promise<Response>((resolve) => {
          finishRestore = () => resolve(failed
            ? json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503)
            : json(dismissNotificationResultCodec.encode({ id: item.id, dismissed })));
        });
        hidden = true;
        return Promise.resolve(json(dismissNotificationResultCodec.encode({ id: item.id, dismissed })));
      }
      if (url.endsWith('/unread-count')) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: hidden ? 0 : 1 })));
      return Promise.resolve(json(notificationListCodec.encode({ ...list(item), dismissedIds: hidden ? [item.id] : [], items: hidden ? [] : list(item).items })));
    }));
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectFeeds();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification: Authored notification' }));
    await screen.findByText('Notification dismissed.');
    await act(() => setClientLocale('zh'));
    expect(screen.getByText('已隐藏通知。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => expect(finishRestore).toBeDefined());
    expect(screen.getByText('正在恢复通知…')).toBeTruthy();
    await act(() => setClientLocale('en'));
    expect(screen.getByText('Restoring notification…')).toBeTruthy();
    await act(async () => { finishRestore!(); });
    // A 503 does not prove the Undo was not saved; the refreshed list decides.
    expect(await screen.findByText(failed ? 'Restoring this notification could not be confirmed. The list now shows whether it was restored.' : 'Notification restored.')).toBeTruthy();
    await act(() => setClientLocale('zh'));
    expect(screen.getByText(failed ? '未能确认是否已恢复此通知。列表现在显示其实际状态。' : '已恢复通知。')).toBeTruthy();
    expect(screen.queryByText('Restoring notification…')).toBeNull();
  });

  it('keeps open voting notifications visible until their deadline permits dismissing them', async () => {
    const item = details({ closesAt: Date.now() + 60_000 });
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    // Load the lazy surface on real timers; only the deadline runs on fake time.
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /^Dismiss notification:/ });
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const dismiss = screen.getByRole('button', { name: /^Dismiss notification:/ });
    expect(dismiss).toHaveProperty('disabled', true);
    fireEvent.click(dismiss);
    expect(screen.getByRole('button', { name: /^Weekly vote/ })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(dismiss).toHaveProperty('disabled', false);
  });

  it('restores a failed dismissal and reports its error without announcing a new arrival', async () => {
    const item = details({ title: 'Rollback notice', polls: [], closesAt: null });
    let finishDismiss: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/dismiss')) return new Promise<Response>((resolve) => { finishDismiss = () => resolve(json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), 503)); });
      return Promise.resolve(json(snapshot(url, item)));
    }));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification: Rollback notice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    await waitFor(() => expect(finishDismiss).toBeDefined());
    await act(() => finishDismiss?.());
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect((await screen.findAllByText(/Hiding this notification could not be confirmed/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'View' })).toBeNull();
    expect(screen.queryByText(item.title)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    expect(await screen.findByRole('button', { name: /^Rollback notice/ })).toBeTruthy();
  });

  it('disables the mobile menu entry while the session resolves, then opens the drawer on first selection', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url)))));
    const pending: NotificationAuth = { loading: true, scope: null, onRequireLogin: vi.fn(), onSessionExpired: vi.fn() };
    const mounted = render(<MobileCenter identity={pending} />);
    openMobileMenu();
    const pendingItem = await screen.findByRole('menuitem', { name: 'Notifications' });
    expect(pendingItem.getAttribute('aria-disabled')).toBe('true');
    // A tap during session resolution must not be swallowed by the login gate.
    selectMobileMenuItem('Notifications');
    expect(pending.onRequireLogin).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    mounted.rerender(<MobileCenter identity={auth} />);
    selectMobileMenuItem('Notifications');
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('button', { name: 'Refresh' })).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('shares subscriptions across desktop/mobile triggers and reads only a count before opening the list', async () => {
    const fetcher = vi.fn((url: string) => Promise.resolve(json(snapshot(url))));
    vi.stubGlobal('fetch', fetcher);
    render(<Center double />);
    expect(TestSocket.connections).toHaveLength(2);
    // The count is read while both subscriptions are still pending.
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Notifications, 1 unread' })).toHaveLength(2));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/api/notifications/unread-count', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
    await act(() => TestSocket.connections[0].open());
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(() => TestSocket.connections[1].open());
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(fetcher.mock.calls.every(([url]) => url === '/api/notifications/unread-count')).toBe(true);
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
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    await act(() => finishOld?.(json(notificationUnreadCountCodec.encode({ unreadCount: 99 }))));
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /^New account notice/ });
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
    await act(() => {
      initialSockets[0].closed = true;
      initialSockets[0].onclose?.(new CloseEvent('close', { code: 4401 }));
    });
    await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
    expect(initialSockets.every((socket) => socket.closed)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await waitFor(() => expect(TestSocket.connections).toHaveLength(4));
    await connectFeeds();
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    expect(await screen.findByRole('button', { name: /^Reauthenticated notice/ })).toBeTruthy();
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
    await screen.findByRole('button', { name: /^Weekly vote/ });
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
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Weekly vote/ })).toBeNull();
    expect(TestSocket.connections.every((socket) => socket.closed)).toBe(true);
    const afterExpiry = TestSocket.connections.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(TestSocket.connections).toHaveLength(afterExpiry);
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

  it('retains a read item displaced from the homepage and returns focus to it, then the topbar trigger', async () => {
    const item = details({ title: 'Older unread notice', polls: [], closesAt: null });
    const summary = list(item).items[0];
    const notices = Array.from({ length: 21 }, (_, index) => ({
      ...summary,
      id: index === 19 ? item.id : `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      title: index === 19 ? item.title : index === 20 ? 'Already read notice' : `Unread notice ${index + 1}`,
      publishedAt: index === 19 ? 100 : index === 20 ? 500 : 1_000 - index,
      unread: index < 20,
    }));
    let acknowledged = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/read')) {
        acknowledged = true;
        return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
      }
      if (url.includes('?page=')) {
        const page = url.endsWith('?page=1') ? 1 : 0;
        const timeline = acknowledged
          ? [...notices.slice(0, 19), { ...notices[20], title: 'Refreshed read notice' }, { ...notices[19], unread: false }]
          : notices;
        return Promise.resolve(json(notificationListCodec.encode({ page, hasMore: page === 0, items: timeline.slice(page * 20, (page + 1) * 20) })));
      }
      return Promise.resolve(json(snapshot(url, acknowledged ? { ...item, unread: false } : item)));
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const entry = await screen.findByRole('button', { name: /^Older unread notice/ });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('button', { name: /^Already read notice/ });
    fireEvent.click(entry);
    await waitFor(() => expect(TestSocket.connections.some((socket) => socket.url.pathname.includes('/detail/'))).toBe(true));
    await act(() => TestSocket.connections.find((socket) => socket.url.pathname.includes('/detail/'))?.open());
    await screen.findByRole('heading', { name: item.title });
    await within(screen.getByRole('dialog')).findByText('Read');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back to notifications' }));
    const pendingFrames: FrameRequestCallback[] = [];
    vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => {
      pendingFrames.push(callback);
      return pendingFrames.length;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to notifications' }));
    await screen.findByRole('button', { name: /^Refreshed read notice/ });
    await act(() => pendingFrames.splice(0).forEach((frame) => frame(0)));
    expect(screen.getAllByRole('listitem')).toHaveLength(21);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Older unread notice/ })));
    expect(fetcher.mock.calls.filter(([url]) => url.includes('?page=')).map(([url]) => url))
      .toEqual(['/api/notifications?page=0', '/api/notifications?page=1', '/api/notifications?page=0']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Notifications/ })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(TestSocket.connections.find((socket) => socket.url.pathname.includes('/detail/'))?.closed).toBe(true);
  });

  it('localizes a new arrival without changing its authored title and opens its detail from the toast action', async () => {
    const fresh = details({ id: '66666666-6666-4666-8666-666666666666', title: 'Fresh announcement' });
    let unread = 1;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/unread-count')) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: unread })));
      if (url.includes('?page=')) {
        return Promise.resolve(json(notificationListCodec.encode({
          page: 0,
          hasMore: false,
          items: [...list(fresh).items, ...list().items],
        })));
      }
      return Promise.resolve(json(notificationDetailsCodec.encode(url.includes(fresh.id) ? fresh : details())));
    }));
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectFeeds();
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    // The baseline count resolves silently: pre-existing unread items are not arrivals.
    expect(screen.queryByText('Fresh announcement')).toBeNull();
    unread = 2;
    await act(() => TestSocket.connections[0].signal());
    await screen.findByText('Fresh announcement');
    expect(screen.getByText('Site-wide · Voting open')).toBeTruthy();
    await act(() => setClientLocale('zh'));
    expect(screen.getByText('Fresh announcement')).toBeTruthy();
    expect(screen.getByText('全站 · 投票进行中')).toBeTruthy();
    expect(screen.getByRole('button', { name: '查看' })).toBeTruthy();
    await act(() => setClientLocale('en'));
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() => expect(TestSocket.connections.some((socket) => socket.url.pathname.endsWith(`/detail/${fresh.id}`))).toBe(true));
    await act(() => TestSocket.connections.find((socket) => socket.url.pathname.endsWith(`/detail/${fresh.id}`))?.open());
    // The center opened directly on the arrival's detail view.
    await screen.findByRole('radio', { name: 'Forest' });
    expect(screen.getByRole('button', { name: 'Back to notifications' })).toBeTruthy();
  });

  it('keeps excess arrivals in one summary toast', async () => {
    const arrivals = [1, 2, 3].map((n) => details({ id: `7777777${n}-7777-4777-8777-77777777777${n}`, title: `Arrival ${n}` }));
    let unread = 1;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/unread-count')) return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: unread })));
      if (url.includes('?page=')) {
        return Promise.resolve(json(notificationListCodec.encode({
          page: 0,
          hasMore: false,
          items: [...arrivals.flatMap((item) => list(item).items), ...list().items],
        })));
      }
      return Promise.resolve(json(notificationDetailsCodec.encode(details())));
    }));
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectFeeds();
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    unread = 4;
    await act(() => TestSocket.connections[0].signal());
    await screen.findByText('Arrival 2');
    expect(screen.getAllByRole('dialog')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'View' })).toHaveLength(2);
    expect(screen.getByText('Arrival 1')).toBeTruthy();
    expect(screen.queryByText('Arrival 3')).toBeNull();
    await act(() => setClientLocale('zh'));
    expect(screen.getByText('还有更多新通知')).toBeTruthy();
    expect(screen.getAllByRole('dialog')).toHaveLength(3);
  });

  it('toasts each reminder stage once after an earlier stage has been read', async () => {
    let item = details({ unread: false });
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    await screen.findByRole('button', { name: 'Notifications' });

    item = { ...item, unread: true };
    await act(() => TestSocket.connections[0].signal());
    await screen.findByText(item.title);

    // Reading the invitation on another client lowers this client's count.
    item = { ...item, unread: false };
    await act(() => TestSocket.connections[0].signal());
    await screen.findByRole('button', { name: 'Notifications' });
    item = { ...item, currentStage: 2, unread: true };
    await act(() => TestSocket.connections[0].signal());
    await waitFor(() => expect(screen.getAllByText(item.title)).toHaveLength(2));

    // A count that falls and recovers must not repeat the same stage's toast.
    item = { ...item, unread: false };
    await act(() => TestSocket.connections[0].signal());
    await screen.findByRole('button', { name: 'Notifications' });
    item = { ...item, unread: true };
    await act(() => TestSocket.connections[0].signal());
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(screen.getAllByText(item.title)).toHaveLength(2);
  });

  it('shows the saved choices, not the draft, after a vote whose response was lost', async () => {
    const item = details();
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/read')) return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
      if (url.endsWith('/vote')) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(json(snapshot(url, item)));
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    await openDetail();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', true);

    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));

    expect(await screen.findByText(/Your vote could not be confirmed/u)).toBeTruthy();
    // The reread returned the same saved choices (none); the unsaved draft is gone.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', false));
  });

  it('does not claim saved choices when the poll cannot be reread after a lost vote', async () => {
    const item = details();
    let offline = false;
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('/read')) return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
      if (url.endsWith('/vote')) return Promise.reject(new TypeError('Failed to fetch'));
      if (offline && url === `/api/notifications/${item.id}`) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(json(snapshot(url, item)));
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Center />);
    await connectFeeds();
    await openDetail();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    offline = true;

    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));

    expect(await screen.findByText(/could not be reloaded to check it/u)).toBeTruthy();
    expect(screen.queryByText(/now shows your saved choices/u)).toBeNull();
    offline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reload poll' }));

    expect(await screen.findByText(/now shows your saved choices/u)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', false));
  });

  it('requires a new user submission after stale content and keeps Markdown scripts inert', async () => {
    let item = details({ body: 'Notification body stays visible\n\n[Unsafe](javascript:alert(1))\n\n<script>Hidden script</script>' });
    const votes: number[] = [];
    const fetcher = vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith('/read')) return Promise.resolve(json(notificationDetailsCodec.encode({ ...item, unread: false })));
      if (url.endsWith('/vote')) {
        votes.push(voteNotificationCommandCodec.decodeJson(init.body as string).data.contentRevision);
        if (votes.length === 1) {
          item = { ...item, body: `${item.body}\n\nUpdated notification body`, contentRevision: 2, polls: [{ ...item.polls[0], question: 'Choose the updated theme' }] };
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
    expect(screen.getByText('Notification body stays visible')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Unsafe' })).toBeNull();
    expect(screen.queryByText('Hidden script', { ignore: false })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/u);
    expect(screen.getByRole('region', { name: 'Choose the updated theme' })).toBeTruthy();
    expect(screen.getByText('Updated notification body')).toBeTruthy();
    expect(votes).toEqual([1]);
    fireEvent.click(screen.getByRole('radio', { name: 'Ocean' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit vote' }));
    await waitFor(() => expect(votes).toEqual([1, 2]));
  });

  it.each(['read', 'vote'] as const)('saves independent single/multiple votes before a delayed %s response resolves', async (firstOperation) => {
    let item = details();
    item.polls.push({ ...item.polls[0], id: pollTwo, question: 'Choose places', type: 'multiple' });
    const ballots: Array<{ pollId: string; selectedOptionIds: string[] }> = [];
    let finishFirst: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      const operation = url.endsWith('/read') ? 'read' : url.endsWith('/vote') ? 'vote' : null;
      if (operation === 'read') item = { ...item, unread: false };
      if (operation === 'vote') {
        const ballot = voteNotificationCommandCodec.decodeJson(init.body as string).data;
        ballots.push(ballot);
        const polls = item.polls.map((poll) => poll.id === ballot.pollId
          ? { ...poll, selectedOptionIds: ballot.selectedOptionIds } : poll);
        item = { ...item, polls, participatedPolls: polls.filter((poll) => poll.selectedOptionIds.length > 0).length };
      }
      const response = json(snapshot(url, item));
      if (operation === firstOperation && !finishFirst) {
        return new Promise<Response>((resolve) => { finishFirst = () => resolve(response); });
      }
      return Promise.resolve(response);
    }));
    render(<Center />);
    await connectFeeds();
    await openDetail();
    if (firstOperation === 'read') await waitFor(() => expect(finishFirst).toBeTypeOf('function'));
    const single = within(screen.getByRole('region', { name: 'Choose a theme' }));
    const multiple = within(screen.getByRole('region', { name: 'Choose places' }));
    fireEvent.click(single.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(single.getByRole('radio', { name: 'Ocean' }));
    await act(async () => { fireEvent.click(single.getByRole('button', { name: 'Submit vote' })); });
    if (firstOperation === 'vote') {
      await waitFor(() => expect(finishFirst).toBeTypeOf('function'));
      expect(single.getByRole('button', { name: 'Submitting vote' })).toHaveProperty('disabled', true);
    }
    expect(multiple.getByRole('checkbox', { name: 'Forest' })).toHaveProperty('disabled', false);
    expect(multiple.getByRole('checkbox', { name: 'Ocean' })).toHaveProperty('disabled', false);
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Forest' }));
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Ocean' }));
    expect(multiple.getByRole('button', { name: 'Submit vote' })).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(multiple.getByRole('button', { name: 'Submit vote' })); });
    await waitFor(() => expect(ballots).toHaveLength(2));
    expect(ballots[0]).toMatchObject({ pollId, selectedOptionIds: [optionB] });
    expect(ballots[1]).toMatchObject({ pollId: pollTwo, selectedOptionIds: [optionA, optionB] });
    for (const question of firstOperation === 'read' ? ['Choose a theme', 'Choose places'] : ['Choose places']) {
      const poll = within(screen.getByRole('region', { name: question }));
      await poll.findByRole('button', { name: 'Update vote' });
      expect(poll.getByText(/Vote submitted/)).toBeTruthy();
    }
    if (firstOperation === 'vote') {
      expect(within(screen.getByRole('region', { name: 'Choose a theme' }))
        .getByRole('button', { name: 'Submitting vote' })).toHaveProperty('disabled', true);
    }
    await act(() => finishFirst?.());
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Update vote' })).toHaveLength(2));
    for (const question of ['Choose a theme', 'Choose places']) {
      const poll = within(screen.getByRole('region', { name: question }));
      expect(poll.getByRole('button', { name: 'Update vote' })).toBeTruthy();
      expect(poll.getByText(/Vote submitted/)).toBeTruthy();
      expect(poll.getAllByText('Rank 1')).toHaveLength(2);
    }
    expect(screen.getByRole('radio', { name: 'Ocean' })).toHaveProperty('checked', true);
    expect(screen.getByRole('checkbox', { name: 'Forest' })).toHaveProperty('checked', true);
    expect(screen.getByRole('checkbox', { name: 'Ocean' })).toHaveProperty('checked', true);
    expect(screen.getByText(/Participated in 2\/2 polls/)).toBeTruthy();
  });

  it('shows each option’s example images with its choice, without changing the choice name', async () => {
    const item = themeVote();
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    expect(within(poll).getAllByRole('img')).toHaveLength(themeVoteImageCounts.reduce((total, count) => total + count, 0));
    for (const [index, count] of themeVoteImageCounts.entries()) {
      const theme = index + 1;
      // The radio name stays the plain option label even though images join the label.
      expect(within(poll).getByRole('radio', { name: `Theme ${theme}` })).toBeTruthy();
      expect(within(poll).getAllByRole('img', { name: new RegExp(`^Theme ${theme}, image `) })).toHaveLength(count);
    }
    expect(within(poll).getByRole('img', { name: 'Theme 1, image 1' }).getAttribute('src'))
      .toBe('https://media.example.com/notifications/theme-1/schematic-1.png');
  });

  it('opens a full-size preview from an option image without casting a vote', async () => {
    const item = themeVote();
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    const trigger = within(poll).getByRole('button', { name: 'Theme 1, image 2' });
    fireEvent.click(trigger);
    const preview = await screen.findByRole('dialog', { name: 'Theme 1, image 2' });
    expect(within(preview).getByRole('img', { name: 'Theme 1, image 2' }).getAttribute('src'))
      .toBe('https://media.example.com/notifications/theme-1/schematic-2.png');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Theme 1, image 2' })).toBeNull());
    // The preview click never casts a vote.
    expect(within(poll).getByRole('radio', { name: 'Theme 1' })).toHaveProperty('checked', false);
  });

  it('navigates the preview gallery with buttons, arrow keys, and horizontal swipes', async () => {
    const item = themeVote();
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    fireEvent.click(within(poll).getByRole('button', { name: 'Theme 1, image 1' }));

    const preview = await screen.findByRole('dialog', { name: 'Theme 1, image 1' });
    expect(within(preview).getByText('1 / 14')).toBeTruthy();
    expect(within(preview).getByRole('button', { name: 'Previous image' })).toHaveProperty('disabled', true);

    fireEvent.keyDown(preview, { key: 'ArrowRight' });
    expect(await screen.findByRole('dialog', { name: 'Theme 1, image 2' })).toBeTruthy();

    // Button navigation crosses option boundaries within the flattened gallery
    // (options are listed in ranked order: Theme 1, 3, 4, 2).
    fireEvent.click(within(preview).getByRole('button', { name: 'Next image' }));
    fireEvent.click(within(preview).getByRole('button', { name: 'Next image' }));
    expect(await screen.findByRole('dialog', { name: 'Theme 3, image 1' })).toBeTruthy();
    expect(within(preview).getByText('4 / 14')).toBeTruthy();

    // Only clear horizontal swipes switch images. Fire complete touch lists because
    // the dialog scroll-lock listener also observes document-level touch events.
    const image = within(preview).getByRole('img', { name: 'Theme 3, image 1' });
    const swipeStart = { clientX: 200, clientY: 300 };
    fireEvent.touchStart(image, { touches: [swipeStart], targetTouches: [swipeStart], changedTouches: [swipeStart] });
    fireEvent.touchEnd(image, { touches: [], targetTouches: [], changedTouches: [{ clientX: 170, clientY: 305 }] });
    expect(screen.getByRole('dialog', { name: 'Theme 3, image 1' })).toBeTruthy();
    fireEvent.touchStart(image, { touches: [swipeStart], targetTouches: [swipeStart], changedTouches: [swipeStart] });
    fireEvent.touchEnd(image, { touches: [], targetTouches: [], changedTouches: [{ clientX: 80, clientY: 300 }] });
    expect(await screen.findByRole('dialog', { name: 'Theme 3, image 2' })).toBeTruthy();
    fireEvent.keyDown(preview, { key: 'ArrowLeft' });
    expect(await screen.findByRole('dialog', { name: 'Theme 3, image 1' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Theme 3, image 1' })).toBeNull());

    // The last image disables forward navigation.
    fireEvent.click(within(poll).getByRole('button', { name: 'Theme 2, image 2' }));
    const last = await screen.findByRole('dialog', { name: 'Theme 2, image 2' });
    expect(within(last).getByText('14 / 14')).toBeTruthy();
    expect(within(last).getByRole('button', { name: 'Next image' })).toHaveProperty('disabled', true);
    fireEvent.click(within(last).getByRole('button', { name: 'Previous image' }));
    expect(await screen.findByRole('dialog', { name: 'Theme 2, image 1' })).toBeTruthy();
  });

  it('keeps option images visible and enlargeable when voting has ended', async () => {
    const item = themeVote({ currentStage: 2, closesAt: Date.now() - 60_000 });
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(snapshot(url, item)))));
    render(<Center />);
    await connectFeeds();
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    expect(within(poll).getByRole('radio', { name: 'Theme 4' })).toHaveProperty('disabled', true);
    expect(within(poll).getAllByRole('img', { name: /^Theme 4, image / })).toHaveLength(5);
    expect(within(poll).queryByRole('button', { name: 'Submit vote' })).toBeNull();
    fireEvent.click(within(poll).getByRole('button', { name: 'Theme 4, image 5' }));
    expect(await screen.findByRole('dialog', { name: 'Theme 4, image 5' })).toBeTruthy();
  });

  it('shows voting progress for read and unread open polls, and omits it once closed', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000_000);
    const page = list();
    const summary = page.items[0];
    page.items = [
      { ...summary, title: 'Read vote', unread: false },
      { ...summary, title: 'Unread vote' },
      { ...summary, title: 'Closed vote', currentStage: 2 as const, closesAt: Date.now() },
    ].map((item, index) => ({ ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` }));
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(json(
      url.includes('?page=') ? notificationListCodec.encode(page) : snapshot(url),
    ))));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    for (const [title, state] of [['Read vote', 'Read'], ['Unread vote', 'Unread']]) {
      const entry = await screen.findByRole('button', { name: new RegExp(`^${title}.*${state}`) });
      expect(within(entry).getByRole('progressbar', { name: 'Voting time elapsed' }).getAttribute('aria-valuenow')).toBe('50');
    }
    expect(within(screen.getByRole('button', { name: /^Closed vote/ })).queryByRole('progressbar')).toBeNull();
  });

  it('loads the next page when the list end scrolls into view and marks an exhausted list', async () => {
    const homepage = list();
    const older = { ...homepage.items[0], id: '00000000-0000-4000-8000-000000000002', title: 'Older notice' };
    let finishPageOne: (() => void) | undefined;
    const pageOne = new Promise<Response>((resolve) => {
      finishPageOne = () => resolve(json(notificationListCodec.encode({ page: 1, hasMore: false, items: [older] })));
    });
    const fetcher = vi.fn((url: string) => {
      if (url.endsWith('?page=0')) return Promise.resolve(json(notificationListCodec.encode({ ...homepage, hasMore: true })));
      if (url.endsWith('?page=1')) return pageOne;
      return Promise.resolve(json(snapshot(url)));
    });
    vi.stubGlobal('fetch', fetcher);
    const observers: Array<{ callback(entries: Array<{ isIntersecting: boolean }>): void }> = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) { observers.push({ callback }); }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    render(<Center />);
    await connectFeeds();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: 'Load more' });
    // Reaching the footer fetches the next page without a click.
    await act(async () => { observers.at(-1)?.callback([{ isIntersecting: true }]); });
    const loadingButton = await screen.findByRole('button', { name: 'Loading…' });
    expect(loadingButton).toHaveProperty('disabled', true);
    await act(async () => finishPageOne?.());
    await screen.findByRole('button', { name: /^Older notice/ });
    // Both pages are in: the footer becomes the end-of-list note.
    expect(await screen.findByText('No more notifications.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('?page=1'))).toHaveLength(1);
  });

  it('keeps pagination available when every notification on the first page is dismissed', async () => {
    const dismissed = list().items[0];
    const older = { ...dismissed, id: '00000000-0000-4000-8000-000000000002', title: 'Older visible notice', unread: false };
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('?page=0')) {
        return Promise.resolve(json(notificationListCodec.encode({
          page: 0, hasMore: true, dismissedIds: [dismissed.id], items: [],
        })));
      }
      if (url.endsWith('?page=1')) {
        return Promise.resolve(json(notificationListCodec.encode({ page: 1, hasMore: false, items: [older] })));
      }
      return Promise.resolve(json(notificationUnreadCountCodec.encode({ unreadCount: 0 })));
    }));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const loadMore = await screen.findByRole('button', { name: 'Load more' });
    expect(screen.queryByText('No notifications yet.')).toBeNull();
    expect(screen.queryByText('No more notifications.')).toBeNull();
    fireEvent.click(loadMore);
    expect(await screen.findByRole('button', { name: /^Older visible notice/ })).toBeTruthy();
    expect(await screen.findByText('No more notifications.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a centered alert with a retry action when the list fails, then recovers', async () => {
    let available = false;
    vi.stubGlobal('fetch', vi.fn((url: string) => (!available && url.includes('?page=')
      ? Promise.reject(new TypeError('Network down'))
      : Promise.resolve(json(snapshot(url))))));
    render(<Center />);
    await connectFeeds();
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not reach notifications. Check your connection and try again.')).toBeTruthy();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostics' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Stage: transport')));
    expect(writeText.mock.calls[0]?.[0]).toContain('Operation: notifications.read_list');
    const retry = within(alert).getByRole('button', { name: 'Try again' });
    available = true;
    fireEvent.click(retry);
    await screen.findByRole('button', { name: /^Weekly vote/ });
  });
});
