/** @vitest-environment jsdom */

import { accountSettingsMessages } from '@daoyuan/ui/messages';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { getAuthMessage } from '@daoyuan/auth/browser';
import {
  AUTH_SESSION_CHANNEL_NAME,
  DAOYUAN_WIKI_LEGAL_VERSION,
  EXTERNAL_AUTH_HOST_SOURCE,
  discordAuthStartRequestCodec,
  decodeEmbedCookieProbeRequest,
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthOpenRequest,
  encodeAuthSessionBroadcast,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthHostCapability,
  encodeEmbedCookieProbeResponse,
  getDaoyuanWikiLegalDocument,
  type ExternalAuthAttemptCreateRequest,
} from '@daoyuan/auth/contracts';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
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
import { messages } from './messages';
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

const t = (key: keyof typeof messages.en, parameters?: MessageParameters, locale: Locale = 'en') =>
  translate(messages, locale, key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const accountCopy = {
  account: accountSettingsMessages.en.account,
  settings: accountSettingsMessages.en.settings,
  signIn: translate(accountSettingsMessages, 'en', 'signIn', { provider: 'Discord' }),
  signOut: accountSettingsMessages.en.logout,
} as const;

const legalDocument = getDaoyuanWikiLegalDocument('en');

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function consentCheckbox(): HTMLElement {
  return screen.getByRole('checkbox', { name: new RegExp(legalDocument.title, 'u') });
}

function acceptLegalConsent(): void {
  fireEvent.click(consentCheckbox());
}

type BroadcastMessageListener = (event: MessageEvent<unknown>) => void;

class TestBroadcastChannel {
  static instances: TestBroadcastChannel[] = [];

  readonly name: string;
  readonly listeners = new Set<BroadcastMessageListener>();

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

  postMessage(): void {}

  close(): void {
    this.listeners.clear();
  }

  dispatch(data: unknown): void {
    const event = new MessageEvent('message', { data });
    for (const listener of this.listeners) listener(event);
  }
}

const CONNECTED_PROFILE = { username: 'dao_user', displayName: '道友', avatarUrl: null };

function sessionResponse(data: unknown): Response {
  return new Response(JSON.stringify({ schemaVersion: 2, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function connectedSession(): Response {
  return sessionResponse({
    authenticated: true,
    profile: CONNECTED_PROFILE,
    sessionKey: 'a'.repeat(24),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
}

/** An in-memory Wiki session: reads report it, logout ends it. */
function sessionServer(initiallyAuthenticated: boolean) {
  const server = {
    authenticated: initiallyAuthenticated,
    logouts: [] as RequestInit[],
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/auth/session') {
      return server.authenticated ? connectedSession() : sessionResponse({ authenticated: false });
    }
    if (String(input) === '/api/auth/logout') {
      server.logouts.push(init ?? {});
      server.authenticated = false;
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request ${String(input)}`);
  }));
  return server;
}

function probeResponse(data: Parameters<typeof encodeEmbedCookieProbeResponse>[0]): Response {
  return new Response(JSON.stringify(encodeEmbedCookieProbeResponse(data)), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function captureSubmittedStarts() {
  const requests: Array<ReturnType<typeof discordAuthStartRequestCodec.decode>['data']> = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.method).toBe('post');
    expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
    expect(this.target).toBe('_self');
    const request = discordAuthStartRequestCodec.decode(JSON.parse(String(new FormData(this).get('request')))).data;
    if (!request) throw new Error('Expected a current Discord start form');
    requests.push(request);
  });
  return requests;
}

const EXTERNAL_ATTEMPT_ID = 'a'.repeat(32);
const EXTERNAL_BRIDGE_ID = 'b'.repeat(32);

function externalStartUrl(returnTo = '/workshop/configurations') {
  const query = new URLSearchParams({ surface: 'embed', mode: 'external', returnTo, attemptId: EXTERNAL_ATTEMPT_ID });
  return `${window.location.origin}/api/auth/discord/start?${query}`;
}

function externalAttemptResponse(returnTo: string) {
  return Response.json(encodeExternalAuthAttemptCreateResponse({
    attemptId: EXTERNAL_ATTEMPT_ID,
    pollSecret: 's'.repeat(43),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    startUrl: externalStartUrl(returnTo),
  }), { status: 201 });
}

/**
 * A signed-out Wiki whose native Cookie probe answers `confirm` through
 * `confirmProbe`; the external attempt stays pending.
 */
function signedOutCookieServer(confirmProbe: () => Response | Promise<Response>) {
  const server = { confirmedProbes: 0, attempts: [] as ExternalAuthAttemptCreateRequest[] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/auth/session') {
      return sessionResponse({ authenticated: false, reason: 'cookie-missing' });
    }
    if (String(input) === '/api/auth/embed/cookie-probe') {
      const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
      if (request?.operation === 'issue') {
        return probeResponse({ operation: 'issued', challenge: 'p'.repeat(43) });
      }
      if (request?.operation === 'confirm') {
        server.confirmedProbes += 1;
        return confirmProbe();
      }
    }
    if (String(input) === '/api/auth/embed/external/attempt') {
      const attempt = decodeExternalAuthAttemptCreateRequest(JSON.parse(String(init?.body)));
      if (!attempt) throw new Error('Expected a current external attempt request');
      server.attempts.push(attempt);
      return externalAttemptResponse(attempt.returnTo);
    }
    if (String(input) === '/api/auth/embed/external/attempt/result') {
      return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'pending' }));
    }
    throw new Error(`Unexpected request ${String(input)}`);
  }));
  return server;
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

/** The trigger of the desktop section menu, named after the active section. */
function sectionMenuTrigger(): HTMLElement {
  const active = currentNavigation().items.find((item) => item.active);
  return screen.getByRole('button', {
    name: ui('switchSection', { label: active?.label ?? t('workshopheader.daoyuanWorkshop') }),
  });
}

async function openDesktopNavigation(): Promise<HTMLElement> {
  await act(async () => { fireEvent.click(sectionMenuTrigger()); });
  return screen.getByRole('navigation', { name: t('workshopheader.daoyuanWorkshopMainNavigation') });
}

async function openMobileNavigation(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: t('workshopheader.openNavigationMenu') }));
  return screen.findByRole('navigation', { name: t('workshopheader.daoyuanWorkshopMobileNavigation') });
}

const viewports = [
  { viewport: 'desktop', openNavigation: openDesktopNavigation },
  { viewport: 'mobile', openNavigation: openMobileNavigation },
] as const;

async function openSettingsDialog(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: t('workshopheader.settings') }));
  return screen.findByRole('dialog', { name: accountCopy.settings });
}

function openMobileShellMenu(trigger: HTMLElement): HTMLElement {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

describe('Header', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/configurations');
    window.history.replaceState(null, '', '/workshop/configurations');
    TestBroadcastChannel.instances = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    vi.unstubAllGlobals();
    await act(async () => { setClientLocale('en'); });
  });

  describe('leading slot', () => {
    it('links Home when no page sidebar is registered', () => {
      renderHeader();

      const home = within(screen.getByRole('banner'))
        .getByRole('link', { name: t('workshopheader.backToHome') });
      expect(home).toHaveAttribute('href', currentNavigation().home);
    });

    it('replaces Home with the registered sidebar toggle', () => {
      render(
        <WorkshopBrowserAuthProvider>
          <Header reportingAvailable={false} navigation={currentNavigation()}
            sidebar={{ expanded: false, controls: 'configuration-browse-sidebar', label: 'Toggle browse sidebar', onToggle: () => undefined }} />
        </WorkshopBrowserAuthProvider>,
      );

      expect(screen.queryByRole('link', { name: t('workshopheader.backToHome') })).not.toBeInTheDocument();
      const toggle = screen.getByRole('button', { name: 'Toggle browse sidebar' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveAttribute('aria-controls', 'configuration-browse-sidebar');
    });
  });

  describe.each(viewports)('$viewport navigation', ({ openNavigation }) => {
    it('marks the configuration route current', async () => {
      await act(async () => { renderHeader(); });
      const navigation = await openNavigation();

      const preview = within(navigation).getByRole('link', { name: 'Local preview' });
      expect(preview).toHaveAttribute('href', '/workshop/configurations');
      expect(preview).toHaveAttribute('aria-current', 'page');
      expect(within(navigation).getByRole('link', { name: 'Administration' }))
        .not.toHaveAttribute('aria-current');
    });

    it('opens Administration in the same window outside Tavern', async () => {
      await act(async () => { renderHeader(); });
      const navigation = await openNavigation();

      const governance = within(navigation).getByRole('link', { name: 'Administration' });
      expect(governance).toHaveAttribute('href', '/workshop/admin/packages');
      expect(governance).not.toHaveAttribute('target');
      expect(governance).not.toHaveAttribute('rel');
    });

    it('opens Administration in a new window and drops the Wiki exit inside Tavern', async () => {
      embedWindow();
      renderHeader();
      const navigation = await openNavigation();

      const governance = within(navigation).getByRole('link', {
        name: `Administration${t('workshopheader.opensInANewWindow')}`,
      });
      expect(governance).toHaveAttribute('target', '_blank');
      expect(governance).toHaveAttribute('rel', 'noopener noreferrer');
      expect(screen.queryByRole('link', { name: t('workshopheader.returnToDaoyuanWiki') }))
        .not.toBeInTheDocument();
    });
  });

  describe('Wiki exit', () => {
    it('sits in the header actions, outside the desktop section menu', async () => {
      await act(async () => { renderHeader(); });
      const navigation = await openDesktopNavigation();

      expect(within(navigation).queryByRole('link', { name: t('workshopheader.returnToDaoyuanWiki') }))
        .not.toBeInTheDocument();
      expect(within(screen.getByRole('banner')).getByRole('link', { name: t('workshopheader.returnToDaoyuanWiki') }))
        .toHaveAttribute('href', '/');
    });

    it('sits inside the mobile navigation menu', async () => {
      await act(async () => { renderHeader(); });
      const navigation = await openMobileNavigation();

      expect(within(navigation).getByRole('link', { name: t('workshopheader.returnToDaoyuanWiki') }))
        .toHaveAttribute('href', '/');
    });
  });

  it('describes the mobile navigation menu and closes it from its close button', async () => {
    await act(async () => { renderHeader(); });
    await openMobileNavigation();

    const dialog = screen.getByRole('dialog', { name: t('workshopheader.daoyuanWorkshop') });
    expect(dialog).toHaveAccessibleDescription(
      t('workshopheader.browsePublishAndManageOfficialDaoyuanDlcAndCommunity'),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('workshopheader.closeNavigationMenu') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps Settings in the header and the mobile menu inside Tavern', async () => {
    embedWindow();
    renderHeader();

    expect(within(screen.getByRole('banner')).getByRole('button', { name: t('workshopheader.settings') }))
      .toBeInTheDocument();
    const navigation = await openMobileNavigation();
    expect(within(navigation).getByRole('button', { name: t('workshopheader.settings') }))
      .toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('names the desktop and mobile branding in %s', async (locale) => {
    render(
      <LocaleProvider>
        <WorkshopBrowserAuthProvider>
          <Header reportingAvailable={false} navigation={currentNavigation()} />
          <WorkshopMobileShell navigation={currentNavigation()} />
        </WorkshopBrowserAuthProvider>
      </LocaleProvider>,
    );

    await act(async () => { setClientLocale(locale); });

    expect(screen.getByRole('link', {
      name: `${t('workshopheader.daoyuan', undefined, locale)}${t('workshopheader.workshop', undefined, locale)}`,
    })).toHaveAttribute('href', '/workshop');
    expect(screen.getByRole('heading', {
      level: 1,
      name: (name) => name.startsWith(t('workshopheader.daoyuanWorkshop', undefined, locale)),
    })).toBeInTheDocument();
    expect(screen.getByRole('navigation', {
      name: t('workshopmobileshell.daoyuanWorkshopTabNavigation', undefined, locale),
    })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('workshopheader.returnToDaoyuanWiki', undefined, locale) }))
      .toHaveAttribute('href', '/');
  });

  it('marks the authoring center current instead of repeating it as a shortcut', async () => {
    mockUsePathname.mockReturnValue('/workshop/dashboard');
    renderHeader();

    const navigation = await openDesktopNavigation();

    expect(within(navigation).getByRole('link', { name: 'Creation center' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: 'Creation center' })).toHaveLength(1);
  });

  it('marks the governance entry current across administration routes', async () => {
    mockUsePathname.mockReturnValue('/workshop/admin/publishers');
    renderHeader();

    const navigation = await openDesktopNavigation();

    const governance = within(navigation).getByRole('link', { name: 'Administration' });
    expect(governance).toHaveAttribute('href', '/workshop/admin/packages');
    expect(governance).toHaveAttribute('aria-current', 'page');
  });

  describe('account settings focus', () => {
    beforeEach(() => { sessionServer(false); });

    it('moves focus into the dialog it opens from the header', async () => {
      await act(async () => { renderHeader(); });

      const dialog = await openSettingsDialog();

      expect(within(dialog).getByRole('button', { name: accountCopy.account })).toBeInTheDocument();
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    });

    it.each([
      ['Escape', (dialog: HTMLElement) => { fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' }); }],
      ['the close button', (dialog: HTMLElement) => {
        fireEvent.click(within(dialog).getByRole('button', { name: ui('close') }));
      }],
    ])('returns focus to the header Settings button after closing with %s', async (_path, close) => {
      await act(async () => { renderHeader(); });
      const settingsButton = screen.getByRole('button', { name: t('workshopheader.settings') });

      const dialog = await openSettingsDialog();
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
      close(dialog);

      await waitFor(() => expect(settingsButton).toHaveFocus());
    });

    it('closes the mobile shell menu when it opens account settings', async () => {
      await act(async () => { renderWorkshopShell(); });

      const menu = openMobileShellMenu(screen.getByRole('button', { name: ui('openSettings') }));
      fireEvent.click(within(menu).getByRole('menuitem', { name: t('workshopmobileshell.accountSettings') }));

      const dialog = await screen.findByRole('dialog', { name: accountCopy.settings });
      expect(screen.queryByRole('menuitem', { name: t('workshopmobileshell.accountSettings') }))
        .not.toBeInTheDocument();
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    });

    it.each([
      ['Escape', (dialog: HTMLElement) => { fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' }); }],
      ['the close button', (dialog: HTMLElement) => {
        fireEvent.click(within(dialog).getByRole('button', { name: ui('close') }));
      }],
    ])('returns focus to the mobile menu trigger after closing with %s', async (_path, close) => {
      await act(async () => { renderWorkshopShell(); });
      const menuTrigger = screen.getByRole('button', { name: ui('openSettings') });

      const menu = openMobileShellMenu(menuTrigger);
      fireEvent.click(within(menu).getByRole('menuitem', { name: t('workshopmobileshell.accountSettings') }));
      const dialog = await screen.findByRole('dialog', { name: accountCopy.settings });
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
      close(dialog);

      await waitFor(() => expect(menuTrigger).toHaveFocus());
    });
  });

  describe('account settings from the mobile navigation', () => {
    beforeEach(() => {
      window.history.replaceState(null, '', '/workshop/configurations?entry=entry-1#details');
      sessionServer(false);
    });

    it('opens account settings with the legal document', async () => {
      await act(async () => { renderHeader(); });
      const navigation = await openMobileNavigation();

      fireEvent.click(within(navigation).getByRole('button', { name: t('workshopheader.settings') }));

      expect(await screen.findByRole('dialog', { name: accountCopy.settings })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: legalDocument.title }))
        .toHaveAttribute('href', legalDocument.href);
    });

    it('signs in beside the current page and names it as the return target', async () => {
      const requests = captureSubmittedStarts();
      const server = signedOutCookieServer(() => probeResponse({ operation: 'confirmed', cookieRoundTrip: 'available' }));
      await act(async () => { renderHeader(); });
      const navigation = await openMobileNavigation();
      fireEvent.click(within(navigation).getByRole('button', { name: t('workshopheader.settings') }));
      await screen.findByRole('dialog', { name: accountCopy.settings });

      acceptLegalConsent();
      fireEvent.click(screen.getByRole('button', { name: accountCopy.signIn }));

      expect(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }))
        .toBeEnabled();
      expect(server.attempts).toEqual([{
        returnTo: '/workshop/configurations?entry=entry-1#details',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }]);
      expect(requests).toEqual([]);
    });
  });

  describe('connected account', () => {
    it('shows the connected Discord profile', async () => {
      sessionServer(true);
      await act(async () => { renderHeader(); });

      await openSettingsDialog();

      expect(await screen.findByText(CONNECTED_PROFILE.displayName)).toBeInTheDocument();
      expect(screen.getByText(`@${CONNECTED_PROFILE.username}`)).toBeInTheDocument();
    });

    it('signs out through the Wiki-owned logout route', async () => {
      const server = sessionServer(true);
      await act(async () => { renderHeader(); });
      await openSettingsDialog();
      await screen.findByText(CONNECTED_PROFILE.displayName);

      fireEvent.click(screen.getByRole('button', { name: accountCopy.signOut }));

      expect(await screen.findByRole('button', { name: accountCopy.signIn })).toBeInTheDocument();
      expect(server.logouts).toEqual([expect.objectContaining({ method: 'POST', credentials: 'include' })]);
    });
  });

  it.each([
    { change: 'signs in', before: false, after: true },
    { change: 'signs out', before: true, after: false },
  ])('refreshes an open dialog when another tab $change', async ({ before, after }) => {
    const server = sessionServer(before);
    vi.stubGlobal('BroadcastChannel', TestBroadcastChannel);
    await act(async () => { renderHeader(); });
    await openSettingsDialog();
    await (before
      ? screen.findByText(CONNECTED_PROFILE.displayName)
      : screen.findByRole('button', { name: accountCopy.signIn }));

    await act(async () => {
      server.authenticated = after;
      getBroadcastChannel(AUTH_SESSION_CHANNEL_NAME).dispatch(encodeAuthSessionBroadcast());
    });

    if (after) {
      expect(await screen.findByText(CONNECTED_PROFILE.displayName)).toBeInTheDocument();
    } else {
      expect(await screen.findByRole('button', { name: accountCopy.signIn })).toBeInTheDocument();
    }
  });

  describe('native Cookie probe before the external host', () => {
    beforeEach(() => { embedWindow(); });

    async function startHostSignIn() {
      await act(async () => { renderHeader(); });
      advertiseExternalHost();
      await openSettingsDialog();
      const login = await screen.findByRole('button', { name: accountCopy.signIn });
      acceptLegalConsent();
      fireEvent.click(login);
    }

    it('keeps host sign-in disabled until legal consent', async () => {
      signedOutCookieServer(() => new Promise<Response>(() => undefined));
      await act(async () => { renderHeader(); });
      advertiseExternalHost();
      await openSettingsDialog();

      expect(await screen.findByRole('button', { name: accountCopy.signIn })).toBeDisabled();
    });

    it('holds the external host closed while the Cookie probe is pending', async () => {
      const probeAnswered = vi.fn(() => new Promise<Response>(() => undefined));
      signedOutCookieServer(probeAnswered);

      await startHostSignIn();

      await waitFor(() => expect(probeAnswered).toHaveBeenCalled());
      expect(externalAuthOpenCalls()).toHaveLength(0);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('opens the verified external host once the Cookie probe confirms', async () => {
      const requests = captureSubmittedStarts();
      signedOutCookieServer(() => probeResponse({ operation: 'confirmed', cookieRoundTrip: 'available' }));

      await startHostSignIn();

      expect(await screen.findByText(getAuthMessage('systemBrowserRequested'))).toBeInTheDocument();
      const [posted] = externalAuthOpenCalls();
      expect(posted?.[1]).toBe('tauri://localhost');
      expect(decodeExternalAuthOpenRequest(posted?.[0])).toMatchObject({
        bridgeId: EXTERNAL_BRIDGE_ID,
        href: externalStartUrl(),
      });
      expect(requests).toHaveLength(0);
    });

    it('refuses host sign-in and resets consent when the Cookie round trip is unavailable', async () => {
      signedOutCookieServer(() => probeResponse({ operation: 'confirmed', cookieRoundTrip: 'unavailable' }));

      await startHostSignIn();

      expect(await screen.findByRole('alert'))
        .toHaveTextContent(getAuthMessage('credentialStorageUnavailable'));
      expect(screen.queryByRole('link', { name: t('workshoploginaction.continueUsingWorkshopInTheBrowser') }))
        .not.toBeInTheDocument();
      expect(externalAuthOpenCalls()).toHaveLength(0);
      expect(screen.getByRole('button', { name: accountCopy.signIn })).toBeDisabled();
      expect(consentCheckbox()).not.toBeChecked();
    });

    it('rechecks the Cookie with fresh consent on the next attempt', async () => {
      const requests = captureSubmittedStarts();
      let cookieRoundTrip: 'available' | 'unavailable' = 'unavailable';
      const server = signedOutCookieServer(() => probeResponse({ operation: 'confirmed', cookieRoundTrip }));
      await startHostSignIn();
      await screen.findByRole('alert');

      cookieRoundTrip = 'available';
      acceptLegalConsent();
      fireEvent.click(screen.getByRole('button', { name: accountCopy.signIn }));

      expect(await screen.findByText(getAuthMessage('systemBrowserRequested'))).toBeInTheDocument();
      expect(server.confirmedProbes).toBe(2);
      expect(decodeExternalAuthOpenRequest(externalAuthOpenCalls()[0]?.[0]))
        .toMatchObject({ href: externalStartUrl() });
      expect(requests).toHaveLength(0);
    });
  });

  describe('brand accessory', () => {
    function renderWithAccessory() {
      renderHeader((
        <>
          <HeaderActions>
            <button type="button" aria-label="Close Workshop">X</button>
          </HeaderActions>
          <span>Connected</span>
        </>
      ));
    }

    it('portals its header actions into the header', () => {
      renderWithAccessory();

      expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Close Workshop' }))
        .toBeInTheDocument();
    });

    it('shows beside the brand rather than inside the section menu', async () => {
      renderWithAccessory();
      const navigation = await openDesktopNavigation();

      expect(within(navigation).queryByText('Connected')).not.toBeInTheDocument();
      expect(within(screen.getByRole('banner')).getByText('Connected')).toBeInTheDocument();
    });
  });
});
