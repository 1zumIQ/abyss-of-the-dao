/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
  DAOYUAN_WIKI_LEGAL_VERSION,
  EXTERNAL_AUTH_HOST_SOURCE,
  decodeDiscordAuthStartRequest,
  decodeEmbedCookieProbeRequest,
  decodeExternalAuthOpenRequest,
  encodeAuthSessionBroadcast,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthHostCapability,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockedFunction,
} from 'vitest';

import { WorkshopHeader } from './WorkshopHeader';
import { WorkshopHeaderActions } from './WorkshopHeaderActions';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function acceptLegalConsent(): void {
  fireEvent.click(screen.getByRole('checkbox', { name: '我已阅读并同意' }));
}

type BroadcastMessageListener = (event: MessageEvent<unknown>) => void;

class TestBroadcastChannel {
  static instances: TestBroadcastChannel[] = [];

  readonly name: string;
  readonly listeners = new Set<BroadcastMessageListener>();
  readonly postedMessages: unknown[] = [];

  constructor(name: string) {
    this.name = name;
    TestBroadcastChannel.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (type === 'message' && typeof listener === 'function') {
      this.listeners.add(listener as BroadcastMessageListener);
    }
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (type === 'message' && typeof listener === 'function') {
      this.listeners.delete(listener as BroadcastMessageListener);
    }
  }

  postMessage(message: unknown): void {
    this.postedMessages.push(message);
  }

  close(): void {
    this.listeners.clear();
  }

  dispatch(data: unknown): void {
    const event = new MessageEvent('message', { data });
    for (const listener of this.listeners) listener(event);
  }
}

function sessionResponse(data: unknown): Response {
  return new Response(JSON.stringify({ schemaVersion: 2, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function probeResponse(data: Parameters<typeof encodeEmbedCookieProbeResponse>[0]): Response {
  return new Response(JSON.stringify(encodeEmbedCookieProbeResponse(data)), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function captureSubmittedStarts() {
  const requests: Array<NonNullable<ReturnType<typeof decodeDiscordAuthStartRequest>>> = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.method).toBe('post');
    expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
    expect(this.target).toBe('_blank');
    const request = decodeDiscordAuthStartRequest(JSON.parse(String(new FormData(this).get('request'))));
    if (!request) throw new Error('Expected a current Discord start form');
    requests.push(request);
  });
  return requests;
}

const EXTERNAL_ATTEMPT_ID = 'a'.repeat(32);
const EXTERNAL_BRIDGE_ID = 'b'.repeat(32);

function externalStartUrl() {
  return `${window.location.origin}/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fworkshop%2Fconfigurations&attemptId=${EXTERNAL_ATTEMPT_ID}`;
}

function externalAttemptResponse() {
  return Response.json(encodeExternalAuthAttemptCreateResponse({
    attemptId: EXTERNAL_ATTEMPT_ID,
    pollSecret: 's'.repeat(43),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    startUrl: externalStartUrl(),
  }), { status: 201 });
}

function advertiseExternalHost() {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      data: encodeExternalAuthHostCapability({
        source: EXTERNAL_AUTH_HOST_SOURCE,
        type: 'external-auth-capability',
        bridgeId: EXTERNAL_BRIDGE_ID,
      }),
      source: window.parent,
      origin: 'tauri://localhost',
    }));
  });
}

function embedWindow(): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: vi.fn() },
  });
}

function getBroadcastChannel(name: string): TestBroadcastChannel {
  const channel = TestBroadcastChannel.instances.find((candidate) => candidate.name === name);
  if (!channel) throw new Error(`Missing BroadcastChannel ${name}`);
  return channel;
}

function renderHeader(brandAccessory?: ReactNode) {
  return render(
    <WorkshopBrowserAuthProvider>
      <WorkshopHeader brandAccessory={brandAccessory} />
    </WorkshopBrowserAuthProvider>,
  );
}

function renderWorkshopShell() {
  return render(
    <WorkshopBrowserAuthProvider>
      <WorkshopHeader />
      <WorkshopMobileShell />
    </WorkshopBrowserAuthProvider>,
  );
}

describe('WorkshopHeader', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/configurations');
    window.history.replaceState(null, '', '/workshop/configurations');
    TestBroadcastChannel.instances = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    vi.unstubAllGlobals();
  });

  it('presents the configuration route as a local preview on desktop and mobile', async () => {
    await act(async () => {
      renderHeader();
    });

    expect(screen.getByRole('link', { name: '道渊工坊' }))
      .toHaveAttribute('href', '/workshop');
    expect(screen.getByRole('link', { name: '道渊工坊' }))
      .toHaveAttribute('data-prefetch', 'false');
    expect(screen.queryByText('道')).not.toBeInTheDocument();
    expect(screen.queryByText('DaoYuan Workshop')).not.toBeInTheDocument();

    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const desktopPreviewLink = within(desktopNavigation).getByRole('link', {
      name: '本地预览',
    });
    const desktopGovernanceLink = within(desktopNavigation).getByRole('link', {
      name: '管理中心',
    });

    expect(desktopPreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(desktopPreviewLink).toHaveAttribute('aria-current', 'page');
    expect(desktopPreviewLink).toHaveAttribute('data-prefetch', 'false');
    expect(desktopGovernanceLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(desktopGovernanceLink).toHaveAttribute('data-prefetch', 'false');
    expect(desktopGovernanceLink).not.toHaveAttribute('target');
    expect(desktopGovernanceLink).not.toHaveAttribute('rel');
    expect(desktopGovernanceLink).not.toHaveAttribute('aria-current');
    expect(within(desktopNavigation).queryByText('我的配置')).not.toBeInTheDocument();
    expect(Array.from(desktopNavigation.children).map(
      (item) => item.getAttribute('aria-label') ?? item.textContent?.trim(),
    )).toEqual([
      '公开目录',
      '本地预览',
      '创作中心',
      '管理中心',
      '设置',
      '返回道渊 WIKI',
      '切换亮色与暗色主题',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));

    const mobileDialog = await screen.findByRole('dialog');

    expect(mobileDialog)
      .toHaveAccessibleDescription('浏览、发布和管理《道渊》的官方 DLC 与社区 MOD。');
    expect(within(mobileDialog).getByText('浏览、发布和管理《道渊》的官方 DLC 与社区 MOD。'))
      .toBeVisible();
    const mobileNavigation = await screen.findByRole('navigation', {
      name: '道渊工坊移动端导航',
    });
    const mobilePreviewLink = within(mobileNavigation).getByRole('link', {
      name: '本地预览',
    });
    const mobileGovernanceLink = within(mobileNavigation).getByRole('link', {
      name: '管理中心',
    });

    expect(mobilePreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(mobilePreviewLink).toHaveAttribute('aria-current', 'page');
    expect(mobileGovernanceLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(mobileGovernanceLink).toHaveAttribute('data-prefetch', 'false');
    expect(mobileGovernanceLink).not.toHaveAttribute('target');
    expect(mobileGovernanceLink).not.toHaveAttribute('rel');
    expect(within(mobileNavigation).getByRole('link', { name: '返回道渊 WIKI' }))
      .toHaveAttribute('href', '/');
    expect(within(mobileNavigation).queryByText('我的配置')).not.toBeInTheDocument();

    fireEvent.click(within(mobileDialog).getByRole('button', {
      name: '关闭导航菜单',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('prefetches the full navigation target only while it has intent', () => {
    renderHeader();

    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const previewLink = within(desktopNavigation).getByRole('link', {
      name: '本地预览',
    });
    const dashboardLink = within(desktopNavigation).getByRole('link', {
      name: '创作中心',
    });
    const governanceLink = within(desktopNavigation).getByRole('link', {
      name: '管理中心',
    });

    expect(previewLink).toHaveAttribute('data-prefetch', 'false');
    expect(dashboardLink).toHaveAttribute('data-prefetch', 'false');
    expect(governanceLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'true');
    expect(governanceLink).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseLeave(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(dashboardLink);
    fireEvent.focus(dashboardLink);
    fireEvent.touchStart(dashboardLink);
    expect(dashboardLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.focus(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'true');
    fireEvent.blur(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.touchStart(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'true');
    fireEvent.touchEnd(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(previewLink);
    expect(previewLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(governanceLink);
    fireEvent.focus(governanceLink);
    fireEvent.touchStart(governanceLink);
    expect(governanceLink).toHaveAttribute('data-prefetch', 'false');
  });

  it('hides the Wiki exit from desktop and mobile navigation inside Tavern', async () => {
    embedWindow();
    renderHeader();

    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const desktopGovernanceLink = within(desktopNavigation).getByRole('link', {
      name: '管理中心（在新窗口打开）',
    });
    expect(desktopGovernanceLink).toHaveAttribute('target', '_blank');
    expect(desktopGovernanceLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(desktopGovernanceLink).toHaveAttribute('data-prefetch', 'false');
    expect(within(desktopNavigation).queryByRole('link', { name: '返回道渊 WIKI' }))
      .not.toBeInTheDocument();
    expect(within(desktopNavigation).getByRole('button', { name: '设置' }))
      .toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));
    const mobileNavigation = await screen.findByRole('navigation', {
      name: '道渊工坊移动端导航',
    });
    const mobileGovernanceLink = within(mobileNavigation).getByRole('link', {
      name: '管理中心（在新窗口打开）',
    });
    expect(mobileGovernanceLink).toHaveAttribute('target', '_blank');
    expect(mobileGovernanceLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(mobileGovernanceLink).toHaveAttribute('data-prefetch', 'false');
    expect(within(mobileNavigation).queryByRole('link', { name: '返回道渊 WIKI' }))
      .not.toBeInTheDocument();
    expect(within(mobileNavigation).getByRole('button', { name: '设置' }))
      .toBeInTheDocument();
  });

  it('presents the authoring center as navigation instead of a duplicate CTA on its routes', () => {
    mockUsePathname.mockReturnValue('/workshop/dashboard');

    renderHeader();

    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const creatorLink = within(desktopNavigation).getByRole('link', {
      name: '创作中心',
    });

    expect(creatorLink).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: '创作中心' })).toHaveLength(1);
  });

  it('marks the Workshop governance entry active across administration routes', () => {
    mockUsePathname.mockReturnValue('/workshop/admin/publishers');

    renderHeader();

    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const governanceLink = within(desktopNavigation).getByRole('link', {
      name: '管理中心',
    });

    expect(governanceLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(governanceLink).toHaveAttribute('aria-current', 'page');
    expect(governanceLink).not.toHaveAttribute('target');
    expect(governanceLink).not.toHaveAttribute('rel');
  });

  it('focuses a real dialog action and restores the desktop settings opener', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(sessionResponse({ authenticated: false })),
    );
    await act(async () => {
      renderHeader();
    });
    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    const settingsButton = within(desktopNavigation).getByRole('button', {
      name: '设置',
    });

    fireEvent.click(settingsButton);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: '账户' })).not.toBeInTheDocument();
    await waitFor(() => {
      const realActions = [
        within(dialog).getByRole('button', { name: '关闭' }),
        ...within(dialog).queryAllByRole('button', { name: '使用 Discord 登录' }),
      ];
      expect(realActions).toContain(document.activeElement);
    });

    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });

    await waitFor(() => expect(settingsButton).toHaveFocus());

    fireEvent.click(settingsButton);
    const reopenedDialog = await screen.findByRole('dialog');
    fireEvent.click(within(reopenedDialog).getByRole('button', { name: '关闭' }));

    await waitFor(() => expect(settingsButton).toHaveFocus());
  });

  it('restores focus to the real mobile menu trigger after either close path', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(sessionResponse({ authenticated: false })),
    );
    await act(async () => {
      renderWorkshopShell();
    });
    const menuTrigger = screen.getByRole('button', {
      name: '打开筛选与设置菜单',
    });

    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    let menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '账户设置' }));

    let dialog = await screen.findByRole('dialog');
    expect(screen.queryByRole('menuitem', { name: '账户设置' })).not.toBeInTheDocument();
    await waitFor(() => {
      const realActions = [
        within(dialog).getByRole('button', { name: '关闭' }),
        ...within(dialog).queryAllByRole('button', { name: '使用 Discord 登录' }),
      ];
      expect(realActions).toContain(document.activeElement);
    });
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(menuTrigger).toHaveFocus());

    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '账户设置' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));

    await waitFor(() => expect(menuTrigger).toHaveFocus());
  });

  it('opens shared account settings from the mobile sidebar and preserves the return target', async () => {
    window.history.replaceState(
      null,
      '',
      '/workshop/configurations?entry=entry-1#details',
    );
    const requests = captureSubmittedStarts();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/session') return sessionResponse({ authenticated: false });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      renderHeader();
    });

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));
    const navigation = await screen.findByRole('navigation', {
      name: '道渊工坊移动端导航',
    });
    fireEvent.click(within(navigation).getByRole('button', { name: '设置' }));

    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(await screen.findByText('登录 Discord 后即可创建 MOD、编辑草稿并跟踪审核与发布进度。'))
      .toBeInTheDocument();
    expect(screen.getByText(
      '当前登录只向 Discord 申请账户标识、昵称和头像；历史授权附带的邮箱与服务器列表不会使用或保存。',
    )).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '《协议与声明》' }))
      .toHaveAttribute('href', '/legal/disclaimer');
    expect(screen.queryByRole('link', { name: '《道渊 WIKI 用户协议》' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '《道渊WIKI 隐私政策》' }))
      .not.toBeInTheDocument();
    acceptLegalConsent();
    fireEvent.click(screen.getByRole('button', { name: '使用 Discord 登录' }));
    expect(requests).toEqual([expect.objectContaining({
      surface: 'settings',
      mode: 'popup',
      returnTo: '/workshop/configurations?entry=entry-1#details',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })]);
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      credentials: 'include',
      cache: 'no-store',
    }));
  });

  it('loads the connected account and logs out through the Wiki-owned route', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(sessionResponse({
        authenticated: true,
        profile: {
          username: 'dao_user',
          displayName: '道友',
          avatarUrl: null,
        },
        sessionKey: 'a'.repeat(24),
        expiresAt: '2026-08-14T00:00:00.000Z',
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      renderHeader();
    });
    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    fireEvent.click(within(desktopNavigation).getByRole('button', { name: '设置' }));

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.getByText('@dao_user')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '使用 Discord 登录' }))
      .toBeInTheDocument());
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/auth/logout', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }));
  });

  it('refreshes an open dialog for current and legacy cross-tab session changes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(sessionResponse({ authenticated: false }))
      .mockResolvedValueOnce(sessionResponse({ authenticated: false }))
      .mockResolvedValueOnce(sessionResponse({
        authenticated: true,
        profile: {
          username: 'dao_user',
          displayName: '道友',
          avatarUrl: null,
        },
        sessionKey: 'a'.repeat(24),
        expiresAt: '2026-08-14T00:00:00.000Z',
      }))
      .mockResolvedValueOnce(sessionResponse({ authenticated: false }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('BroadcastChannel', TestBroadcastChannel);

    await act(async () => {
      renderHeader();
    });
    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    fireEvent.click(within(desktopNavigation).getByRole('button', { name: '设置' }));
    expect(await screen.findByRole('button', { name: '使用 Discord 登录' })).toBeInTheDocument();

    await act(async () => {
      getBroadcastChannel(AUTH_SESSION_CHANNEL_NAME).dispatch(encodeAuthSessionBroadcast());
    });
    expect(await screen.findByText('道友')).toBeInTheDocument();

    await act(async () => {
      getBroadcastChannel(LEGACY_AUTH_SESSION_CHANNEL_NAME).dispatch({
        schemaVersion: 1,
        type: 'session-changed',
      });
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '使用 Discord 登录' }))
      .toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('waits for the current native Cookie probe before opening the verified external host', async () => {
    embedWindow();
    const requests = captureSubmittedStarts();
    let confirmProbe: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/auth/session') {
        return sessionResponse({ authenticated: false, reason: 'cookie-missing' });
      }
      if (String(input) === '/api/auth/embed/cookie-probe') {
        const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
        if (request?.operation === 'issue') {
          return probeResponse({ operation: 'issued', challenge: 'p'.repeat(43) });
        }
        if (request?.operation === 'confirm') {
          return new Promise<Response>((resolve) => { confirmProbe = resolve; });
        }
      }
      if (String(input) === '/api/auth/embed/external/attempt') return externalAttemptResponse();
      if (String(input) === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'pending' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => { renderHeader(); });
    advertiseExternalHost();
    const navigation = screen.getByRole('navigation', { name: '道渊工坊主导航' });
    fireEvent.click(within(navigation).getByRole('button', { name: '设置' }));
    const login = await screen.findByRole('button', { name: '使用 Discord 登录' });
    expect(login).toBeDisabled();
    acceptLegalConsent();
    fireEvent.click(login);

    await waitFor(() => expect(confirmProbe).toBeDefined());
    expect(window.parent.postMessage).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await act(async () => {
      confirmProbe?.(probeResponse({ operation: 'confirmed', cookieRoundTrip: 'available' }));
    });
    expect(await screen.findByText(/已请求系统浏览器打开 Discord/u)).toBeInTheDocument();
    const posted = vi.mocked(window.parent.postMessage).mock.calls[0];
    expect(posted?.[1]).toBe('tauri://localhost');
    expect(decodeExternalAuthOpenRequest(posted?.[0])).toMatchObject({
      bridgeId: EXTERNAL_BRIDGE_ID,
      href: externalStartUrl(),
    });
    expect(requests).toHaveLength(0);
  });

  it('rechecks native Cookie availability with fresh consent after a failed host login attempt', async () => {
    embedWindow();
    const requests = captureSubmittedStarts();
    let cookieAvailable = false;
    let confirmedProbes = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/auth/session') {
        return sessionResponse({ authenticated: false, reason: 'cookie-missing' });
      }
      if (String(input) === '/api/auth/embed/cookie-probe') {
        const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
        if (request?.operation === 'issue') {
          return probeResponse({ operation: 'issued', challenge: 'u'.repeat(43) });
        }
        if (request?.operation === 'confirm') {
          confirmedProbes += 1;
          return probeResponse({
            operation: 'confirmed',
            cookieRoundTrip: cookieAvailable ? 'available' : 'unavailable',
          });
        }
      }
      if (String(input) === '/api/auth/embed/external/attempt') return externalAttemptResponse();
      if (String(input) === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'pending' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => { renderHeader(); });
    advertiseExternalHost();
    const navigation = screen.getByRole('navigation', { name: '道渊工坊主导航' });
    fireEvent.click(within(navigation).getByRole('button', { name: '设置' }));
    const login = await screen.findByRole('button', { name: '使用 Discord 登录' });
    acceptLegalConsent();
    fireEvent.click(login);

    expect(await screen.findByRole('alert')).toHaveTextContent('当前酒馆环境无法保存 Workshop 登录状态');
    expect(screen.queryByRole('link', {
      name: /在浏览器中继续使用 Workshop|在顶层打开当前 Workshop 页面/,
    })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Workshop 页面地址' })).not.toBeInTheDocument();
    expect(window.parent.postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(confirmedProbes).toBe(1);

    cookieAvailable = true;
    acceptLegalConsent();
    fireEvent.click(screen.getByRole('button', { name: '使用 Discord 登录' }));
    expect(await screen.findByText(/已请求系统浏览器打开 Discord/u)).toBeInTheDocument();
    expect(confirmedProbes).toBe(2);
    expect(decodeExternalAuthOpenRequest(vi.mocked(window.parent.postMessage).mock.calls[0]?.[0]))
      .toMatchObject({ href: externalStartUrl() });
    expect(requests).toHaveLength(0);
  });

  it('keeps the Tavern badge next to the brand and projects close to the right-side navigation', () => {
    const initial = renderHeader();
    expect(screen.queryByText('Tavern 已连接')).not.toBeInTheDocument();
    initial.unmount();

    renderHeader((
      <>
        <WorkshopHeaderActions>
          <button type="button" aria-label="关闭 Workshop">X</button>
        </WorkshopHeaderActions>
        <span
          className="c-workshop-header__connection"
          data-state="ready"
        >
          Tavern 已连接
        </span>
      </>
    ));
    const desktopNavigation = screen.getByRole('navigation', {
      name: '道渊工坊主导航',
    });
    expect(within(desktopNavigation).getByRole('button', {
      name: '关闭 Workshop',
    })).toBeInTheDocument();
    expect(within(desktopNavigation).queryByText('Tavern 已连接'))
      .not.toBeInTheDocument();
    const badge = screen.getByText('Tavern 已连接');
    expect(badge.closest('.c-workshop-header__connection'))
      .toHaveAttribute('data-state', 'ready');
  });
});
