import { getAuthMessage } from '@daoyuan/auth/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as TestClock from 'effect/testing/TestClock';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import {
  ApplauseProvider,
  useApplauseStore,
} from '@daoyuan/applause/client/provider';
import { APPLAUSE_AUTH_REQUIRED_EVENT } from '@daoyuan/applause/client/auth-events';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import type { ApplauseStorePort } from '@daoyuan/applause/client/store-contract';
import { InertApplauseStore } from '@daoyuan/applause/client/inert-store';
import { claimApplauseLongPress } from '@daoyuan/applause/client/long-press-events';
import {
  APPLAUSE_QUOTA_POLICY,
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { ApplauseButton } from '@daoyuan/applause/ui';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';
import { NOTIFICATION_PATHS } from '@daoyuan/notifications/contracts';
import { ToastProvider } from '@daoyuan/ui/toast';
import {
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  discordAuthStartRequestCodec,
  decodeEmbedCookieProbeRequest,
  encodeAuthResultChannelMessage,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  encodeAuthResultMessage,
  encodeDpopAttemptCreateResponse,
  encodeDpopAttemptResultResponse,
  encodeDpopTokenExchangeSuccess,
  encodeEmbedBootstrapRequest,
  encodeEmbedCookieProbeResponse,
  type BoundDpopAttemptEnvelope,
  EXTERNAL_AUTH_HOST_SOURCE,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthHostCapability,
  getDaoyuanWikiLegalDocument,
  getDiscordLoginDisclosure,
} from '@daoyuan/auth/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { accountSettingsMessages, uiMessages } from '@daoyuan/ui/messages';
import { AuthClientComposition } from './AuthClientComposition';
import { authPromptMessages } from './auth-prompt-messages';
import { chromeMessages } from './chrome-messages';

const chrome = (key: keyof typeof chromeMessages.en, parameters?: MessageParameters) =>
  translate(chromeMessages, 'en', key, parameters);
const signInWithDiscord = translate(authPromptMessages, 'en', 'loginDiscord');
const closeLabel = translate(uiMessages, 'en', 'close');
const termsLabel = getDaoyuanWikiLegalDocument('en').title;

const clock = installEffectTestClock();
let pathname = '/v52';
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');
const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
    usePathname: () => pathname,
  });
});

const AUTHENTICATED_SESSION = {
  authenticated: true,
  profile: {
    username: 'dao_user',
    displayName: '道友',
    avatarUrl: null,
  },
  sessionKey: 'test_auth_session_key_1234',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
} as const;

let submittedStarts: Array<ReturnType<typeof discordAuthStartRequestCodec.decode>['data']> = [];

const REPLACEMENT_AUTHENTICATED_SESSION = {
  ...AUTHENTICATED_SESSION,
  profile: {
    ...AUTHENTICATED_SESSION.profile,
    username: 'replacement_user',
    displayName: '新道友',
  },
  sessionKey: 'replacement_auth_session_key_5678',
} as const;

function dpopGrant(jkt: string): string {
  const encoded = (value: unknown) => (
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  );
  const issuedAt = Math.floor(Date.now() / 1_000);
  return [
    encoded({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encoded({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:development',
      aud: DPOP_GRANT_AUDIENCE,
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + 30 * 24 * 60 * 60,
      consumerPolicyIds: [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
      cnf: { jkt },
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }),
    'signature',
  ].join('.');
}

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <output data-testid="auth-status">{auth.status}</output>
      <output data-testid="auth-session-key">{auth.session?.sessionKey}</output>
      <button type="button" onClick={auth.openSettings}>open settings</button>
      <button
        type="button"
        onClick={() => {
          void Promise.resolve(auth.requireSession()).then((allowed) => {
            document.body.dataset.authAllowed = String(allowed);
          });
        }}
      >
        require session
      </button>
      <button
        type="button"
        onClick={() => {
          void Promise.resolve(
            auth.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID),
          ).then((allowed) => {
            document.body.dataset.consumerAllowed = String(allowed);
          });
        }}
      >
        require applause consumer
      </button>
      <output data-testid="consumer-authorizations">
        {auth.consumerAuthorizations.length}
      </output>
    </div>
  );
}

function StoreCapture({ onStore }: { onStore: (store: ApplauseStorePort) => void }) {
  onStore(useApplauseStore());
  return null;
}

function quotaResponse(remaining: number, nowMs = Date.now()): Response {
  const dateMs = Math.floor(nowMs / 1000) * 1000;
  const date = new Date(dateMs);
  const dayId = getBeijingPeriods(date).day;
  const resetAtMs = getApplausePeriodEndMs('day', dayId);
  if (resetAtMs === null) throw new Error('Invalid quota test day');
  return new Response(null, {
    status: 204,
    headers: {
      Date: date.toUTCString(),
      RateLimit: `"${APPLAUSE_QUOTA_POLICY}";r=${remaining};t=${Math.max(1, Math.ceil((resetAtMs - dateMs) / 1000))}`,
    },
  });
}

/** The wall time of the applause stores whose session restores while a press is held. */
const PRESS_TEST_NOW = Date.parse('2026-07-10T12:00:00.000Z');

function createPendingSessionApplauseStore(): {
  resolveSession: (response: Response) => void;
  store: ApplauseStore;
} {
  let settleSession: ((response: Response) => void) | undefined;
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    if (String(input) === '/api/auth/session') {
      return new Promise<Response>((resolve) => {
        settleSession = resolve;
      });
    }
    if (String(input) === '/api/v1/characters/applause/quota') {
      return Promise.resolve(quotaResponse(200, PRESS_TEST_NOW));
    }
    return new Promise<Response>(() => undefined);
  });

  return {
    resolveSession(response) {
      if (!settleSession) throw new Error('Session request has not started');
      settleSession(response);
    },
    store: new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: () => PRESS_TEST_NOW,
      runner: clock.runner(),
    }),
  };
}

function mockAuthSessionChannel() {
  const channels = new Map<string, Set<EventTarget>>();
  vi.stubGlobal('BroadcastChannel', vi.fn(function (name: string) {
    const channel = new EventTarget();
    const peers = channels.get(name) ?? new Set<EventTarget>();
    peers.add(channel);
    channels.set(name, peers);
    return Object.assign(channel, {
      postMessage: vi.fn(),
      close: () => peers.delete(channel),
    });
  }));
  const emit = (name: string, data: unknown) => {
    channels.get(name)?.forEach((channel) => {
      channel.dispatchEvent(new MessageEvent('message', { data }));
    });
  };
  return {
    emitSessionChanged: () => emit(AUTH_SESSION_CHANNEL_NAME, encodeAuthSessionBroadcast()),
    emitResult: (data: unknown) => emit(AUTH_RESULT_CHANNEL_NAME, data),
    restore: () => vi.unstubAllGlobals(),
  };
}

const NOTIFICATION_ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Restored account notice',
  audience: 'global',
  pollCount: 0,
  participatedPolls: 0,
  publishedAt: Date.now(),
  closesAt: null,
  revision: 1,
};

/** Sockets that open and send their hello: one unread notice on the feed, no read marks. */
function stubNotificationSockets() {
  const sockets: Array<{ closed: boolean; url: string }> = [];
  vi.stubGlobal('WebSocket', class {
    onopen: (() => void) | null = null;
    onmessage: ((event: MessageEvent<string>) => void) | null = null;
    onerror = null;
    onclose = null;
    closed = false;
    url: string;
    constructor(url: URL | string) {
      this.url = String(url);
      sockets.push(this);
      queueMicrotask(() => {
        if (this.closed) return;
        this.onopen?.();
        const hello = new URL(this.url).pathname === NOTIFICATION_PATHS.feed
          ? { type: 'hello', rows: [NOTIFICATION_ROW], next: null, now: Date.now() }
          : { type: 'hello', marks: [], now: Date.now() };
        this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(hello) }));
      });
    }
    send() {}
    close() {
      this.closed = true;
    }
  });
  return sockets;
}

/**
 * The notification store reads the wall time from the runner's clock, which
 * starts at the epoch: start it when the fixture notice was published.
 */
async function startClockAtNotificationTime(): Promise<void> {
  await clock.runner().runPromiseExit(TestClock.setTime(NOTIFICATION_ROW.publishedAt));
}

/** The notification sockets wait this long after mount, unless the center opens first. */
const NOTIFICATION_CONNECT_DELAY_MS = 3_000;

/** The embed sign-in flows first ask whether sign-in finished this long after they start waiting. */
const AUTH_RESULT_POLL_DELAY_MS = 500;

/** Lets an external or DPoP attempt reach its first result poll once the host was asked to open it. */
async function pollAfterExternalOpen(parent: Window): Promise<void> {
  await waitFor(() => expect(externalAuthOpenCalls(parent)).toHaveLength(1));
  await clock.advance(AUTH_RESULT_POLL_DELAY_MS);
}

/** Lets a submitted embed login reach its first poll for the session it left behind. */
async function pollAfterLoginSubmit(): Promise<void> {
  await waitFor(() => expect(submittedStarts).toHaveLength(1));
  await clock.advance(AUTH_RESULT_POLL_DELAY_MS);
}

/**
 * Moves the clock to a sleep that starts only after a request settles, such as
 * the next result poll: waits until the earliest sleep is `delayMs` away first.
 */
async function advanceToScheduledSleep(delayMs: number): Promise<void> {
  await waitFor(async () => expect(await clock.nextWakeUp()).toBe(delayMs));
  await clock.advance(delayMs);
}

/** Longer than any delay between session read retries, shorter than the flows' own deadlines. */
const LONGEST_SESSION_RETRY_DELAY_MS = 3_000;

/** Lets a session read that keeps failing use up its three retries. */
async function exhaustSessionReadRetries(): Promise<void> {
  for (let retry = 0; retry < 3; retry += 1) {
    await waitFor(async () => expect(await clock.nextWakeUp()).toBeLessThan(LONGEST_SESSION_RETRY_DELAY_MS));
    await clock.advance(await clock.nextWakeUp());
  }
}

/** Opens the notification sockets once their connect delay has started. */
async function waitForNotificationSockets() {
  await advanceToScheduledSleep(NOTIFICATION_CONNECT_DELAY_MS);
}

function notificationRequests(fetchMock: { mock: { calls: Array<[input: unknown, ...rest: unknown[]]> } }) {
  return fetchMock.mock.calls.filter(([input]) => String(input).startsWith('/api/notifications'));
}

function renderProvider(
  applauseStore: ApplauseStorePort | null = new InertApplauseStore(),
  onStore?: (store: ApplauseStorePort) => void,
  children: ReactNode = <Probe />,
) {
  return render(
    <ToastProvider>
      <ApplauseProvider
        {...(applauseStore ? { store: applauseStore } : {})}
        enableLifecycle={false}
      >
        {onStore ? <StoreCapture onStore={onStore} /> : null}
        <AuthClientComposition>{children}</AuthClientComposition>
      </ApplauseProvider>
    </ToastProvider>,
    { wrapper: clock.Provider },
  );
}

async function clickDiscordLogin(): Promise<void> {
  const consent = screen.queryByRole('checkbox', {
    name: /I have read and agree to/u,
  }) ?? await screen.findByRole('checkbox', {
    name: /I have read and agree to/u,
  });
  const login = screen.queryByRole('button', {
    name: signInWithDiscord,
  }) ?? await screen.findByRole('button', {
    name: signInWithDiscord,
  });
  await act(async () => {
    fireEvent.click(consent);
    fireEvent.click(login);
    await Promise.resolve();
    await Promise.resolve();
  });
}

function readDiscordStartRequest() {
  const request = submittedStarts.at(-1);
  if (!request) throw new Error('Expected a submitted Discord start form');
  return request;
}

function advertiseExternalAuthCapability(
  parent: Window,
  bridgeId: string,
  cookieRoundTripAvailable = true,
): void {
  if (cookieRoundTripAvailable) {
    const fetchMock = vi.mocked(globalThis.fetch);
    const delegate = fetchMock.getMockImplementation();
    let probeRequests = 0;
    fetchMock.mockImplementation((input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') {
        probeRequests += 1;
        return Promise.resolve(Response.json(encodeEmbedCookieProbeResponse(
          probeRequests % 2 === 1
            ? { operation: 'issued', challenge: 'c'.repeat(43) }
            : { operation: 'confirmed', cookieRoundTrip: 'available' },
        )));
      }
      if (!delegate) throw new Error(`Unexpected request ${String(input)}`);
      return delegate(input, init);
    });
  }
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      data: encodeExternalAuthHostCapability({
        source: EXTERNAL_AUTH_HOST_SOURCE,
        type: 'external-auth-capability',
        bridgeId,
      }),
      origin: 'tauri://localhost',
      source: parent,
    }));
  });
}

function externalAuthOpenCalls(parent: Window) {
  return vi.mocked(parent.postMessage).mock.calls.filter(([message]) => (
    decodeExternalAuthOpenRequest(message) !== null
  ));
}

describe('AuthProvider', () => {
  beforeEach(() => {
    submittedStarts = [];
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
      expect(this.method).toBe('post');
      expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
      expect(this.target).toBe('_blank');
      const value = new FormData(this).get('request');
      const decoded = discordAuthStartRequestCodec.decode(JSON.parse(String(value))).data;
      if (!decoded) throw new Error('Expected a current Discord start form');
      submittedStarts.push(decoded);
    });
    if (originalIndexedDbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    pathname = '/v52';
    document.body.removeAttribute('data-auth-allowed');
    document.body.removeAttribute('data-consumer-allowed');
    window.sessionStorage.clear();
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalIndexedDbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: undefined,
    });
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    window.history.replaceState(null, '', '/');
  });

  it('checks the session on page load without opening login UI', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

    expect(await screen.findByRole('heading', { name: "Settings" })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: "Settings sections" })).getByText("Account"),
    ).toHaveAttribute('aria-current', 'page');
    const login = await screen.findByRole('button', { name: signInWithDiscord });
    expect(login).toBeDisabled();
    expect(screen.getByText(getDiscordLoginDisclosure('en'))).toBeInTheDocument();
    const consent = screen.getByRole('checkbox', { name: /I have read and agree to Terms and notices/u });
    const terms = screen.getByRole('link', { name: termsLabel });
    expect(terms).toHaveAttribute('href', '/legal/disclaimer');
    await userEvent.click(terms);
    expect(consent).not.toBeChecked();
    expect(login).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      cache: 'no-store',
      credentials: 'include',
    }));
  });

  it.each(['require session', 'require applause consumer'])(
    'keeps settings open when an earlier %s check completes',
    async (action) => {
      let resolveSession!: (response: Response) => void;
      const session = new Promise<Response>((resolve) => { resolveSession = resolve; });
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (String(input) === '/api/auth/session') return session;
        throw new Error(`Unexpected request ${String(input)}`);
      });
      renderProvider();

      await userEvent.click(screen.getByRole('button', { name: action }));
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
      expect(await screen.findByRole('heading', { name: "Settings" })).toBeInTheDocument();
      await act(async () => {
        resolveSession(Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        })));
      });

      expect(screen.getByRole('heading', { name: "Settings" })).toBeInTheDocument();
      for (const prompt of [chrome('signInToApplaud'), chrome('signInToViewNotifications')]) {
        expect(screen.queryByRole('heading', { name: prompt })).not.toBeInTheDocument();
      }
      expect(screen.getAllByRole('button', { name: signInWithDiscord })).toHaveLength(1);
    },
  );

  it('renders the Discord avatar and falls back to the account initial when it fails', async () => {
    // Only the session answers; other signed-in reads, such as notifications, stay pending.
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => (String(input) === '/api/auth/session'
      ? Promise.resolve(Response.json({
        ...AUTHENTICATED_SESSION,
        profile: {
          ...AUTHENTICATED_SESSION.profile,
          avatarUrl: '/api/auth/discord/avatar',
        },
      }))
      : new Promise<Response>(() => undefined)));
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    const avatar = await screen.findByRole('img', { name: chrome('avatar', { name: '道友' }) });
    expect(avatar).toHaveAttribute('src', '/api/auth/discord/avatar');

    fireEvent.error(avatar);

    expect(screen.queryByRole('img', { name: chrome('avatar', { name: '道友' }) })).not.toBeInTheDocument();
    expect(screen.getByText('道', { exact: true })).toBeInTheDocument();
  });

  it('keeps cancellation visible in settings and permits a fresh consented login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();

    expect(submittedStarts).toHaveLength(1);
    expect(window.open).not.toHaveBeenCalled();
    expect(readDiscordStartRequest()).toEqual(
      expect.objectContaining({
        surface: 'settings',
        mode: 'popup',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
    );

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: false,
        surface: 'settings',
        error: 'cancelled',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent("Discord sign-in cancelled");
    expect(screen.getByRole('heading', { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: signInWithDiscord })).toBeDisabled();
    await clickDiscordLogin();
    expect(submittedStarts).toHaveLength(2);
  });

  it('requires fresh settings consent after closing and forwards manual confirmation for the new attempt', async () => {
    let authenticated = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(authenticated ? AUTHENTICATED_SESSION : { authenticated: false });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: chrome('continueAfterAuthorization') })).toBeEnabled();
    const previousRequestId = readDiscordStartRequest().requestId;
    await userEvent.click(screen.getByRole('button', { name: closeLabel }));
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    await clickDiscordLogin();
    expect(readDiscordStartRequest().requestId).not.toBe(previousRequestId);
    authenticated = true;
    await userEvent.click(screen.getByRole('button', { name: chrome('continueAfterAuthorization') }));
    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(submittedStarts).toHaveLength(2);
    expect(screen.queryByRole('button', { name: chrome('continueAfterAuthorization') })).not.toBeInTheDocument();
  });

  it('submits the embed OAuth form only after explicit legal consent', async () => {
    pathname = '/embed/v52/characters/example';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    vi.spyOn(window, 'open').mockReturnValue(null);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    const login = await screen.findByRole('button', { name: signInWithDiscord });
    expect(login).toBeDisabled();
    expect(window.open).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: termsLabel }))
      .toHaveAttribute('href', '/legal/disclaimer');
    await clickDiscordLogin();

    expect(submittedStarts).toHaveLength(1);
    expect(window.open).not.toHaveBeenCalled();
  });

  it('allows initially blocked embed storage to request access from the confirmed login click', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const requestStorageAccess = vi.fn(async () => undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    await clickDiscordLogin();

    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(submittedStarts).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/cookie-probe', expect.anything());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: chrome('continueAfterAuthorization') })).toBeEnabled();
  });

  it('continues a denied storage request with the same consent and drops it when the prompt closes', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') {
        const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
        return Response.json(encodeEmbedCookieProbeResponse(request?.operation === 'issue'
          ? { operation: 'issued', challenge: 'c'.repeat(43) }
          : { operation: 'confirmed', cookieRoundTrip: 'available' }));
      }
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    await clickDiscordLogin();
    expect(submittedStarts).toHaveLength(0);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: chrome('continueLogin') }));
    expect(submittedStarts).toHaveLength(1);
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(readDiscordStartRequest().legalVersion).toBe(DAOYUAN_WIKI_LEGAL_VERSION);

    await userEvent.click(screen.getByRole('button', { name: closeLabel }));
    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.queryByRole('button', { name: chrome('continueAfterAuthorization') })).not.toBeInTheDocument();
    await clickDiscordLogin();
    expect(requestStorageAccess).toHaveBeenCalledTimes(2);
    expect(submittedStarts).toHaveLength(1);
  });

  it('uses the external relay when the verified parent advertises TauriTavern capability', async () => {
    pathname = '/embed/v52/characters/example';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const attemptId = 'a'.repeat(32);
    const pollSecret = 's'.repeat(43);
    const bridgeId = 'b'.repeat(32);
    const startUrl = `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fv52%2Fcharacters%2Fexample&attemptId=${attemptId}`;
    let authenticated = false;
    let resolveResult: ((response: Response) => void) | undefined;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        return Response.json(authenticated ? AUTHENTICATED_SESSION : { authenticated: false });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret,
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return new Promise<Response>((resolve) => {
          resolveResult = resolve;
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, bridgeId);

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();

    expect(await screen.findByText(
      /return to TauriTavern/u,
    )).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(externalAuthOpenCalls(parent)).toHaveLength(1);
    expect(externalAuthOpenCalls(parent)[0]?.[1]).toBe('tauri://localhost');
    const openRequest = decodeExternalAuthOpenRequest(
      externalAuthOpenCalls(parent)[0]?.[0],
    );
    expect(openRequest).toMatchObject({ bridgeId, href: startUrl });
    expect(JSON.stringify(externalAuthOpenCalls(parent)[0]?.[0]))
      .not.toContain(pollSecret);

    await clock.advance(AUTH_RESULT_POLL_DELAY_MS);
    await waitFor(() => expect(resolveResult).toBeDefined());
    authenticated = true;
    await act(async () => {
      resolveResult?.(Response.json(encodeExternalAuthAttemptResultResponse({
        status: 'succeeded',
      })));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/embed/external/attempt',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/embed/external/attempt/result',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  describe('persistent DPoP authorization', () => {
    const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    const restoredQuotaUrl = 'http://localhost:3000/api/v1/characters/applause/quota?characterId=2';

    beforeEach(() => {
      Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
    });

    afterEach(() => {
      if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
    });

    /**
     * Signs in for the applause consumer inside a TauriTavern embed whose embed Cookie
     * round trip is unavailable, so login falls back to a persistent DPoP authorization.
     */
    async function authorizeApplauseWithDpop() {
      // The store these cases build answers its quota read with an outage.
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      pathname = '/embed/applause';
      window.history.replaceState(null, '', pathname);
      const parent = { postMessage: vi.fn() } as unknown as Window;
      Object.defineProperty(window, 'parent', { configurable: true, value: parent });
      let createdAttempt: BoundDpopAttemptEnvelope | undefined;
      let cookieProbeCount = 0;
      const session = { deferred: false, resolve: undefined as ((response: Response) => void) | undefined };
      const store = new ApplauseStore(undefined, clock.runner());
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === '/api/auth/session') {
          if (session.deferred) {
            return new Promise<Response>((resolve) => {
              session.resolve = resolve;
            });
          }
          return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
        }
        if (url === '/api/auth/logout') return new Response(null, { status: 204 });
        if (url === '/api/auth/embed/cookie-probe') {
          cookieProbeCount += 1;
          return Response.json(encodeEmbedCookieProbeResponse(cookieProbeCount === 1
            ? { operation: 'issued', challenge: 'c'.repeat(43) }
            : { operation: 'confirmed', cookieRoundTrip: 'unavailable' }));
        }
        if (url === '/api/auth/dpop/attempt') {
          createdAttempt = JSON.parse(String(init?.body)) as BoundDpopAttemptEnvelope;
          return Response.json(encodeDpopAttemptCreateResponse({
            attempt: createdAttempt,
            pollSecret: 'p'.repeat(43),
            expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
            startUrl: `http://localhost:3000/api/auth/discord/start?mode=dpop&attemptId=${createdAttempt.data.attemptId}`,
          }), { status: 201 });
        }
        if (url === '/api/auth/dpop/attempt/result') {
          if (!createdAttempt) throw new Error('DPoP attempt was not created');
          return Response.json(encodeDpopAttemptResultResponse({
            status: 'succeeded',
            attempt: createdAttempt,
            grant: dpopGrant(createdAttempt.data.jkt),
          }));
        }
        if (url === '/api/auth/dpop/token') {
          return Response.json(encodeDpopTokenExchangeSuccess({
            consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
            tokenType: 'DPoP',
            accessToken: 'access.header.signature',
            expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          }));
        }
        if (url.startsWith('http://localhost:3000/api/v1/characters/applause/quota')) {
          return quotaResponse(200);
        }
        throw new Error(`Unexpected request ${url}`);
      });

      const view = renderProvider(store);
      advertiseExternalAuthCapability(parent, 'b'.repeat(32), false);
      await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
      await clickDiscordLogin();
      await pollAfterExternalOpen(parent);
      await waitFor(() => {
        expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('1');
      });
      return { fetchMock, parent, session, store, view };
    }

    /** Leaves the embed and opens settings on a fresh top-level Wiki page. */
    async function openTopLevelSettings(): Promise<void> {
      pathname = '/v52';
      window.history.replaceState(null, '', pathname);
      if (originalParentDescriptor) Object.defineProperty(window, 'parent', originalParentDescriptor);
      renderProvider(new ApplauseStore(undefined, clock.runner()));
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
      await screen.findByText('Connected');
    }

    async function expectSignedOutOfDpop(): Promise<void> {
      expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
      expect(screen.queryByText('Connected')).not.toBeInTheDocument();
      expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('0');
    }

    it('signs applause reads with DPoP without establishing a Cookie session', async () => {
      const { fetchMock, parent, store } = await authorizeApplauseWithDpop();

      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(parent.postMessage).toHaveBeenCalledWith(expect.anything(), 'tauri://localhost');
      const openRequest = decodeExternalAuthOpenRequest(vi.mocked(parent.postMessage).mock.calls.at(-1)?.[0]);
      expect(openRequest?.href).toMatch(/^http:\/\/localhost:3000\/api\/auth\/discord\/start\?mode=dpop&attemptId=/u);

      await store.ensureQuota();
      const quotaCall = fetchMock.mock.calls.find(([input]) => (
        String(input) === 'http://localhost:3000/api/v1/characters/applause/quota'
      ));
      const headers = new Headers(quotaCall?.[1]?.headers);
      expect(headers.get('Authorization')).toBe('DPoP access.header.signature');
      expect(headers.get('DPoP')).toMatch(/^[^.]+\.[^.]+\.[^.]+$/u);
      expect(quotaCall?.[1]?.credentials).toBe('omit');
      expect(window.sessionStorage.length).toBe(0);
    });

    it('shows a restored authorization as connected in settings without a Cookie session', async () => {
      const { view } = await authorizeApplauseWithDpop();
      view.unmount();

      await openTopLevelSettings();

      expect(screen.getByText(chrome('applauseAvailable'))).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: signInWithDiscord })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Sign out' })).toHaveLength(1);
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(screen.getByTestId('auth-session-key')).toBeEmptyDOMElement();
    });

    it('still prompts for a Cookie session while only a DPoP authorization is restored', async () => {
      const { view } = await authorizeApplauseWithDpop();
      view.unmount();
      await openTopLevelSettings();
      await userEvent.click(screen.getByRole('button', { name: closeLabel }));

      await userEvent.click(screen.getByRole('button', { name: 'require session' }));

      expect(await screen.findByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();
      expect(document.body.dataset.authAllowed).toBe('false');
    });

    it('signs out of a restored authorization from settings', async () => {
      const { view } = await authorizeApplauseWithDpop();
      view.unmount();
      await openTopLevelSettings();

      await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

      await expectSignedOutOfDpop();
    });

    it('keeps the sign-out retryable when key storage cannot be cleared', async () => {
      const { view } = await authorizeApplauseWithDpop();
      view.unmount();
      await openTopLevelSettings();
      const storageUnavailable = () => {
        throw new DOMException('Storage unavailable', 'InvalidStateError');
      };
      const blockedOpen = vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(storageUnavailable);
      const blockedDelete = vi.spyOn(globalThis.indexedDB, 'deleteDatabase').mockImplementation(storageUnavailable);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/may still be signed in/u);
      // The sign-out needed the storage, so its failure is reported once.
      expect(consoleError).toHaveBeenCalledOnce();
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('auth failed'),
        expect.objectContaining({ _tag: 'DpopStorageError', errorName: 'InvalidStateError' }),
        expect.objectContaining({ stage: 'credential-storage', reason: 'storage-unavailable' }),
      );
      consoleError.mockRestore();
      expect(screen.queryByText('Connected')).not.toBeInTheDocument();

      blockedOpen.mockRestore();
      blockedDelete.mockRestore();
      await userEvent.click(screen.getByRole('button', { name: 'View Account error' }));
      await userEvent.click(screen.getByRole('button', { name: accountSettingsMessages.en.retryLogout }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      await expectSignedOutOfDpop();
    });

    it('keeps the first restored applause while a fresh embed is still reading its session', async () => {
      const { fetchMock, session, view } = await authorizeApplauseWithDpop();
      view.unmount();
      fetchMock.mockClear();
      // A fresh embed restores DPoP before it knows Cookie session status.
      // Hold that lazy session read open to exercise the first-applause race.
      session.deferred = true;
      const restoredStore = new ApplauseStore({
        fetch: fetchMock as unknown as typeof fetch,
        wallNow: Date.now,
        runner: clock.runner(),
      });
      renderProvider(restoredStore, undefined, (
        <>
          <Probe />
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </>
      ));
      await waitFor(() => {
        expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('1');
      });
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unknown');

      await userEvent.click(screen.getByRole('button', { name: 'Applaud 林若悠' }));
      expect(restoredStore.getCharacterSnapshot(2).optimisticDelta).toBe(1);
      await waitFor(() => expect(session.resolve).toBeDefined());
      await act(async () => {
        session.resolve?.(Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' })));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
        expect(fetchMock.mock.calls.some(([input]) => String(input) === restoredQuotaUrl)).toBe(true);
      });
      const restoredQuotaCall = fetchMock.mock.calls.find(([input]) => String(input) === restoredQuotaUrl);
      expect(restoredQuotaCall?.[1]?.credentials).toBe('omit');
      expect(restoredStore.getCharacterSnapshot(2).optimisticDelta).toBe(1);
    });
  });

  it('confirms the external result with a fresh session read after a cross-tab refresh', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const channel = mockAuthSessionChannel();
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let resolveResult: ((response: Response) => void) | undefined;
    let sessionRequestCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        if (sessionRequestCount === 3) return Response.json(AUTHENTICATED_SESSION);
        return Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        }));
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return new Promise<Response>((resolve) => {
          resolveResult = resolve;
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    try {
      renderProvider();
      advertiseExternalAuthCapability(parent, 'b'.repeat(32));

      await userEvent.click(screen.getByRole('button', { name: 'require session' }));
      await clickDiscordLogin();
      await pollAfterExternalOpen(parent);
      await waitFor(() => expect(resolveResult).toBeDefined());

      await act(async () => {
        channel.emitSessionChanged();
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(screen.getByTestId('auth-session-key'))
          .toHaveTextContent(AUTHENTICATED_SESSION.sessionKey);
      });

      await act(async () => {
        resolveResult?.(Response.json(encodeExternalAuthAttemptResultResponse({
          status: 'succeeded',
        })));
        await Promise.resolve();
      });

      expect(await screen.findByText(
        getAuthMessage('tauriSessionStorageFailed'),
      )).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(screen.queryByText("Discord connected")).not.toBeInTheDocument();
      expect(sessionRequestCount).toBe(4);
    } finally {
      channel.restore();
    }
  });

  it('aborts external final session confirmation when the prompt is dismissed', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let sessionRequestCount = 0;
    let finalSessionSignal: AbortSignal | undefined;
    let markFinalSessionStarted: (() => void) | undefined;
    const finalSessionStarted = new Promise<void>((resolve) => {
      markFinalSessionStarted = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        finalSessionSignal = init?.signal ?? undefined;
        markFinalSessionStarted?.();
        return new Promise<Response>((_resolve, reject) => {
          finalSessionSignal?.addEventListener('abort', () => {
            reject(finalSessionSignal?.reason instanceof Error
              ? finalSessionSignal.reason
              : new DOMException('Auth attempt cancelled', 'AbortError'));
          }, { once: true });
        });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });

    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterExternalOpen(parent);
    await act(async () => {
      await finalSessionStarted;
    });

    expect(finalSessionSignal?.aborted).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: closeLabel }));
      await Promise.resolve();
    });

    expect(finalSessionSignal?.aborted).toBe(true);
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });
  });

  it.each([
    {
      name: 'network interruption',
      finalSession: () => Promise.reject(new TypeError('offline')),
      expectedStatus: 'error',
    },
    {
      name: 'missing cookie',
      finalSession: () => Promise.resolve(Response.json(encodeAuthSessionResponse({
        authenticated: false,
        reason: 'cookie-missing',
      }))),
      expectedStatus: 'unauthenticated',
    },
  ])('keeps final session confirmation failures visible without authenticating after $name', async ({
    finalSession,
    expectedStatus,
  }) => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let sessionRequestCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        return await finalSession();
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterExternalOpen(parent);
    if (expectedStatus === 'error') {
      expect(output).not.toHaveBeenCalled();
      await exhaustSessionReadRetries();
    }

    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(screen.getByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();
    expect(screen.getByTestId('auth-status')).toHaveTextContent(expectedStatus);
    expect(screen.queryByText("Discord connected")).not.toBeInTheDocument();
    if (expectedStatus === 'error') {
      expect(output).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('[DaoYuan Wiki] auth failed'),
        expect.any(TypeError),
        expect.objectContaining({ stage: 'session-confirmation', reason: 'network' }),
      );
    } else {
      expect(output).not.toHaveBeenCalled();
    }
  });

  it('does not fall back to WebView storage access or a popup when the external relay fails', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        return Response.json({ authenticated: false });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json({ error: 'unavailable' }, { status: 503 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();

    expect(await screen.findByText(/Sign-in unavailable/u)).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(externalAuthOpenCalls(parent)).toHaveLength(0);
    expect(output).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('[DaoYuan Wiki] auth failed'), expect.any(Error),
      expect.objectContaining({ stage: 'attempt-create', reason: 'server-unavailable', status: 503 }),
    );
  });

  it('settles an external cancellation inline without probing WebView storage', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const attemptId = 'a'.repeat(32);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'cancelled' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterExternalOpen(parent);

    expect(await screen.findByText("Discord sign-in cancelled")).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('aborts external polling when the login dialog is dismissed', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let attemptSignal: AbortSignal | undefined;
    const resultFetch = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        attemptSignal = init?.signal ?? undefined;
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        resultFetch();
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'pending' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await screen.findByText(
      /return to TauriTavern/u,
    );
    await userEvent.click(screen.getByRole('button', { name: closeLabel }));

    expect(attemptSignal?.aborted).toBe(true);
    expect(resultFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
  });

  it('aborts a hanging external poll at the server deadline', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    // Give the wall-clock timestamp room to reach the client. The scheduled
    // deadline, not time spent handling the response, drives the virtual wait.
    const attemptLifetimeMs = 60_000;
    let pollSignal: AbortSignal | undefined;
    const resultFetch = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + attemptLifetimeMs).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        resultFetch();
        pollSignal = init?.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          pollSignal?.addEventListener('abort', () => {
            reject(pollSignal?.reason instanceof Error
              ? pollSignal.reason
              : new Error('External poll aborted'));
          }, { once: true });
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'require session' }));
      await Promise.resolve();
    });
    await clickDiscordLogin();
    await pollAfterExternalOpen(parent);
    await waitFor(() => expect(resultFetch).toHaveBeenCalledTimes(1));
    expect(pollSignal?.aborted).toBe(false);
    const untilDeadline = await clock.nextWakeUp();
    expect(untilDeadline).toBeLessThanOrEqual(attemptLifetimeMs - AUTH_RESULT_POLL_DELAY_MS);
    await clock.advance(untilDeadline);

    expect(resultFetch).toHaveBeenCalledTimes(1);
    expect(pollSignal?.aborted).toBe(true);
    expect(screen.getByText(
      /Sign-in timed out/u,
    )).toBeInTheDocument();
  });

  it('settles an embed OAuth cancellation without leaving the result wait notice', async () => {
    pathname = '/embed/v52/characters/example';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: false,
        surface: 'embed',
        error: 'cancelled',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });

    expect(await screen.findByText("Discord sign-in cancelled")).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for authorization/u)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the embed attempt retryable without a popup handle when storage access is unavailable', async () => {
    pathname = '/embed/v52/characters/example';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json({ authenticated: false });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'require session' }));
    });
    await clickDiscordLogin();
    // Ten seconds of result polls: each poll sleeps again, with backoff, once its session read settles.
    await pollAfterLoginSubmit();
    for (const backoffMs of [1_000, 2_000, 2_000, 2_000, 2_000]) await advanceToScheduledSleep(backoffMs);
    await clock.advance(AUTH_RESULT_POLL_DELAY_MS);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: chrome('continueAfterAuthorization') }));
    });
    expect(screen.queryByText("Discord sign-in cancelled")).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();
    expect(screen.getByText(/Finish on Discord/u)).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: chrome('continueAfterAuthorization') })).toBeEnabled();
    expect(submittedStarts).toHaveLength(1);
  });

  it('keeps session confirmation failures retryable without a popup handle', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pathname = '/embed/v52/characters/example';
    let sessionRequestCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) !== '/api/auth/session') {
        throw new Error(`Unexpected request ${String(input)}`);
      }
      sessionRequestCount += 1;
      if (sessionRequestCount === 1) return Response.json({ authenticated: false });
      throw new TypeError('offline');
    });

    renderProvider();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'require session' }));
      await Promise.resolve();
    });
    await clickDiscordLogin();
    await pollAfterLoginSubmit();
    expect(output).not.toHaveBeenCalled();
    await exhaustSessionReadRetries();

    await waitFor(() => expect(screen.getByTestId('auth-status')).toHaveTextContent('error'));
    expect(screen.getByRole('status', { name: translate(authPromptMessages, 'en', 'login') })).not.toBeEmptyDOMElement();
    expect(screen.queryByText("Discord sign-in cancelled")).not.toBeInTheDocument();
    expect(output).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('[DaoYuan Wiki] auth failed'), expect.any(TypeError),
      expect.objectContaining({ stage: 'session-confirmation', reason: 'network' }),
    );
    expect(screen.getByRole('button', { name: chrome('continueAfterAuthorization') })).toBeEnabled();
  });

  it('does not reopen the embed prompt when it is dismissed during auth completion', async () => {
    pathname = '/embed/v52/characters/example';
    let resolveBootstrap: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      if (String(input) === '/api/auth/session') {
        return Promise.resolve(Response.json({ authenticated: false }));
      }
      if (String(input) === '/api/auth/embed/bootstrap') {
        return new Promise<Response>((resolve) => {
          resolveBootstrap = resolve;
        });
      }
      return Promise.reject(new Error(`Unexpected request ${String(input)}`));
    });
    const popup = {
      closed: false,
      close: vi.fn(),
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: true,
        surface: 'embed',
        grant: 'g'.repeat(32),
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });
    expect(resolveBootstrap).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: closeLabel }));
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();

    await act(async () => {
      resolveBootstrap?.(new Response(null, { status: 204 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
  });

  it('finishes embed auth through the result channel without an opener callback', async () => {
    pathname = '/embed/v52/characters/example';
    const channel = mockAuthSessionChannel();
    const sessions = [
      { authenticated: false },
      AUTHENTICATED_SESSION,
    ];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(sessions.shift());
      if (String(input) === '/api/auth/embed/bootstrap') return new Response(null, { status: 204 });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    try {
      await userEvent.click(screen.getByRole('button', { name: 'require session' }));
      await clickDiscordLogin();

      expect(submittedStarts).toHaveLength(1);
      const requestId = readDiscordStartRequest().requestId;
      expect(requestId).toMatch(/^[A-Za-z0-9_-]{16,64}$/u);
      if (!requestId) throw new Error('Expected an auth request id');

      await act(async () => {
        channel.emitResult(encodeAuthResultChannelMessage(requestId, {
          type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
          ok: true,
          surface: 'embed',
          grant: 'g'.repeat(32),
        }));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
      });
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(encodeEmbedBootstrapRequest({ grant: 'g'.repeat(32) })),
      }));
      expect(await screen.findByText("Discord connected")).toBeInTheDocument();
    } finally {
      channel.restore();
    }
  });

  it('finishes embed auth through Storage Access when popup channels are unavailable', async () => {
    pathname = '/embed/v52/characters/example';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    const sessions = [
      { authenticated: false },
      { authenticated: false },
      AUTHENTICATED_SESSION,
      AUTHENTICATED_SESSION,
    ];
    const fallbackAttempts: boolean[] = [];
    let primarySessionReady = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        const session = sessions.shift();
        if (!session) throw new Error('Unexpected session request');
        primarySessionReady = session.authenticated;
        return Response.json(session);
      }
      if (String(input) === '/api/auth/embed/fallback') {
        fallbackAttempts.push(primarySessionReady);
        return new Response(null, { status: primarySessionReady ? 204 : 401 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel');
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
    renderProvider();

    try {
      await userEvent.click(screen.getByRole('button', { name: 'require session' }));
      await clickDiscordLogin();
      await pollAfterLoginSubmit();

        await waitFor(() => {
        expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session'))
          .toHaveLength(2);
      });
      expect(fallbackAttempts).toEqual([]);

      // Session polling remains available when navigation does not return a handle
      // and neither opener nor BroadcastChannel can deliver the callback.
      await advanceToScheduledSleep(2 * AUTH_RESULT_POLL_DELAY_MS);
      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
      });
      expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session')).toHaveLength(4);
      expect(fetchMock.mock.calls.filter(([input, init]) => (
        String(input) === '/api/auth/embed/fallback'
        && init?.method === 'PUT'
      ))).toHaveLength(1);
      expect(fallbackAttempts).toEqual([true]);
      expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
        method: 'POST',
      }));
      expect(await screen.findByText("Discord connected")).toBeInTheDocument();
    } finally {
      if (previous) Object.defineProperty(globalThis, 'BroadcastChannel', previous);
      else Reflect.deleteProperty(globalThis, 'BroadcastChannel');
      fetchMock.mockRestore();
    }
  });

  it('resynchronizes the fallback after OAuth replaces an in-flight primary session', async () => {
    pathname = '/embed/applause';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    let resolveInitialSynchronization: ((response: Response) => void) | undefined;
    const initialSynchronization = new Promise<Response>((resolve) => {
      resolveInitialSynchronization = resolve;
    });
    let currentPrimary: 'old' | 'replacement' = 'old';
    let synchronizedFallback: 'old' | 'replacement' | undefined;
    let sessionRequestCount = 0;
    const synchronizedAccounts: Array<'old' | 'replacement'> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount === 1) return Response.json({ authenticated: false });
        return Response.json(
          currentPrimary === 'replacement'
            ? REPLACEMENT_AUTHENTICATED_SESSION
            : AUTHENTICATED_SESSION,
        );
      }
      if (url === '/api/auth/embed/fallback' && init?.method === 'PUT') {
        const capturedPrimary = currentPrimary;
        synchronizedAccounts.push(capturedPrimary);
        if (synchronizedAccounts.length === 1) {
          const response = await initialSynchronization;
          synchronizedFallback = capturedPrimary;
          return response;
        }
        synchronizedFallback = capturedPrimary;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const popup = {
      closed: false,
      close: vi.fn(),
      focus: vi.fn(),
      location: { replace: vi.fn() },
    };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterLoginSubmit();
    await waitFor(() => {
      expect(synchronizedAccounts).toEqual(['old']);
    });

    currentPrimary = 'replacement';
    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: true,
        surface: 'embed',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      resolveInitialSynchronization?.(new Response(null, { status: 204 }));
      await initialSynchronization;
    });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
    });
    expect(synchronizedAccounts).toEqual(['old', 'replacement']);
    expect(synchronizedFallback).toBe('replacement');
    expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
  });

  it('commits the session synchronized after primary changes between discovery and fallback sync', async () => {
    pathname = '/embed/applause';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    let currentPrimary: 'old' | 'replacement' = 'old';
    let sessionRequestCount = 0;
    const synchronizedAccounts: Array<'old' | 'replacement'> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount === 1) return Response.json({ authenticated: false });
        const visibleSession = currentPrimary === 'old'
          ? AUTHENTICATED_SESSION
          : REPLACEMENT_AUTHENTICATED_SESSION;
        if (sessionRequestCount === 2) currentPrimary = 'replacement';
        return Response.json(visibleSession);
      }
      if (url === '/api/auth/embed/fallback' && init?.method === 'PUT') {
        synchronizedAccounts.push(currentPrimary);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterLoginSubmit();

    expect(await screen.findByText("Discord connected")).toBeInTheDocument();
    expect(synchronizedAccounts).toEqual(['replacement']);
    expect(screen.getByTestId('auth-session-key'))
      .toHaveTextContent(REPLACEMENT_AUTHENTICATED_SESSION.sessionKey);
  });

  it('keeps Safari third-party applause authenticated after adopting a primary session and reloading', async () => {
    pathname = '/embed/applause';
    let storageAccessGranted = false;
    const requestStorageAccess = vi.fn().mockImplementation(async () => {
      storageAccessGranted = true;
    });
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    let fallbackSynchronized = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(
          storageAccessGranted || fallbackSynchronized
            ? AUTHENTICATED_SESSION
            : { authenticated: false },
        );
      }
      if (String(input) === '/api/auth/embed/fallback') {
        expect(init?.method).toBe('PUT');
        fallbackSynchronized = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const firstPage = renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await clickDiscordLogin();
    await pollAfterLoginSubmit();

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
    });
    expect(submittedStarts).toHaveLength(1);
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
      method: 'POST',
    }));

    // WebKit resets active Storage Access on a top-level reload. The synced
    // partitioned fallback remains available to this third-party site.
    firstPage.unmount();
    storageAccessGranted = false;
    document.body.removeAttribute('data-auth-allowed');
    renderProvider();
    await userEvent.click(screen.getByRole('button', { name: 'require session' }));

    await waitFor(() => {
      expect(document.body).toHaveAttribute('data-auth-allowed', 'true');
    });
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/embed/fallback'))
      .toHaveLength(1);
  });

  it('synchronizes a persisted embed fallback and revalidates the primary session on focus', async () => {
    pathname = '/embed/v52/characters/example';
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(true),
    });
    const sessions = [
      AUTHENTICATED_SESSION,
      AUTHENTICATED_SESSION,
      { authenticated: false },
    ];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(sessions.shift());
      if (String(input) === '/api/auth/embed/fallback') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
    });
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^unauthenticated$/u);
    });

    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/embed/fallback'))
      .toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));
    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session'))
      .toHaveLength(3);
  });

  it('ignores an uncorrelated recovery error and lets the user close settings before starting a fresh consented attempt', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ authenticated: false }));
    const popup = { window: undefined as unknown, postMessage: vi.fn(), close: vi.fn() };
    popup.window = popup;
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();
    const previousRequestId = readDiscordStartRequest().requestId;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        // Invalid/expired OAuth state cannot prove a surface or request ID.
        data: encodeAuthResultMessage({ type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed' }),
        origin: window.location.origin,
        source: popup as unknown as Window,
      }));
    });

    expect(screen.getByRole('heading', { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: chrome('continueAfterAuthorization') })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: closeLabel }));
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    await clickDiscordLogin();
    expect(readDiscordStartRequest().requestId).not.toBe(previousRequestId);
    expect(submittedStarts).toHaveLength(2);
  });

  it('loads real settings quota and refreshes it when the same account signs in again', async () => {
    const channel = mockAuthSessionChannel();
    let activeStore: ApplauseStorePort | undefined;
    const sessions = [AUTHENTICATED_SESSION, {
      ...AUTHENTICATED_SESSION, sessionKey: 'test_auth_session_key_5678',
    }];
    const quotas = [137, 98];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(sessions.shift());
      if (String(input) === '/api/v1/characters/applause/quota') return quotaResponse(quotas.shift()!);
      throw new Error(`Unexpected request ${String(input)}`);
    });
    try {
      renderProvider(null, (store) => { activeStore = store; });
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
      expect(await screen.findByText('137', { exact: true })).toBeInTheDocument();
      await act(async () => channel.emitSessionChanged());
      expect(await screen.findByText('98', { exact: true })).toBeInTheDocument();
      expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session')).toHaveLength(2);
      expect(fetchMock.mock.calls.filter(([input]) => (
        String(input) === '/api/v1/characters/applause/quota'
      ))).toHaveLength(2);
    } finally {
      await act(async () => activeStore?.bindAuthSession(undefined));
      channel.restore();
    }
  });

  it('offers a new consent-gated login when applause reports an expired embed session', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const store = new InertApplauseStore();
    const bindAuthorization = vi.spyOn(store, 'bindAuthorization');
    renderProvider(store);

    act(() => {
      document.dispatchEvent(new CustomEvent(APPLAUSE_AUTH_REQUIRED_EVENT, {
        detail: { reason: 'expired' },
      }));
    });

    expect(await screen.findByRole('heading', { name: chrome('expiredLogin') })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: signInWithDiscord })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(bindAuthorization).toHaveBeenLastCalledWith();
  });

  it('keeps the notification login prompt distinct from applause login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ authenticated: false }));
    renderProvider(undefined, undefined, <><Probe /><NotificationBell /></>);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(await screen.findByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: closeLabel }));
    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    expect(await screen.findByRole('heading', { name: chrome('signInToApplaud') })).toBeInTheDocument();
  });

  it('restores the session and unread count before the first notification interaction', async () => {
    let resolveSession!: (response: Response) => void;
    const session = new Promise<Response>((resolve) => { resolveSession = resolve; });
    window.localStorage.clear();
    await startClockAtNotificationTime();
    stubNotificationSockets();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') return session;
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider(undefined, undefined, <NotificationBell />);

    expect(screen.getByRole('button', { name: 'Notifications' })).toBeDisabled();
    await act(async () => { resolveSession(Response.json(AUTHENTICATED_SESSION)); });
    await screen.findByRole('button', { name: 'Notifications' });
    await waitForNotificationSockets();

    const bell = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(bell);
    expect(await screen.findByRole('button', { name: /^Restored account notice/u })).toBeInTheDocument();
  });

  it('keeps Auth on an authenticated embed without starting a notification session', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    await startClockAtNotificationTime();
    const sockets = stubNotificationSockets();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      return new Promise<Response>(() => undefined);
    });
    renderProvider(undefined, undefined, <><Probe /><NotificationBell /></>);

    // Embeds confirm the session on demand instead of loading it on mount.
    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await waitFor(() => expect(screen.getByTestId('auth-session-key'))
      .toHaveTextContent(AUTHENTICATED_SESSION.sessionKey));
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    await clock.advance(NOTIFICATION_CONNECT_DELAY_MS);

    expect(notificationRequests(fetchMock)).toEqual([]);
    expect(sockets).toEqual([]);
  });

  it('starts and stops the notification session across normal and embed routes', async () => {
    window.localStorage.clear();
    await startClockAtNotificationTime();
    const sockets = stubNotificationSockets();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      return new Promise<Response>(() => undefined);
    });
    const store = new InertApplauseStore();
    const tree = () => (
      <ToastProvider>
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition><NotificationBell /></AuthClientComposition>
        </ApplauseProvider>
      </ToastProvider>
    );
    const openSockets = () => sockets.filter((socket) => !socket.closed);
    const view = render(tree(), { wrapper: clock.Provider });

    await screen.findByRole('button', { name: 'Notifications' });
    await waitForNotificationSockets();
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(openSockets().map(({ url }) => new URL(url).pathname)).toEqual([
      NOTIFICATION_PATHS.feed,
      NOTIFICATION_PATHS.user,
    ]);

    pathname = '/embed/applause';
    view.rerender(tree());
    await screen.findByRole('button', { name: 'Notifications' });
    await waitFor(() => expect(openSockets()).toEqual([]));

    pathname = '/v52';
    view.rerender(tree());
    // The badge returns from this account's cache before the new sockets open.
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(openSockets()).toEqual([]);
    await waitForNotificationSockets();
    expect(sockets).toHaveLength(4);
    expect(openSockets()).toHaveLength(2);
    expect(notificationRequests(fetchMock)).toEqual([]);
  });

  it('closes the session prompt when its iframe backdrop is clicked', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    expect(await screen.findByRole('heading', { name: chrome('signInToViewNotifications') })).toBeInTheDocument();

    const backdrop = document.querySelector<HTMLElement>('.c-dialog__overlay');
    await userEvent.click(backdrop!);

    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
  });

  it('keeps an unauthenticated long-press intent out of the applause store', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ authenticated: false }),
    );
    const storeFetch = vi.fn(() => new Promise<Response>(() => undefined));
    const store = new ApplauseStore({
      fetch: storeFetch as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      runner: clock.runner(),
    });
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthClientComposition>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthClientComposition>
      </ApplauseProvider>,
      { wrapper: clock.Provider },
    );
    const button = screen.getByRole('button', { name: "Applaud 林若悠" });

    fireEvent.pointerDown(button, {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
    });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(button);

    expect(await screen.findByRole('heading', { name: chrome('signInToApplaud') })).toBeInTheDocument();
    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
    expect(storeFetch).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves a released touch short press across competing interactions while restoring a session', async () => {
    const { resolveSession, store } = createPendingSessionApplauseStore();

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthClientComposition>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthClientComposition>
      </ApplauseProvider>,
      { wrapper: clock.Provider },
    );
    const button = screen.getByRole('button', { name: "Applaud 林若悠" });

    fireEvent.pointerDown(button, {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
    });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: 'touch' });
    // Non-hover pointers must leave their target after pointerup. The
    // released short press remains committed while session discovery runs.
    fireEvent.pointerLeave(button, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(button);

    fireEvent.pointerDown(document.body, {
      button: 0,
      isPrimary: true,
      pointerId: 2,
      pointerType: 'touch',
    });
    act(() => claimApplauseLongPress('another-applause-control'));

    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);

    await act(async () => {
      resolveSession(Response.json(AUTHENTICATED_SESSION));
    });
    await clock.advance(0);

    await waitFor(() => expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1));
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls') ?? ''))
      .toBeInTheDocument();
  });

  it('still lets a competing control cancel an unreleased press during session restoration', async () => {
    const { resolveSession, store } = createPendingSessionApplauseStore();

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthClientComposition>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthClientComposition>
      </ApplauseProvider>,
      { wrapper: clock.Provider },
    );
    const button = screen.getByRole('button', { name: "Applaud 林若悠" });

    fireEvent.pointerDown(button, {
      button: 0,
      isPrimary: true,
      pointerId: 3,
      pointerType: 'touch',
    });
    act(() => claimApplauseLongPress('another-applause-control'));

    await act(async () => {
      resolveSession(Response.json(AUTHENTICATED_SESSION));
    });
    await clock.advance(0);
    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
  });

  it('preserves the first long press while lazily restoring an existing session', async () => {
    const { resolveSession, store } = createPendingSessionApplauseStore();

    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthClientComposition>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthClientComposition>
      </ApplauseProvider>,
      { wrapper: clock.Provider },
    );
    const button = screen.getByRole('button', { name: "Applaud 林若悠" });

    fireEvent.pointerDown(button, {
      button: 0,
      isPrimary: true,
      pointerId: 2,
      pointerType: 'touch',
    });
    await clock.advance(400);

    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);

    await act(async () => {
      resolveSession(Response.json(AUTHENTICATED_SESSION));
    });
    await clock.advance(0);

    await waitFor(() => expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1));
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls') ?? ''))
      .toBeInTheDocument();

    fireEvent.pointerUp(button, { pointerId: 2, pointerType: 'touch' });
    fireEvent.click(button);
    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
  });

  it('passively reuses an authenticated embed session before opening auth UI', async () => {
    pathname = '/embed/v52/characters/example';
    const requestStorageAccess = vi.fn(async () => undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require session' }));
    await waitFor(() => expect(document.body.dataset.authAllowed).toBe('true'));
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/auth/embed/bootstrap',
      expect.anything(),
    );
    expect(screen.queryByRole('heading', { name: chrome('signInToViewNotifications') })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Settings" })).not.toBeInTheDocument();
  });
});
