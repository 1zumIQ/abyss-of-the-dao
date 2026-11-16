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
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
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

import { workshopShellTestNavigation } from './__fixtures__/navigation';
import { Header } from './Header';
import { HeaderActions } from './HeaderActions';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import { resolveEmbedMode } from './use-embed-mode';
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
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function acceptLegalConsent(): void {
  fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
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

function externalAuthOpenCalls() {
  return vi.mocked(window.parent.postMessage).mock.calls.filter(([message]) => (
    decodeExternalAuthOpenRequest(message) !== null
  ));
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

function currentNavigation() {
  return workshopShellTestNavigation(mockUsePathname() ?? '/workshop', resolveEmbedMode());
}

function renderHeader(brandAccessory?: ReactNode) {
  return render(
    <WorkshopBrowserAuthProvider>
      <Header reportingAvailable={false} navigation={currentNavigation()} brandAccessory={brandAccessory} />
    </WorkshopBrowserAuthProvider>,
  );
}

function renderWorkshopShell() {
  return render(
    <WorkshopBrowserAuthProvider>
      <Header reportingAvailable={false} navigation={currentNavigation()} />
      <WorkshopMobileShell navigation={currentNavigation()} />
    </WorkshopBrowserAuthProvider>,
  );
}

async function openDesktopNavigation() {
  const existing = screen.queryByRole('navigation', { name: "DaoYuan Workshop main navigation" });
  if (existing) return existing;
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Switch section:/i }));
  });
  return screen.getByRole('navigation', { name: "DaoYuan Workshop main navigation" });
}

async function closeDesktopNavigation() {
  const trigger = screen.getByRole('button', { name: /^Switch section:/i });
  if (trigger.getAttribute('aria-expanded') === 'true') {
    await act(async () => { fireEvent.click(trigger); });
  }
}

describe('Header', () => {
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

  it('fills the empty leading slot with Home, except where the directory sidebar toggle stands', () => {
    const navigation = currentNavigation();
    const { rerender } = render(
      <WorkshopBrowserAuthProvider>
        <Header reportingAvailable={false} navigation={navigation} />
      </WorkshopBrowserAuthProvider>,
    );
    const home = screen.getByRole('link', { name: 'Back to Workshop home' });
    expect(home).toHaveAttribute('href', navigation.home);
    expect(home).toHaveClass('c-back-button', 'c-workshop-header__home');

    rerender(
      <WorkshopBrowserAuthProvider>
        <Header reportingAvailable={false} navigation={navigation}
          sidebar={{ expanded: false, controls: 'configuration-browse-sidebar', label: 'Toggle browse sidebar', onToggle: () => undefined }} />
      </WorkshopBrowserAuthProvider>,
    );
    expect(screen.queryByRole('link', { name: 'Back to Workshop home' })).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Toggle browse sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'configuration-browse-sidebar');
  });

  it('presents the configuration route as a local preview on desktop and mobile', async () => {
    await act(async () => {
      renderHeader();
    });

    expect(screen.getByRole('link', { name: /DaoYuan\s*Workshop/ }))
      .toHaveAttribute('href', '/workshop');

    const desktopNavigation = await openDesktopNavigation();
    const desktopPreviewLink = within(desktopNavigation).getByRole('link', {
      name: "Local preview",
    });
    const desktopGovernanceLink = within(desktopNavigation).getByRole('link', {
      name: "Administration",
    });

    expect(desktopPreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(desktopPreviewLink).toHaveAttribute('aria-current', 'page');
    expect(desktopGovernanceLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(desktopGovernanceLink).not.toHaveAttribute('target');
    expect(desktopGovernanceLink).not.toHaveAttribute('rel');
    expect(desktopGovernanceLink).not.toHaveAttribute('aria-current');
    expect(within(desktopNavigation).queryByRole('link', { name: "Back to Wiki" })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Back to Wiki" })).toHaveAttribute('href', '/');
    await closeDesktopNavigation();
    fireEvent.click(screen.getByRole('button', { name: "Open navigation menu" }));

    const mobileDialog = await screen.findByRole('dialog');

    expect(mobileDialog)
      .toHaveAccessibleDescription(/MODs and DLC/u);
    const mobileNavigation = await screen.findByRole('navigation', {
      name: "DaoYuan Workshop mobile navigation",
    });
    const mobilePreviewLink = within(mobileNavigation).getByRole('link', {
      name: "Local preview",
    });
    const mobileGovernanceLink = within(mobileNavigation).getByRole('link', {
      name: "Administration",
    });

    expect(mobilePreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(mobilePreviewLink).toHaveAttribute('aria-current', 'page');
    expect(mobileGovernanceLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(mobileGovernanceLink).not.toHaveAttribute('target');
    expect(mobileGovernanceLink).not.toHaveAttribute('rel');
    expect(within(mobileNavigation).getByRole('link', { name: "Back to Wiki" }))
      .toHaveAttribute('href', '/');

    fireEvent.click(within(mobileDialog).getByRole('button', {
      name: "Close navigation menu",
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('updates desktop and mobile branding when the language changes', async () => {
    render(
      <LocaleProvider>
        <WorkshopBrowserAuthProvider>
          <Header reportingAvailable={false} navigation={currentNavigation()} />
          <WorkshopMobileShell navigation={currentNavigation()} />
        </WorkshopBrowserAuthProvider>
      </LocaleProvider>,
    );

    expect(screen.getByRole('link', { name: /DaoYuan\s*Workshop/ }))
      .toHaveAttribute('href', '/workshop');
    expect(screen.getByRole('heading', { name: /DaoYuan Workshop/ }))
      .toBeInTheDocument();

    try {
      await act(async () => { setClientLocale('zh'); });
      expect(screen.getByRole('link', { name: /道渊\s*工坊/ }))
        .toHaveAttribute('href', '/workshop');
      expect(screen.getByRole('heading', { name: /道渊工坊/ })).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: '道渊工坊标签导航' }))
        .toBeInTheDocument();
      expect(screen.getByRole('link', { name: '返回 WIKI' })).toHaveAttribute('href', '/');
    } finally {
      await act(async () => { setClientLocale('en'); });
    }
  });

  it('hides the Wiki exit from desktop and mobile navigation inside Tavern', async () => {
    embedWindow();
    renderHeader();

    const desktopNavigation = await openDesktopNavigation();
    const desktopGovernanceLink = within(desktopNavigation).getByRole('link', {
      name: "Administration(opens in a new window)",
    });
    expect(desktopGovernanceLink).toHaveAttribute('target', '_blank');
    expect(desktopGovernanceLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(desktopNavigation).queryByRole('link', { name: "Back to Wiki" }))
      .not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Settings" }))
      .toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: "Language" })).not.toBeInTheDocument();

    await closeDesktopNavigation();
    fireEvent.click(screen.getByRole('button', { name: "Open navigation menu" }));
    const mobileNavigation = await screen.findByRole('navigation', {
      name: "DaoYuan Workshop mobile navigation",
    });
    const mobileGovernanceLink = within(mobileNavigation).getByRole('link', {
      name: "Administration(opens in a new window)",
    });
    expect(mobileGovernanceLink).toHaveAttribute('target', '_blank');
    expect(mobileGovernanceLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(mobileNavigation).queryByRole('link', { name: "Back to Wiki" }))
      .not.toBeInTheDocument();
    expect(within(mobileNavigation).getByRole('button', { name: "Settings" }))
      .toBeInTheDocument();
  });

  it('presents the authoring center as navigation instead of a duplicate CTA on its routes', async () => {
    mockUsePathname.mockReturnValue('/workshop/dashboard');

    renderHeader();

    const desktopNavigation = await openDesktopNavigation();
    const creatorLink = within(desktopNavigation).getByRole('link', {
      name: "Creation center",
    });

    expect(creatorLink).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: "Creation center" })).toHaveLength(1);
  });

  it('marks the Workshop governance entry active across administration routes', async () => {
    mockUsePathname.mockReturnValue('/workshop/admin/publishers');

    renderHeader();

    const desktopNavigation = await openDesktopNavigation();
    const governanceLink = within(desktopNavigation).getByRole('link', {
      name: "Administration",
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
    const settingsButton = screen.getByRole('button', {
      name: "Settings",
    });

    fireEvent.click(settingsButton);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: "Account" })).toBeInTheDocument();
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });

    await waitFor(() => expect(settingsButton).toHaveFocus());

    fireEvent.click(settingsButton);
    const reopenedDialog = await screen.findByRole('dialog');
    fireEvent.click(within(reopenedDialog).getByRole('button', { name: "Close" }));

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
      name: "Open filters and settings",
    });

    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    let menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Account settings" }));

    let dialog = await screen.findByRole('dialog');
    expect(screen.queryByRole('menuitem', { name: "Account settings" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(menuTrigger).toHaveFocus());

    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Account settings" }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: "Close" }));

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

    await closeDesktopNavigation();
    fireEvent.click(screen.getByRole('button', { name: "Open navigation menu" }));
    const navigation = await screen.findByRole('navigation', {
      name: "DaoYuan Workshop mobile navigation",
    });
    fireEvent.click(within(navigation).getByRole('button', { name: "Settings" }));

    expect(await screen.findByRole('heading', { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Terms and notices" }))
      .toHaveAttribute('href', '/legal/disclaimer');
    acceptLegalConsent();
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    expect(requests).toEqual([expect.objectContaining({
      surface: 'settings',
      mode: 'popup',
      returnTo: '/workshop/configurations?entry=entry-1#details',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })]);
    expect(screen.getByRole('button', { name: "Authorization complete; continue" })).toBeEnabled();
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
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(sessionResponse({ authenticated: false, reason: 'cookie-missing' }));
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      renderHeader();
    });
    fireEvent.click(screen.getByRole('button', { name: "Settings" }));

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.getByText('@dao_user')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Sign out" }));

    await waitFor(() => expect(screen.getByRole('button', { name: "Sign in with Discord" }))
      .toBeInTheDocument());
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/auth/logout', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }));
  });

  it('refreshes an open dialog for current and legacy cross-tab session changes', async () => {
    let authenticated = false;
    const fetchMock = vi.fn(async () => sessionResponse(authenticated ? {
      authenticated: true,
      profile: {
        username: 'dao_user',
        displayName: '道友',
        avatarUrl: null,
      },
      sessionKey: 'a'.repeat(24),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    } : { authenticated: false }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('BroadcastChannel', TestBroadcastChannel);

    await act(async () => {
      renderHeader();
    });
    fireEvent.click(screen.getByRole('button', { name: "Settings" }));
    expect(await screen.findByRole('button', { name: "Sign in with Discord" })).toBeInTheDocument();

    await act(async () => {
      authenticated = true;
      getBroadcastChannel(AUTH_SESSION_CHANNEL_NAME).dispatch(encodeAuthSessionBroadcast());
    });
    expect(await screen.findByText('道友')).toBeInTheDocument();

    await act(async () => {
      authenticated = false;
      getBroadcastChannel(AUTH_SESSION_CHANNEL_NAME).dispatch(encodeAuthSessionBroadcast());
    });
    await waitFor(() => expect(screen.getByRole('button', { name: "Sign in with Discord" }))
      .toBeInTheDocument());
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
    fireEvent.click(screen.getByRole('button', { name: "Settings" }));
    const login = await screen.findByRole('button', { name: "Sign in with Discord" });
    expect(login).toBeDisabled();
    acceptLegalConsent();
    fireEvent.click(login);

    await waitFor(() => expect(confirmProbe).toBeDefined());
    expect(externalAuthOpenCalls()).toHaveLength(0);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await act(async () => {
      confirmProbe?.(probeResponse({ operation: 'confirmed', cookieRoundTrip: 'available' }));
    });
    expect(await screen.findByText(/return to TauriTavern/u)).toBeInTheDocument();
    const posted = externalAuthOpenCalls()[0];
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
    fireEvent.click(screen.getByRole('button', { name: "Settings" }));
    const login = await screen.findByRole('button', { name: "Sign in with Discord" });
    acceptLegalConsent();
    fireEvent.click(login);

    expect(await screen.findByRole('alert')).toHaveTextContent('can’t store sign-in securely');
    expect(screen.queryByRole('link', {
      name: /Continue in browser|Open the current Workshop page at the top level/,
    })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Workshop page URL' })).not.toBeInTheDocument();
    expect(externalAuthOpenCalls()).toHaveLength(0);
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(confirmedProbes).toBe(1);

    cookieAvailable = true;
    acceptLegalConsent();
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    expect(await screen.findByText(/return to TauriTavern/u)).toBeInTheDocument();
    expect(confirmedProbes).toBe(2);
    expect(decodeExternalAuthOpenRequest(externalAuthOpenCalls()[0]?.[0]))
      .toMatchObject({ href: externalStartUrl() });
    expect(requests).toHaveLength(0);
  });

  it('shows the Tavern connection accessory alongside its close action', async () => {
    const initial = renderHeader();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    initial.unmount();

    renderHeader((
      <>
        <HeaderActions>
          <button type="button" aria-label="Close Workshop">X</button>
        </HeaderActions>
        <span>{"Connected"}</span>
      </>
    ));
    const desktopNavigation = await openDesktopNavigation();
    expect(screen.getByRole('button', {
      name: "Close Workshop",
    })).toBeInTheDocument();
    expect(within(desktopNavigation).queryByText("Connected"))
      .not.toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
  });
});
