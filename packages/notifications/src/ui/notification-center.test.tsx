// @vitest-environment jsdom

import { act, cleanup, fireEvent, render as renderTree, screen, waitFor, within, type RenderOptions } from '@testing-library/react';
import * as Clock from 'effect/Clock';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Bell } from 'lucide-react';

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import type { TestRunner } from '@daoyuan/effect-kit/testing';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { formatFailureReport } from '@daoyuan/monitoring/failure-report';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';

import type { NotificationDetailResponse } from '@daoyuan/notifications/contracts';
import {
  createNotificationNetwork,
  type FakeNotificationServer,
  fakeReply,
  firstNotificationOptionId as optionA,
  notificationDetailsFixture as details,
  notificationIdFixture,
  notificationPollId as pollId,
  secondNotificationOptionId as optionB,
  themeVoteImageCounts,
  themeVoteNotificationFixture as themeVote,
} from '../../testing/fixtures';

import { NotificationBell, NotificationProvider, useNotificationMenuItem, type NotificationFailureReporting } from './index';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { notificationMessages } from './messages';
import { uiMessages } from '@daoyuan/ui/messages';

const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const t = (key: keyof typeof notificationMessages.en, parameters?: MessageParameters) =>
  translate(notificationMessages, 'en', key, parameters);

type NotificationAuth = ComponentProps<typeof NotificationProvider>['auth'];

const pollTwo = '55555555-5555-4555-8555-555555555555';
const CONNECT_DELAY_MS = 3_000;
const ARRIVAL_FLUSH_MS = 200;

const auth: NotificationAuth = { loading: false, scope: 'login-a', onRequireLogin: vi.fn(), onSessionExpired: vi.fn() };

let test: TestRunner;
let server: FakeNotificationServer;

/** The local clock in whole milliseconds, as fixtures carry times. */
const localNow = () => Math.floor(test.runner.runSync(Clock.currentTimeMillis));

/** Every tree runs its timers on the test's virtual clock. */
function render(ui: ReactElement, options: Omit<RenderOptions, 'wrapper'> = {}) {
  return renderTree(ui, {
    ...options,
    wrapper: ({ children }: { children: ReactNode }) => <EffectRunnerProvider runner={test.runner}>{children}</EffectRunnerProvider>,
  });
}

function plainNotice(overrides: Partial<NotificationDetailResponse> = {}) {
  return details({ polls: [], closesAt: null, ...overrides });
}

function Center({ identity = auth, double = false, reporting }: {
  identity?: NotificationAuth;
  double?: boolean;
  reporting?: NotificationFailureReporting;
}) {
  return (
    <ToastProvider>
      <NotificationProvider auth={identity} reporting={reporting}>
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
  const trigger = screen.getByRole('button', { name: tUi('openSettings') });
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

async function advance(ms: number) {
  await act(() => test.advance(ms));
}

/** Lets published frames land, then the store's arrival batch go out as toasts. */
async function deliverArrivals() {
  await act(() => server.flush());
  await advance(ARRIVAL_FLUSH_MS);
}

/** Switches locale once no frame is in flight, so none lands while `act` is closing. */
async function switchLocale(locale: 'en' | 'zh') {
  await act(() => server.flush());
  await act(() => setClientLocale(locale));
}

/** Lets the account runtime load, the sockets a closed center delays open, and their hellos land. */
async function connectInBackground() {
  await test.nextWakeUp();
  await advance(CONNECT_DELAY_MS);
  await act(() => server.flush());
}

async function openDetail(name: RegExp = /Weekly vote/) {
  fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name.source}`, name.flags) }));
  await screen.findByRole('heading', { name });
}

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let previousActEnvironment: boolean | undefined;

beforeAll(async () => {
  // The lazy runtime and surface otherwise spend the first test's short find timeouts loading.
  await import('./account-notifications');
  await import('./notification-surface');
});

beforeEach(async () => {
  localStorage.clear();
  // Frames deliver themselves; only the store's timers wait for `advance`.
  ({ test, server } = await createNotificationNetwork('live'));
  // Socket frames reach the store on their own turn, as they do in a browser,
  // so React renders them on its normal schedule instead of inside `act`.
  previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  // Base UI completes mount/exit transitions synchronously without real CSS animations.
  (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED = true;
  installSynchronousAnimationFrame();
});

afterEach(async () => {
  cleanup();
  await test.dispose();
  setClientLocale('en');
  delete (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * An app's browser reporting in memory: each shown failure gets one browser
 * diagnostic ID, and a send records the ID it carried.
 */
function createFakeReporting(browserIds: readonly string[]) {
  const sent: string[] = [];
  const handles = new Map<object, ReturnType<NotificationFailureReporting['handle']>>();
  const reporting: NotificationFailureReporting = {
    report: () => null,
    handle: (error) => {
      const known = handles.get(error);
      if (known) return known;
      const failureId = browserIds[handles.size] ?? null;
      const handle = {
        failureId,
        occurredAt: Date.UTC(2026, 11, 8, 9, 30),
        upload: async () => { if (failureId !== null) sent.push(failureId); return 'sent' as const; },
      };
      handles.set(error, handle);
      return handle;
    },
    format: (input) => formatFailureReport({ ...input, app: 'test-app', runtime: 'browser' }),
  };
  return { reporting, sent };
}

/** The lines of the report a copy button put on the clipboard. */
async function copyReport(region: HTMLElement): Promise<string[]> {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  fireEvent.click(within(region).getByRole('button', { name: t('copyDiagnostics') }));
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  return String(writeText.mock.calls[0]?.[0]).split('\n');
}

/** Lets every sign-in path to the sockets fail, so the list cannot load. */
function failConnections() {
  server.handshakes.feed = 'fail';
  server.handshakes.user = 'fail';
  server.ticketReply = 'network-error';
}

describe('Notification center', () => {
  it('dismisses an unread row immediately, moves focus to its neighbor and restores it as read with Undo', async () => {
    const target = plainNotice({ title: 'Dismissible notice' });
    const neighbor = plainNotice({ id: '88888888-8888-4888-8888-888888888888', title: 'Neighbor notice' });
    server.seed(target).seed(neighbor, { readStage: 1 });
    const restore = server.hold('restore');
    render(<Center />);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    const dismissButton = await screen.findByRole('button', { name: t('dismiss', { title: 'Dismissible notice' }) });
    dismissButton.focus();
    fireEvent.click(dismissButton);
    expect(screen.queryByRole('button', { name: /^Dismissible notice/ })).toBeNull();
    await screen.findByRole('button', { name: t('notifications') });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Neighbor notice/ }));
    expect(screen.queryByRole('button', { name: t('back') })).toBeNull();
    await waitFor(() => expect(server.mark(target.id)).toMatchObject({ dismissed: true }));
    fireEvent.click(screen.getByRole('button', { name: t('undo') }));
    expect(screen.getByText(t('restoring'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('undo') })).toBeNull();
    await waitFor(() => expect(restore.request).toBeDefined());
    restore.release();
    expect(await screen.findByText(t('restored'))).toBeTruthy();
    expect(screen.queryByText(t('dismissed'))).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: t('notifications') }).getAttribute('aria-expanded')).toBe('false'));
    fireEvent.click(screen.getByRole('button', { name: t('notifications') }));
    const restored = await screen.findByRole('button', { name: /^Dismissible notice/ });
    expect(within(restored).getByText(t('read'))).toBeTruthy();
  });

  it('does not recreate a closed pending Undo toast when restoration fails', async () => {
    server.seed(plainNotice({ title: 'Restorable notice' }));
    const restore = server.hold('restore');
    render(<Center />);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    fireEvent.click(await screen.findByRole('button', { name: t('dismiss', { title: 'Restorable notice' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('undo') }));
    await waitFor(() => expect(restore.request).toBeDefined());
    expect(screen.getByText(t('restoring'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: tUi('close') }));
    restore.release(fakeReply.error('UNAVAILABLE'));
    await act(() => server.flush());
    expect(screen.queryByText(t('restoring'))).toBeNull();
    expect(screen.queryByText(t('restored'))).toBeNull();
    expect(screen.queryByText(t('restoreFailed'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('undo') })).toBeNull();
  });

  it.each([false, true])('localizes an active dismissal and a pending Undo result (failed: %s)', async (failed) => {
    server.seed(plainNotice({ title: 'Authored notification' }));
    const restore = server.hold('restore');
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    fireEvent.click(await screen.findByRole('button', { name: t('dismiss', { title: 'Authored notification' }) }));
    await screen.findByText(t('dismissed'));
    await switchLocale('zh');
    expect(screen.getByText(notificationMessages.zh.dismissed)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => expect(restore.request).toBeDefined());
    expect(screen.getByText('恢复中…')).toBeTruthy();
    await switchLocale('en');
    expect(screen.getByText(t('restoring'))).toBeTruthy();
    restore.release(failed ? fakeReply.error('UNAVAILABLE') : undefined);
    // A server error does not prove the Undo was not saved; the list decides.
    expect(await screen.findByText(failed ? t('restoreUnconfirmed') : t('restored'))).toBeTruthy();
    await switchLocale('zh');
    expect(screen.getByText(failed ? notificationMessages.zh.restoreUnconfirmed : notificationMessages.zh.restored)).toBeTruthy();
    expect(screen.queryByText(t('restoring'))).toBeNull();
  });

  it.each([false, true])('keeps a closed Undo result quiet if the earlier dismissal fails later (restore failed: %s)', async (failed) => {
    server.seed(plainNotice({ title: 'Restorable notice' }));
    const dismissal = server.hold('dismiss');
    const restore = server.hold('restore');
    render(<Center />);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    fireEvent.click(await screen.findByRole('button', { name: t('dismiss', { title: 'Restorable notice' }) }));
    await waitFor(() => expect(dismissal.request).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: t('undo') }));
    await waitFor(() => expect(restore.request).toBeDefined());
    restore.release(failed ? fakeReply.error('UNAVAILABLE') : undefined);
    await screen.findByText(failed
      ? t('restoreUnconfirmed')
      : t('restored'));
    fireEvent.click(within(screen.getByRole(failed ? 'alertdialog' : 'dialog', { hidden: true })).getByLabelText(tUi('close')));
    dismissal.release(fakeReply.error('UNAVAILABLE'));
    await act(() => server.flush());
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
  });

  it('keeps open voting notifications visible until their deadline permits dismissing them', async () => {
    // Within one heartbeat: a longer single jump would drop the live socket mid-way.
    server.seed(details({ closesAt: localNow() + 30_000 }));
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const dismiss = await screen.findByRole('button', { name: /^Dismiss notification:/ });
    expect(dismiss).toHaveProperty('disabled', true);
    fireEvent.click(dismiss);
    expect(screen.getByRole('button', { name: /^Weekly vote/ })).toBeTruthy();
    expect(server.requestsOf('dismiss')).toEqual([]);
    await advance(30_000);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Dismiss notification:/ })).toHaveProperty('disabled', false));
  });

  it('restores a failed dismissal and reports its error without announcing a new arrival', async () => {
    const item = plainNotice({ title: 'Rollback notice' });
    server.seed(item);
    const dismissal = server.hold('dismiss');
    render(<Center />);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    fireEvent.click(await screen.findByRole('button', { name: t('dismiss', { title: 'Rollback notice' }) }));
    fireEvent.click(await screen.findByRole('button', { name: t('notifications') }));
    await waitFor(() => expect(dismissal.request).toBeDefined());
    dismissal.release(fakeReply.error('UNAVAILABLE'));
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    expect((await screen.findAllByText(t('dismissUnconfirmed'))).length).toBeGreaterThan(0);
    await advance(500);
    expect(screen.queryByRole('button', { name: t('view') })).toBeNull();
    expect(screen.queryByText(item.title)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    expect(await screen.findByRole('button', { name: /^Rollback notice/ })).toBeTruthy();
  });

  it('disables the mobile menu entry while the session resolves, then opens the drawer on first selection', async () => {
    server.seed(details());
    const pending: NotificationAuth = { loading: true, scope: null, onRequireLogin: vi.fn(), onSessionExpired: vi.fn() };
    const mounted = render(<MobileCenter identity={pending} />);
    openMobileMenu();
    const pendingItem = await screen.findByRole('menuitem', { name: t('notifications') });
    expect(pendingItem.getAttribute('aria-disabled')).toBe('true');
    // A tap during session resolution must not be swallowed by the login gate.
    selectMobileMenuItem('Notifications');
    expect(pending.onRequireLogin).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    mounted.rerender(<MobileCenter identity={auth} />);
    selectMobileMenuItem('Notifications');
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('button', { name: t('refresh') })).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: tUi('close') })).toBeTruthy();
    expect(await within(drawer).findByRole('button', { name: /^Weekly vote/ })).toBeTruthy();
  });

  it('shares one socket pair across desktop/mobile triggers and reads nothing before the list opens', async () => {
    server.seed(details());
    render(<Center double />);
    expect(server.sockets).toHaveLength(0);
    await connectInBackground();
    await waitFor(() => expect(screen.getAllByRole('button', { name: t('unreadNotifications', { count: '1' }) })).toHaveLength(2));
    expect(server.sockets).toHaveLength(2);
    expect(server.connected('feed')).toHaveLength(1);
    expect(server.connected('user')).toHaveLength(1);
    expect(server.requests).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('connects as soon as the center opens, before the delay', async () => {
    server.seed(details());
    render(<Center />);
    expect(server.sockets).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: t('notifications') }));
    expect(await screen.findByRole('button', { name: /^Weekly vote/ })).toBeTruthy();
    expect(server.sockets).toHaveLength(2);
  });

  it('does not mark unseen changes read, then acknowledges only the displayed stage', async () => {
    const item = details();
    server.seed(item);
    render(<Center />);
    await connectInBackground();
    await screen.findByRole('button', { name: /1 unread/ });
    server.publish(details({ title: 'Edited vote', contentRevision: 2 }));
    await act(() => server.flush());
    expect(server.requestsOf('read')).toEqual([]);
    await openDetail(/Edited vote/);
    await waitFor(() => expect(server.requestsOf('read')).toMatchObject([{ notificationId: item.id, stage: 1 }]));
    await within(screen.getByRole('dialog')).findByText(t('read'));
    await advance(1_000);
    expect(server.requestsOf('read')).toHaveLength(1);
  });

  it('closes account connections and discards late account responses on a login switch', async () => {
    server.seed(plainNotice({ id: notificationIdFixture(1), title: 'Old account notice' })).seed(plainNotice({ id: notificationIdFixture(2), title: 'Old account notice 2' }));
    const mounted = render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /^Old account notice 2/ });
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '2' }) });
    const oldSockets = [...server.sockets];
    const late = server.hold('snapshot');
    fireEvent.click(screen.getByRole('button', { name: t('refresh') }));
    await waitFor(() => expect(late.request).toBeDefined());

    server.reset().seed(plainNotice({ title: 'New account notice' }));
    mounted.rerender(<Center identity={{ ...auth, scope: 'login-b' }} />);
    expect(oldSockets.every((socket) => !socket.live)).toBe(true);
    // Neither the old account's count nor its cached badge carries over.
    await screen.findByRole('button', { name: t('notifications') });
    await connectInBackground();
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });

    late.release();
    await act(() => server.flush());
    expect(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /^New account notice/ });
    expect(screen.queryByRole('button', { name: /^Old account notice/ })).toBeNull();
  });

  it('does not lose or toast a notice published while the first hello pair is still joining', async () => {
    server.seed(plainNotice({ id: notificationIdFixture(1), title: 'First notice' }));
    server.handshakes.user = 'no-hello';
    render(<Center />);
    await connectInBackground();
    server.publish(plainNotice({ id: notificationIdFixture(2), title: 'Published meanwhile' }));
    await act(() => server.flush());
    expect(screen.getByRole('button', { name: t('notifications') })).toBeTruthy();
    server.sendHello('user');
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '2' }) });
    await advance(500);
    expect(screen.queryByText('Published meanwhile')).toBeNull();
  });

  it('invalidates app authority after socket auth rejection and reconnects after a new login', async () => {
    const expired = vi.fn();
    server.seed(plainNotice({ title: 'Reauthenticated notice' }));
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
    await connectInBackground();
    const initialSockets = [...server.sockets];
    expect(initialSockets).toHaveLength(2);
    server.closeAll(4401, 'feed');
    await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(initialSockets.every((socket) => !socket.live)).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: t('notifications') }));
    await connectInBackground();
    expect(server.sockets).toHaveLength(4);
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    fireEvent.click(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    expect(await screen.findByRole('button', { name: /^Reauthenticated notice/ })).toBeTruthy();
    expect(server.requestsOf('read')).toEqual([]);
  });

  it('asks about an opaque failed reconnect, expires app authority, and stops further attempts', async () => {
    const expired = vi.fn();
    server.seed(details());
    function AuthLifecycle() {
      const [identity, setIdentity] = useState({ loading: false, scope: 'login-a' as string | null });
      return <NotificationProvider auth={{
        ...identity,
        onSessionExpired: () => { expired(); setIdentity({ loading: false, scope: null }); },
        onRequireLogin: () => undefined,
      }}><NotificationBell /></NotificationProvider>;
    }
    render(<AuthLifecycle />);
    await connectInBackground();
    fireEvent.click(await screen.findByRole('button', { name: /1 unread/ }));
    await screen.findByRole('button', { name: /^Weekly vote/ });

    // The session ends: upgrades are refused, and only the ticket request can say why.
    server.handshakes.feed = 'fail';
    server.ticketReply = 401;
    server.closeAll(1006, 'feed');
    await act(() => server.flush());
    await advance(2_000);
    await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
    expect(server.ticketRequests).toBe(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Weekly vote/ })).toBeNull();
    await waitFor(() => expect(server.sockets.every((socket) => !socket.live)).toBe(true));
    const afterExpiry = server.sockets.length;
    await advance(60_000);
    expect(server.sockets).toHaveLength(afterExpiry);
  });

  it('keeps page input intact on logout and does not acknowledge hidden details', async () => {
    server.seed(details());
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    function Page({ identity }: { identity: NotificationAuth }) {
      return <NotificationProvider auth={identity}><label>Unsaved text<input defaultValue="" /></label><NotificationBell /></NotificationProvider>;
    }
    const mounted = render(<Page identity={auth} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Unsaved text' }), { target: { value: 'Keep my draft' } });
    await openDetail();
    await act(() => server.flush());
    expect(server.requestsOf('read')).toEqual([]);
    mounted.rerender(<Page identity={{ ...auth, scope: null }} />);
    expect((screen.getByRole('textbox', { name: 'Unsaved text' }) as HTMLInputElement).value).toBe('Keep my draft');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sockets.every((socket) => !socket.live)).toBe(true);
  });

  it('retains a read item in loaded history and returns focus to it, then the topbar trigger', async () => {
    const now = localNow();
    const item = plainNotice({ title: 'Older unread notice' });
    server.windowSize = 20;
    for (let index = 0; index < 19; index += 1) {
      server.seed(plainNotice({ id: notificationIdFixture(index), title: `Unread notice ${index + 1}` }), { publishedAt: now - 1_000 * (index + 1) });
    }
    server.seed(item, { publishedAt: now - 100_000 });
    server.seed(plainNotice({ id: notificationIdFixture(100), title: 'Already read notice' }), { publishedAt: now - 500_000 });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const entry = await screen.findByRole('button', { name: /^Older unread notice/ });
    fireEvent.click(screen.getByRole('button', { name: t('loadMore') }));
    await screen.findByRole('button', { name: /^Already read notice/ });
    fireEvent.click(entry);
    await screen.findByRole('heading', { name: item.title });
    await within(screen.getByRole('dialog')).findByText(t('read'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: t('back') }));
    const pendingFrames: FrameRequestCallback[] = [];
    vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => {
      pendingFrames.push(callback);
      return pendingFrames.length;
    });
    fireEvent.click(screen.getByRole('button', { name: t('back') }));
    await screen.findByRole('button', { name: /^Already read notice/ });
    await act(() => pendingFrames.splice(0).forEach((frame) => frame(0)));
    expect(screen.getAllByRole('listitem')).toHaveLength(21);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Older unread notice/ })));
    expect(within(screen.getByRole('button', { name: /^Older unread notice/ })).getByText(t('read'))).toBeTruthy();
    // Reading a row changes neither the list's loaded pages nor its connections.
    expect(server.requestsOf('page')).toHaveLength(1);
    expect(server.requestsOf('snapshot')).toEqual([]);
    expect(server.sockets).toHaveLength(2);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Notifications/ })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.sockets.every((socket) => socket.live)).toBe(true);
  });

  it('shows history rows as read, without a dismiss control or a share of the badge', async () => {
    const now = localNow();
    server.windowSize = 1;
    server.seed(plainNotice({ id: notificationIdFixture(1), title: 'Newest notice' }), { publishedAt: now - 1_000 });
    server.seed(plainNotice({ id: notificationIdFixture(2), title: 'Older notice' }), { publishedAt: now - 2_000 });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: t('loadMore') }));
    const older = await screen.findByRole('button', { name: /^Older notice/ });
    expect(within(older).getByText(t('read'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('dismiss', { title: 'Older notice' }) })).toBeNull();
    expect(screen.getByRole('button', { name: t('dismiss', { title: 'Newest notice' }) })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) })).toBeTruthy();
  });

  it('localizes a new arrival without changing its authored title and opens its detail from the toast action', async () => {
    const fresh = details({ id: notificationIdFixture(66), title: 'Fresh announcement' });
    server.seed(details());
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectInBackground();
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    // The baseline resolves silently: pre-existing unread items are not arrivals.
    await advance(500);
    expect(screen.queryByText('Weekly vote')).toBeNull();
    server.publish(fresh);
    await deliverArrivals();
    await screen.findByText('Fresh announcement');
    expect(screen.getByText(`${t('global')} · ${t('active')}`)).toBeTruthy();
    await act(() => setClientLocale('zh'));
    expect(screen.getByText('Fresh announcement')).toBeTruthy();
    expect(screen.getByText('全站 · 投票中')).toBeTruthy();
    expect(screen.getByRole('button', { name: '查看' })).toBeTruthy();
    await act(() => setClientLocale('en'));
    fireEvent.click(screen.getByRole('button', { name: t('view') }));
    // The center opened directly on the arrival's detail view.
    await screen.findByRole('heading', { name: 'Fresh announcement' });
    await screen.findByRole('radio', { name: 'Forest' });
    expect(screen.getByRole('button', { name: t('back') })).toBeTruthy();
    await waitFor(() => expect(server.requestsOf('read')).toMatchObject([{ notificationId: fresh.id }]));
  });

  it('keeps excess arrivals in one summary toast', async () => {
    const arrivals = [1, 2, 3].map((n) => details({ id: notificationIdFixture(70 + n), title: `Arrival ${n}` }));
    server.seed(details());
    render(<LocaleProvider initialLocale="en"><Center /></LocaleProvider>);
    await connectInBackground();
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    for (const arrival of arrivals) server.publish(arrival);
    await deliverArrivals();
    await screen.findByText('Arrival 2');
    expect(screen.getAllByRole('dialog')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: t('view') })).toHaveLength(2);
    expect(screen.getByText('Arrival 1')).toBeTruthy();
    expect(screen.queryByText('Arrival 3')).toBeNull();
    await act(() => setClientLocale('zh'));
    expect(screen.getByText('还有更多新通知')).toBeTruthy();
    expect(screen.getAllByRole('dialog')).toHaveLength(3);
  });

  it('toasts each reminder stage once after an earlier stage has been read', async () => {
    const item = details({ closesAt: localNow() + CONNECT_DELAY_MS + 2_000 });
    render(<Center />);
    await connectInBackground();
    await screen.findByRole('button', { name: t('notifications') });

    server.publish(item);
    await deliverArrivals();
    await screen.findByText(item.title);
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });

    // Reading the invitation on another client lowers this client's count.
    server.writeMark(item.id, 1);
    await screen.findByRole('button', { name: t('notifications') });
    await advance(2_000);
    await advance(ARRIVAL_FLUSH_MS);
    await waitFor(() => expect(screen.getAllByText(item.title)).toHaveLength(2));
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });

    // A count that falls and recovers must not repeat the same stage's toast.
    server.writeMark(item.id, 2);
    await screen.findByRole('button', { name: t('notifications') });
    server.reset().seed(item);
    server.closeAll(1006);
    await advance(1_500);
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    expect(screen.getAllByText(item.title)).toHaveLength(2);
  });

  it('never toasts what was unread at connect or missed while disconnected', async () => {
    server.seed(plainNotice({ id: notificationIdFixture(1), title: 'Unread at connect' }));
    render(<Center />);
    await connectInBackground();
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    server.closeAll(1006);
    await act(() => server.flush());
    server.seed(plainNotice({ id: notificationIdFixture(2), title: 'Missed while disconnected' }));
    await advance(1_500);
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '2' }) });
    await advance(500);
    expect(screen.queryByText('Unread at connect')).toBeNull();
    expect(screen.queryByText('Missed while disconnected')).toBeNull();
    expect(screen.queryByRole('button', { name: t('view') })).toBeNull();
  });

  it('does not toast into an open center', async () => {
    server.seed(plainNotice({ id: notificationIdFixture(1), title: 'Existing notice' }));
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: /^Existing notice/ });
    server.publish(plainNotice({ id: notificationIdFixture(2), title: 'Live notice' }));
    await screen.findByRole('button', { name: /^Live notice/ });
    await advance(500);
    expect(screen.queryByRole('button', { name: t('view') })).toBeNull();
  });

  it('shows the cached badge and an unavailable center when the sockets are blocked', async () => {
    server.seed(details());
    const first = render(<Center />);
    await connectInBackground();
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    first.unmount();

    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 503;
    render(<Center />);
    await screen.findByRole('button', { name: t('unreadNotifications', { count: '1' }) });
    fireEvent.click(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('connectionFailed'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Weekly vote/ })).toBeNull();
    expect(screen.getByRole('button', { name: t('unreadNotifications', { count: '1' }) })).toBeTruthy();
  });

  it('shows a skeleton until both hellos have landed', async () => {
    server.seed(details());
    server.handshakes.user = 'no-hello';
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('status');
    await act(() => server.flush());
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Weekly vote/ })).toBeNull();
    server.sendHello('user');
    await screen.findByRole('button', { name: /^Weekly vote/ });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the saved choices, not the draft, after a vote whose response was lost', async () => {
    server.seed(details());
    server.onRequest('vote', () => fakeReply.close());
    render(<Center />);
    await openDetail();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', true);

    fireEvent.click(screen.getByRole('button', { name: t('submit') }));

    expect(await screen.findByText(t('voteUnconfirmed'))).toBeTruthy();
    // The reread returned the same saved choices (none); the unsaved draft is gone.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', false));
  });

  it('does not claim saved choices when the poll cannot be reread after a lost vote', async () => {
    server.seed(details());
    let offline = false;
    server.onRequest('vote', () => fakeReply.close());
    server.onRequest('detail', () => offline ? fakeReply.error('UNAVAILABLE') : undefined);
    render(<Center />);
    await openDetail();
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    offline = true;

    fireEvent.click(screen.getByRole('button', { name: t('submit') }));

    expect(await screen.findByText(t('voteUnconfirmedUnchecked'))).toBeTruthy();
    expect(screen.queryByText(t('voteUnconfirmed'))).toBeNull();
    offline = false;
    fireEvent.click(screen.getByRole('button', { name: t('reloadPoll') }));

    expect(await screen.findByText(t('voteUnconfirmed'))).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Forest' })).toHaveProperty('checked', false));
  });

  it('requires a new user submission after stale content and keeps Markdown scripts inert', async () => {
    const item = details({ body: 'Notification body stays visible\n\n[Unsafe](javascript:alert(1))\n\n<script>Hidden script</script>' });
    server.seed(item);
    render(<Center />);
    await openDetail();
    expect(screen.getByText('Notification body stays visible')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Unsafe' })).toBeNull();
    expect(screen.queryByText('Hidden script', { ignore: false })).toBeNull();
    // The content changes without this browser having heard about it yet.
    server.seed({ ...item, body: `${item.body}\n\nUpdated notification body`, contentRevision: 2, polls: [{ ...item.polls[0], question: 'Choose the updated theme' }] });
    fireEvent.click(screen.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(screen.getByRole('button', { name: t('submit') }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/u);
    expect(await screen.findByRole('region', { name: 'Choose the updated theme' })).toBeTruthy();
    expect(screen.getByText('Updated notification body')).toBeTruthy();
    expect(server.requestsOf('vote').map((request) => request.vote.contentRevision)).toEqual([1]);
    fireEvent.click(screen.getByRole('radio', { name: 'Ocean' }));
    fireEvent.click(screen.getByRole('button', { name: t('submit') }));
    await waitFor(() => expect(server.requestsOf('vote').map((request) => request.vote.contentRevision)).toEqual([1, 2]));
    await screen.findByRole('button', { name: t('replace') });
  });

  it.each(['read', 'vote'] as const)('saves independent single/multiple votes before a delayed %s response resolves', async (firstOperation) => {
    const item = details();
    server.seed({ ...item, polls: [...item.polls, { ...item.polls[0], id: pollTwo, question: 'Choose places', type: 'multiple' }] });
    const delayed = server.hold(firstOperation);
    render(<Center />);
    await openDetail();
    if (firstOperation === 'read') await waitFor(() => expect(delayed.request).toBeDefined());
    const single = within(screen.getByRole('region', { name: 'Choose a theme' }));
    const multiple = within(screen.getByRole('region', { name: 'Choose places' }));
    fireEvent.click(single.getByRole('radio', { name: 'Forest' }));
    fireEvent.click(single.getByRole('radio', { name: 'Ocean' }));
    fireEvent.click(single.getByRole('button', { name: t('submit') }));
    if (firstOperation === 'vote') {
      await waitFor(() => expect(delayed.request).toBeDefined());
      expect(single.getByRole('button', { name: t('submitting') })).toHaveProperty('disabled', true);
    }
    expect(multiple.getByRole('checkbox', { name: 'Forest' })).toHaveProperty('disabled', false);
    expect(multiple.getByRole('checkbox', { name: 'Ocean' })).toHaveProperty('disabled', false);
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Forest' }));
    fireEvent.click(multiple.getByRole('checkbox', { name: 'Ocean' }));
    expect(multiple.getByRole('button', { name: t('submit') })).toHaveProperty('disabled', false);
    fireEvent.click(multiple.getByRole('button', { name: t('submit') }));
    await waitFor(() => expect(server.requestsOf('vote')).toHaveLength(2));
    expect(server.requestsOf('vote')[0].vote).toMatchObject({ pollId, selectedOptionIds: [optionB] });
    expect(server.requestsOf('vote')[1].vote).toMatchObject({ pollId: pollTwo, selectedOptionIds: [optionA, optionB] });
    for (const question of firstOperation === 'read' ? ['Choose a theme', 'Choose places'] : ['Choose places']) {
      const poll = within(screen.getByRole('region', { name: question }));
      await poll.findByRole('button', { name: t('replace') });
      expect(poll.getByText(/Voted/)).toBeTruthy();
    }
    if (firstOperation === 'vote') {
      expect(within(screen.getByRole('region', { name: 'Choose a theme' }))
        .getByRole('button', { name: t('submitting') })).toHaveProperty('disabled', true);
    }
    delayed.release();
    await waitFor(() => expect(screen.getAllByRole('button', { name: t('replace') })).toHaveLength(2));
    for (const question of ['Choose a theme', 'Choose places']) {
      const poll = within(screen.getByRole('region', { name: question }));
      expect(poll.getByRole('button', { name: t('replace') })).toBeTruthy();
      expect(poll.getByText(/Voted/)).toBeTruthy();
    }
    // Each poll's own vote moved its own results: Ocean leads one, and both options tie in the other.
    const singleResults = within(screen.getByRole('region', { name: 'Choose a theme' }));
    expect(singleResults.getAllByText(t('rank', { rank: '1' }))).toHaveLength(1);
    expect(singleResults.getByText(t('votes', { count: '2' }))).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Choose places' })).getAllByText(t('rank', { rank: '1' }))).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Ocean' })).toHaveProperty('checked', true);
    expect(screen.getByRole('checkbox', { name: 'Forest' })).toHaveProperty('checked', true);
    expect(screen.getByRole('checkbox', { name: 'Ocean' })).toHaveProperty('checked', true);
    expect(screen.getByText(/Participated in 2\/2 polls/)).toBeTruthy();
  });

  it('shows each option’s example images with its choice, without changing the choice name', async () => {
    server.seed(themeVote());
    render(<Center />);
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    expect(within(poll).getAllByRole('img')).toHaveLength(themeVoteImageCounts.reduce((total, count) => total + count, 0));
    for (const [index, count] of themeVoteImageCounts.entries()) {
      const theme = index + 1;
      // The radio name stays the plain option label even though images join the label.
      expect(within(poll).getByRole('radio', { name: `Theme ${theme}` })).toBeTruthy();
      expect(within(poll).getAllByRole('img', { name: new RegExp(`^Theme ${theme}, image `) })).toHaveLength(count);
    }
    expect(within(poll).getByRole('img', { name: t('optionImage', { label: 'Theme 1', number: '1' }) }).getAttribute('src'))
      .toBe('https://media.example.com/notifications/theme-1/schematic-1.png');
  });

  it('opens a full-size preview from an option image without casting a vote', async () => {
    server.seed(themeVote());
    render(<Center />);
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    const trigger = within(poll).getByRole('button', { name: t('optionImage', { label: 'Theme 1', number: '2' }) });
    fireEvent.click(trigger);
    const preview = await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 1', number: '2' }) });
    expect(within(preview).getByRole('img', { name: t('optionImage', { label: 'Theme 1', number: '2' }) }).getAttribute('src'))
      .toBe('https://media.example.com/notifications/theme-1/schematic-2.png');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('optionImage', { label: 'Theme 1', number: '2' }) })).toBeNull());
    // The preview click never casts a vote.
    expect(within(poll).getByRole('radio', { name: 'Theme 1' })).toHaveProperty('checked', false);
  });

  it('navigates the preview gallery with buttons, arrow keys, and horizontal swipes', async () => {
    server.seed(themeVote());
    render(<Center />);
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    fireEvent.click(within(poll).getByRole('button', { name: t('optionImage', { label: 'Theme 1', number: '1' }) }));

    const preview = await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 1', number: '1' }) });
    expect(within(preview).getByText('1 / 14')).toBeTruthy();
    expect(within(preview).getByRole('button', { name: tUi('previousImage') })).toHaveProperty('disabled', true);

    fireEvent.keyDown(preview, { key: 'ArrowRight' });
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 1', number: '2' }) })).toBeTruthy();

    // Button navigation crosses option boundaries within the flattened gallery
    // (options are listed in ranked order: Theme 1, 3, 4, 2).
    fireEvent.click(within(preview).getByRole('button', { name: tUi('nextImage') }));
    fireEvent.click(within(preview).getByRole('button', { name: tUi('nextImage') }));
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 3', number: '1' }) })).toBeTruthy();
    expect(within(preview).getByText('4 / 14')).toBeTruthy();

    // Only clear horizontal swipes switch images. Fire complete touch lists because
    // the dialog scroll-lock listener also observes document-level touch events.
    const image = within(preview).getByRole('img', { name: t('optionImage', { label: 'Theme 3', number: '1' }) });
    const swipeStart = { clientX: 200, clientY: 300 };
    fireEvent.touchStart(image, { touches: [swipeStart], targetTouches: [swipeStart], changedTouches: [swipeStart] });
    fireEvent.touchEnd(image, { touches: [], targetTouches: [], changedTouches: [{ clientX: 170, clientY: 305 }] });
    expect(screen.getByRole('dialog', { name: t('optionImage', { label: 'Theme 3', number: '1' }) })).toBeTruthy();
    fireEvent.touchStart(image, { touches: [swipeStart], targetTouches: [swipeStart], changedTouches: [swipeStart] });
    fireEvent.touchEnd(image, { touches: [], targetTouches: [], changedTouches: [{ clientX: 80, clientY: 300 }] });
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 3', number: '2' }) })).toBeTruthy();
    fireEvent.keyDown(preview, { key: 'ArrowLeft' });
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 3', number: '1' }) })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('optionImage', { label: 'Theme 3', number: '1' }) })).toBeNull());

    // The last image disables forward navigation.
    fireEvent.click(within(poll).getByRole('button', { name: t('optionImage', { label: 'Theme 2', number: '2' }) }));
    const last = await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 2', number: '2' }) });
    expect(within(last).getByText('14 / 14')).toBeTruthy();
    expect(within(last).getByRole('button', { name: tUi('nextImage') })).toHaveProperty('disabled', true);
    fireEvent.click(within(last).getByRole('button', { name: tUi('previousImage') }));
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 2', number: '1' }) })).toBeTruthy();
  });

  it('keeps option images visible and enlargeable when voting has ended', async () => {
    server.seed(themeVote({ closesAt: localNow() - 60_000 }));
    render(<Center />);
    await openDetail(/Next illustration theme/);
    const poll = screen.getByRole('region', { name: 'Choose the next illustration theme' });
    expect(within(poll).getByRole('radio', { name: 'Theme 4' })).toHaveProperty('disabled', true);
    expect(within(poll).getAllByRole('img', { name: /^Theme 4, image / })).toHaveLength(5);
    expect(within(poll).queryByRole('button', { name: t('submit') })).toBeNull();
    fireEvent.click(within(poll).getByRole('button', { name: t('optionImage', { label: 'Theme 4', number: '5' }) }));
    expect(await screen.findByRole('dialog', { name: t('optionImage', { label: 'Theme 4', number: '5' }) })).toBeTruthy();
  });

  it('keeps voting open by the server clock when this device runs ahead of it', async () => {
    const hour = 3_600_000;
    server.clockSkew = -hour;
    const now = localNow();
    server.seed(details({ title: 'Still open', closesAt: now - hour / 2 }), { publishedAt: now - 3 * hour / 2 });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const entry = await screen.findByRole('button', { name: /^Still open/ });
    expect(within(entry).getByRole('progressbar', { name: t('votingProgress') }).getAttribute('aria-valuenow')).toBe('50');
    fireEvent.click(entry);
    expect(await screen.findByRole('radio', { name: 'Forest' })).toHaveProperty('disabled', false);
  });

  it('shows voting progress for read and unread open polls, and omits it once closed', async () => {
    const now = localNow();
    const hour = 3_600_000;
    server
      .seed(details({ id: notificationIdFixture(1), title: 'Read vote', closesAt: now + hour }), { publishedAt: now - hour, readStage: 1 })
      .seed(details({ id: notificationIdFixture(2), title: 'Unread vote', closesAt: now + hour }), { publishedAt: now - hour })
      .seed(details({ id: notificationIdFixture(3), title: 'Closed vote', closesAt: now }), { publishedAt: now - hour });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    for (const [title, state] of [['Read vote', 'Read'], ['Unread vote', 'Unread']]) {
      const entry = await screen.findByRole('button', { name: new RegExp(`^${title}.*${state}`) });
      expect(within(entry).getByRole('progressbar', { name: t('votingProgress') }).getAttribute('aria-valuenow')).toBe('50');
    }
    expect(within(screen.getByRole('button', { name: /^Closed vote/ })).queryByRole('progressbar')).toBeNull();
  });

  it('loads the next page when the list end scrolls into view and marks an exhausted list', async () => {
    const now = localNow();
    server.windowSize = 1;
    server
      .seed(plainNotice({ id: notificationIdFixture(1), title: 'Newest notice' }), { publishedAt: now - 1_000 })
      .seed(plainNotice({ id: notificationIdFixture(2), title: 'Older notice' }), { publishedAt: now - 2_000 });
    const pageOne = server.hold('page');
    const observers: Array<{ callback(entries: Array<{ isIntersecting: boolean }>): void }> = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) { observers.push({ callback }); }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('button', { name: t('loadMore') });
    // Reaching the footer fetches the next page without a click.
    await act(async () => { observers.at(-1)?.callback([{ isIntersecting: true }]); });
    const loadingButton = await screen.findByRole('button', { name: t('loading') });
    expect(loadingButton).toHaveProperty('disabled', true);
    await waitFor(() => expect(pageOne.request).toBeDefined());
    pageOne.release();
    await screen.findByRole('button', { name: /^Older notice/ });
    // Both pages are in: the footer becomes the end-of-list note.
    expect(await screen.findByText(t('allCaughtUp'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('loadMore') })).toBeNull();
    expect(server.requestsOf('page')).toHaveLength(1);
  });

  it('keeps pagination available when every notification in the window is dismissed', async () => {
    server.windowSize = 1;
    server
      .seed(details(), { dismissed: true, readStage: 1 })
      .seed(plainNotice({ id: notificationIdFixture(2), title: 'Older visible notice' }), { publishedAt: 1 });
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: t('notifications') }));
    const loadMore = await screen.findByRole('button', { name: t('loadMore') });
    expect(screen.queryByText(t('empty'))).toBeNull();
    expect(screen.queryByText(t('allCaughtUp'))).toBeNull();
    fireEvent.click(loadMore);
    expect(await screen.findByRole('button', { name: /^Older visible notice/ })).toBeTruthy();
    expect(await screen.findByText(t('allCaughtUp'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('loadMore') })).toBeNull();
  });

  it('shows a centered alert with a retry action when the list fails, then recovers', async () => {
    server.seed(details());
    server.handshakes.feed = 'fail';
    server.handshakes.user = 'fail';
    server.ticketReply = 'network-error';
    render(<Center />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('connectionFailed'))).toBeTruthy();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(within(alert).getByRole('button', { name: t('copyDiagnostics') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Stage: transport')));
    expect(writeText.mock.calls[0]?.[0]).toContain('Operation: notifications_read_list');
    const retry = within(alert).getByRole('button', { name: t('retry') });
    server.handshakes.feed = 'accept';
    server.handshakes.user = 'accept';
    fireEvent.click(retry);
    await screen.findByRole('button', { name: /^Weekly vote/ });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Notification failure diagnostics', () => {
  const browserId = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
  const serverId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

  afterEach(() => {
    // Unmount first: the switch follows the stored preference.
    cleanup();
    writeErrorReportingPreference(false);
  });

  it('copies a failed list read under the app’s diagnostic ID', async () => {
    // One failing socket is enough for a failed list, and gives it one failure to show.
    server.handshakes.feed = 'fail';
    server.ticketReply = 'network-error';
    const { reporting } = createFakeReporting([browserId]);
    render(<Center reporting={reporting} />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));

    const lines = await copyReport(await screen.findByRole('alert'));

    expect(lines).toEqual(expect.arrayContaining([
      `Diagnostic ID: ${browserId}`,
      'App: test-app',
      'Time (UTC): 2026-12-08T09:30:00Z',
      'Operation: notifications_read_list',
      'Stage: transport',
      'Code: UNAVAILABLE',
    ]));
  });

  /** Opens the center on a notice whose detail read fails with `code`, under the server's `failureId` if given. */
  async function failedDetail(code: 'UNAVAILABLE' | 'NOT_FOUND', reporting: NotificationFailureReporting, failureId?: string) {
    server.seed(plainNotice({ title: 'Maintenance notice' }));
    server.onRequest('detail', () => fakeReply.error(code, failureId));
    render(<DiagnosticsUploadAvailability available><Center reporting={reporting} /></DiagnosticsUploadAvailability>);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Maintenance notice/ }));
    return screen.findByRole('alert');
  }

  it('sends an unexpected failure under the diagnostic ID its report shows once diagnostics are on', async () => {
    const { reporting, sent } = createFakeReporting([browserId]);
    const alert = await failedDetail('UNAVAILABLE', reporting);

    fireEvent.click(within(alert).getByRole('switch'));

    await waitFor(() => expect(sent).toEqual([browserId]));
    expect(await copyReport(alert)).toContain(`Diagnostic ID: ${browserId}`);
  });

  it.each([
    { failure: 'an expected rejection', code: 'NOT_FOUND', status: 404 },
    { failure: 'a failure the server recorded', code: 'UNAVAILABLE', status: 503 },
  ] as const)('keeps $failure copy-only, even with diagnostics already on', async ({ code, status }) => {
    writeErrorReportingPreference(true);
    const { reporting, sent } = createFakeReporting([browserId]);
    const alert = await failedDetail(code, reporting, serverId);

    expect(within(alert).queryByRole('switch')).toBeNull();
    expect(await copyReport(alert)).toContain(`HTTP status: ${status}`);
    expect(sent).toEqual([]);
  });

  it.each([
    { reason: 'the deployment cannot send diagnostics', available: false, withReporting: true },
    { reason: 'the app passes no reporting', available: true, withReporting: false },
  ])('offers only the copy when $reason', async ({ available, withReporting }) => {
    failConnections();
    const { reporting } = createFakeReporting([browserId]);
    render(<DiagnosticsUploadAvailability available={available}>
      <Center reporting={withReporting ? reporting : undefined} />
    </DiagnosticsUploadAvailability>);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const alert = await screen.findByRole('alert');

    expect(within(alert).queryByRole('switch')).toBeNull();
    expect(within(alert).getByRole('button', { name: t('copyDiagnostics') })).toBeTruthy();
  });

  it('lists the notification server’s failure ID beside a different browser reference', async () => {
    server.seed(plainNotice({ title: 'Maintenance notice' }));
    server.onRequest('detail', () => fakeReply.error('NOT_FOUND', serverId));
    const { reporting } = createFakeReporting([browserId]);
    render(<Center reporting={reporting} />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Maintenance notice/ }));

    const lines = await copyReport(await screen.findByRole('alert'));

    expect(lines).toEqual(expect.arrayContaining([
      `Diagnostic ID: ${browserId}`,
      `Server diagnostic ID: ${serverId}`,
      'Operation: notifications_read_detail',
      'Stage: rejected',
      'HTTP status: 404',
    ]));
  });
});
