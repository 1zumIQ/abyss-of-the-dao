import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_POPUP_MESSAGE_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeAuthResultMessage,
  encodeBoundDpopAttempt,
  type AuthResultChannelMessage,
  type AuthSessionResponse,
  type DpopAttemptCreateResponse,
  type DpopAttemptResultResponse,
  type ExternalAuthAttemptCreateResponse,
  type ExternalAuthAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import { createBrowserAuthFacade, type BrowserAuthFacade } from './facade';
import type {
  AuthHttpResult,
  AuthWindowMessage,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from './ports';
import type { AuthSurface, BrowserAuthLoginResult } from './types';

const AUTHENTICATED_SESSION = {
  authenticated: true,
  profile: {
    username: 'dao_user',
    displayName: '道友',
    avatarUrl: null,
  },
  sessionKey: 'test_auth_session_key_1234',
  expiresAt: '2026-08-12T08:00:00.000Z',
} as const satisfies AuthSessionResponse;

const REPLACEMENT_SESSION = {
  ...AUTHENTICATED_SESSION,
  profile: {
    ...AUTHENTICATED_SESSION.profile,
    username: 'replacement_user',
  },
  sessionKey: 'replacement_auth_session_key_5678',
} as const satisfies AuthSessionResponse;

const AUTH_ATTEMPT_TIMEOUT_MS = 5 * 60 * 1_000;
const UNAUTHENTICATED_SESSION = {
  authenticated: false,
  reason: 'cookie-missing',
} as const satisfies AuthSessionResponse;

function success<Value>(value: Value): AuthHttpResult<Value> {
  return { kind: 'success', value };
}

function createHarness() {
  const popup = { closed: false };
  let popupResult: AuthWindowMessage | undefined;
  let resultChannel: AuthResultChannelMessage | undefined;
  let onWindowMessage: ((message: AuthWindowMessage) => void) | undefined;
  let onResultChannel: ((message: AuthResultChannelMessage) => void) | undefined;
  let onSessionBroadcast: (() => void) | undefined;
  let onVisible: (() => void) | undefined;
  let externalBridge: ExternalAuthBridge | null = null;
  let embedded = false;
  let visible = true;
  let prefersRedirect = false;
  let storedResult: ReturnType<
    BrowserAuthPorts['navigation']['readStoredRedirectResult']
  > = null;

  const readSession = vi.fn<
    BrowserAuthPorts['http']['readSession']
  >(async () => success(AUTHENTICATED_SESSION));
  const bootstrapEmbedSession = vi.fn<
    BrowserAuthPorts['http']['bootstrapEmbedSession']
  >(async () => success(undefined));
  const probeEmbedCookie = vi.fn<
    BrowserAuthPorts['http']['probeEmbedCookie']
  >(async () => success('available'));
  const synchronizeEmbedFallback = vi.fn<
    BrowserAuthPorts['http']['synchronizeEmbedFallback']
  >(async () => success(undefined));
  const logout = vi.fn<
    BrowserAuthPorts['http']['logout']
  >(async () => success(undefined));
  const createExternalAttempt = vi.fn<
    BrowserAuthPorts['http']['createExternalAttempt']
  >(async () => success({
    attemptId: 'a'.repeat(32),
    pollSecret: 's'.repeat(43),
    expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
    startUrl: 'https://wiki.example/api/auth/discord/start?mode=external',
  } satisfies ExternalAuthAttemptCreateResponse));
  const pollExternalAttempt = vi.fn<
    BrowserAuthPorts['http']['pollExternalAttempt']
  >(async () => success({
    status: 'succeeded',
  } satisfies ExternalAuthAttemptResultResponse));
  const createDpopAttempt = vi.fn<
    BrowserAuthPorts['http']['createDpopAttempt']
  >(async (attempt) => success({
    attempt,
    pollSecret: 'p'.repeat(43),
    expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
    startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`,
  } satisfies DpopAttemptCreateResponse));
  const pollDpopAttempt = vi.fn<
    BrowserAuthPorts['http']['pollDpopAttempt']
  >(async (attempt) => success({
    status: 'succeeded',
    attempt,
    accessToken: 'dpop-access-token-value',
    expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
  } satisfies DpopAttemptResultResponse));
  const createDpopKey = vi.fn<
    BrowserAuthPorts['dpop']['createKey']
  >(async () => success({
    key: {
      privateKey: {} as CryptoKey,
      publicJwk: {
        kty: 'EC',
        crv: 'P-256',
        x: 'x'.repeat(43),
        y: 'y'.repeat(43),
      },
    },
    jkt: 'j'.repeat(43),
  }));
  const createDpopProof = vi.fn<
    BrowserAuthPorts['dpop']['createProof']
  >(async () => success('signed-dpop-proof'));
  const dpopRequest = vi.fn<
    BrowserAuthPorts['dpop']['request']
  >(async () => new Response(null, { status: 204 }));
  const storageAccessRequest = vi.fn<
    BrowserAuthPorts['storageAccess']['request']
  >(async () => ({ attempted: false, granted: false }));
  const storageAccessQuery = vi.fn<
    BrowserAuthPorts['storageAccess']['query']
  >(async () => false);
  const openPopup = vi.fn<
    BrowserAuthPorts['navigation']['openPopup']
  >(() => popup);
  const reservePopup = vi.fn<
    BrowserAuthPorts['navigation']['reservePopup']
  >(() => popup);
  const navigatePopup = vi.fn<
    BrowserAuthPorts['navigation']['navigatePopup']
  >(() => true);
  const closePopup = vi.fn<
    BrowserAuthPorts['navigation']['closePopup']
  >((handle) => {
    if (handle === popup) popup.closed = true;
  });
  const assign = vi.fn<BrowserAuthPorts['navigation']['assign']>();
  const storePendingRedirect = vi.fn<
    BrowserAuthPorts['navigation']['storePendingRedirect']
  >();
  const openExternal = vi.fn<
    BrowserAuthPorts['externalBrowser']['open']
  >(() => true);
  const broadcast = vi.fn<
    BrowserAuthPorts['sessionBroadcast']['broadcast']
  >();

  const ports: BrowserAuthPorts = {
    dpop: {
      isSupported: () => true,
      createKey: createDpopKey,
      createProof: createDpopProof,
      request: dpopRequest,
    },
    http: {
      readSession,
      probeEmbedCookie,
      bootstrapEmbedSession,
      synchronizeEmbedFallback,
      logout,
      createExternalAttempt,
      pollExternalAttempt,
      createDpopAttempt,
      pollDpopAttempt,
    },
    navigation: {
      currentOrigin: () => 'https://wiki.example',
      currentReturnTo: () => '/v52?tab=auth#account',
      prefersRedirect: () => prefersRedirect,
      createRequestId: () => 'r'.repeat(32),
      createStartUrl: (surface, mode, returnTo, requestId) => (
        `https://wiki.example/api/auth/discord/start?surface=${surface}`
        + `&mode=${mode}&returnTo=${encodeURIComponent(returnTo)}`
        + (requestId ? `&requestId=${requestId}` : '')
      ),
      reservePopup,
      navigatePopup,
      openPopup,
      focusPopup: vi.fn(),
      closePopup,
      isPopupClosed: (handle) => handle === null || (handle as typeof popup).closed,
      isPopupSource: (handle, source) => handle === source,
      assign,
      storePendingRedirect,
      readStoredRedirectResult: () => storedResult,
      subscribeWindowMessages(listener) {
        onWindowMessage = listener;
        if (popupResult) listener(popupResult);
        return () => {
          if (onWindowMessage === listener) onWindowMessage = undefined;
        };
      },
      subscribeResultChannel(listener) {
        onResultChannel = listener;
        if (resultChannel) listener(resultChannel);
        return () => {
          if (onResultChannel === listener) onResultChannel = undefined;
        };
      },
    },
    storageAccess: {
      query: storageAccessQuery,
      request: storageAccessRequest,
    },
    externalBrowser: {
      currentCapability: () => externalBridge,
      open: openExternal,
      subscribeCapability: () => () => undefined,
    },
    sessionBroadcast: {
      broadcast,
      subscribe(listener) {
        onSessionBroadcast = listener;
        return () => {
          if (onSessionBroadcast === listener) onSessionBroadcast = undefined;
        };
      },
    },
    lifecycle: {
      isEmbeddedContext: () => embedded,
      isVisible: () => visible,
      subscribeVisible(listener) {
        onVisible = listener;
        return () => {
          if (onVisible === listener) onVisible = undefined;
        };
      },
    },
    clock: {
      now: Date.now,
      setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      delay(delayMs, signal) {
        return new Promise((resolve, reject) => {
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }
          const onAbort = () => {
            clearTimeout(timer);
            reject(signal.reason);
          };
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          }, delayMs);
          signal.addEventListener('abort', onAbort, { once: true });
        });
      },
    },
  };

  return {
    ports,
    popup,
    readSession,
    bootstrapEmbedSession,
    probeEmbedCookie,
    synchronizeEmbedFallback,
    storageAccessRequest,
    openPopup,
    reservePopup,
    navigatePopup,
    closePopup,
    assign,
    storePendingRedirect,
    createExternalAttempt,
    pollExternalAttempt,
    createDpopAttempt,
    pollDpopAttempt,
    createDpopKey,
    createDpopProof,
    dpopRequest,
    openExternal,
    broadcast,
    setEmbedded(value: boolean) {
      embedded = value;
    },
    setVisible(value: boolean) {
      visible = value;
    },
    setPrefersRedirect(value: boolean) {
      prefersRedirect = value;
    },
    setExternalBridge(value: ExternalAuthBridge | null) {
      externalBridge = value;
    },
    setStoredResult(
      value: ReturnType<BrowserAuthPorts['navigation']['readStoredRedirectResult']>,
    ) {
      storedResult = value;
    },
    emitWindowMessage(message: AuthWindowMessage) {
      onWindowMessage?.(message);
    },
    emitResultChannel(message: AuthResultChannelMessage) {
      onResultChannel?.(message);
    },
    emitSessionBroadcast() {
      onSessionBroadcast?.();
    },
    emitVisible() {
      onVisible?.();
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

const activeFacades: BrowserAuthFacade[] = [];

function startFacade(
  harness: ReturnType<typeof createHarness>,
  surface: AuthSurface = 'wiki-top-level',
  embedCookieStrategy: 'assume-available' | 'probe-on-login' = 'assume-available',
) {
  const facade = createBrowserAuthFacade({
    surface,
    embedCookieStrategy,
    ports: harness.ports,
  });
  const results: BrowserAuthLoginResult[] = [];
  facade.subscribeLoginResults((result) => results.push(result));
  facade.start();
  activeFacades.push(facade);
  return { facade, results };
}

describe('browser Auth facade characterization', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-23T08:00:00.000Z'));
  });

  afterEach(() => {
    for (const facade of activeFacades.splice(0)) facade.stop();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('preserves top-level redirect navigation and the full returnTo location', () => {
    const harness = createHarness();
    harness.setPrefersRedirect(true);
    const { facade, results } = startFacade(harness);

    facade.startLogin('settings');

    expect(harness.storePendingRedirect).toHaveBeenCalledWith({
      surface: 'settings',
      returnTo: '/v52?tab=auth#account',
    });
    expect(harness.assign).toHaveBeenCalledWith(expect.stringContaining(
      'surface=settings&mode=redirect&returnTo=%2Fv52%3Ftab%3Dauth%23account',
    ));
    expect(harness.openPopup).not.toHaveBeenCalled();
    expect(results).toEqual([{ kind: 'redirected', intent: 'settings' }]);
  });

  it('keeps the current Workshop document alive even when the browser prefers redirect', () => {
    const harness = createHarness();
    harness.setPrefersRedirect(true);
    const { facade } = startFacade(harness, 'workshop-top-level');

    facade.startLogin('prompt', { returnTo: '/workshop/dashboard?tab=drafts#current' });

    expect(harness.openPopup).toHaveBeenCalledWith(expect.stringContaining(
      'surface=prompt&mode=popup&returnTo=%2Fworkshop%2Fdashboard%3Ftab%3Ddrafts%23current',
    ));
    expect(harness.assign).not.toHaveBeenCalled();
    expect(harness.storePendingRedirect).not.toHaveBeenCalled();
  });

  it('accepts a popup result only from the exact origin and popup source', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness);
    facade.startLogin('settings');
    const result = encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
      surface: 'settings',
    });

    harness.emitWindowMessage({
      data: result,
      origin: 'https://attacker.example',
      source: harness.popup,
    });
    harness.emitWindowMessage({
      data: result,
      origin: 'https://wiki.example',
      source: {},
    });
    harness.emitWindowMessage({
      data: {
        schemaVersion: AUTH_BROWSER_SCHEMA_VERSION + 1,
        data: result,
      },
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();
    expect(harness.readSession).not.toHaveBeenCalled();
    expect(results).toEqual([]);

    harness.emitWindowMessage({
      data: result,
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();

    expect(harness.readSession).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      intent: 'settings',
      context: {
        transport: 'primary-cookie',
        authorizationClass: 'full-session',
      },
    });
  });

  it('keeps embed bootstrap fallback behind the accepted OAuth grant', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt');
    expect(harness.storageAccessRequest).toHaveBeenCalledTimes(1);
    expect(harness.openPopup).toHaveBeenCalledTimes(1);
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();

    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'embed-grant',
      }),
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();

    expect(harness.bootstrapEmbedSession).toHaveBeenCalledWith(
      'embed-grant',
      expect.any(AbortSignal),
    );
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: { transport: 'embed-cookie' },
    });
  });

  it('adopts a granted primary Storage Access session before fallback bootstrap', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    harness.storageAccessRequest.mockResolvedValue({
      attempted: true,
      granted: true,
    } satisfies StorageAccessResult);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt');
    await flushMicrotasks();

    expect(harness.synchronizeEmbedFallback).toHaveBeenCalledTimes(1);
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();
    expect(harness.closePopup).toHaveBeenCalledWith(harness.popup);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: { transport: 'embed-cookie' },
    });
  });

  it('uses the verified external-browser capability without requesting Storage Access', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    const bridge = {
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    };
    harness.setExternalBridge(bridge);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.storageAccessRequest).not.toHaveBeenCalled();
    expect(harness.openPopup).not.toHaveBeenCalled();
    expect(harness.createExternalAttempt).toHaveBeenCalledTimes(1);
    expect(harness.openExternal).toHaveBeenCalledWith(
      bridge,
      'https://wiki.example/api/auth/discord/start?mode=external',
    );
    expect(harness.pollExternalAttempt).toHaveBeenCalledWith(
      'a'.repeat(32),
      's'.repeat(43),
      expect.any(AbortSignal),
    );
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: { transport: 'embed-cookie' },
    });
  });

  it('cancels the active generation and ignores its late popup result', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');

    facade.cancelLogin();
    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'late-grant',
      }),
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();

    expect(harness.closePopup).toHaveBeenCalledWith(harness.popup);
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
  });

  it('terminates an embed attempt at its deadline and rejects later success', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');

    await vi.advanceTimersByTimeAsync(AUTH_ATTEMPT_TIMEOUT_MS);
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'retryable',
        stage: 'result-poll',
        reason: 'deadline-exceeded',
      },
    });
    expect(harness.closePopup).toHaveBeenCalledWith(harness.popup);

    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        ok: true,
        surface: 'embed',
        grant: 'too-late',
      }),
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();
    expect(results).toHaveLength(1);
  });

  it('revalidates an authenticated embed only when it returns visible', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    harness.readSession
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(REPLACEMENT_SESSION));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.loadSession();

    harness.setVisible(false);
    harness.emitVisible();
    await flushMicrotasks();
    expect(harness.readSession).toHaveBeenCalledTimes(1);

    harness.setVisible(true);
    harness.emitVisible();
    await flushMicrotasks();
    expect(harness.readSession).toHaveBeenCalledTimes(2);
    expect(facade.getSnapshot().session?.sessionKey)
      .toBe(REPLACEMENT_SESSION.sessionKey);
  });

  it('keeps the newer session when an older request generation arrives late', async () => {
    const harness = createHarness();
    let resolveOld: ((value: AuthHttpResult<AuthSessionResponse>) => void) | undefined;
    harness.readSession
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveOld = resolve;
      }))
      .mockResolvedValueOnce(success(REPLACEMENT_SESSION));
    const { facade } = startFacade(harness);

    const oldRequest = facade.loadSession();
    const newRequest = facade.loadSession({ force: true });
    await expect(newRequest).resolves.toMatchObject({
      kind: 'authenticated',
      session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
    resolveOld?.(success(AUTHENTICATED_SESSION));
    await expect(oldRequest).resolves.toMatchObject({
      kind: 'authenticated',
      session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
    expect(facade.getSnapshot().session?.sessionKey)
      .toBe(REPLACEMENT_SESSION.sessionKey);
  });

  it('restores a validated redirect result without an eager anonymous session read', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_POPUP_MESSAGE_TYPE,
      ok: true,
      surface: 'settings',
    });
    const { results } = startFacade(harness);
    expect(harness.readSession).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();

    expect(harness.readSession).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      intent: 'settings',
    });
  });

  it('validates an existing Workshop iframe credential without running a probe', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
      'probe-on-login',
    );

    facade.startLogin('settings', { returnTo: '/workshop/drafts/active?tab=assets' });
    await flushMicrotasks();

    expect(harness.reservePopup).toHaveBeenCalledTimes(1);
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
    expect(harness.navigatePopup).not.toHaveBeenCalled();
    expect(harness.closePopup).toHaveBeenCalledWith(harness.popup);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: {
        transport: 'embed-cookie',
        authorizationClass: 'full-session',
      },
    });
  });

  it('probes only after an invalid Workshop iframe credential and then starts Cookie OAuth', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
      'probe-on-login',
    );

    facade.startLogin('settings', {
      returnTo: '/workshop/drafts/active?tab=assets#entry',
    });
    await flushMicrotasks();

    expect(harness.readSession).toHaveBeenCalledTimes(1);
    expect(harness.probeEmbedCookie).toHaveBeenCalledTimes(1);
    expect(harness.navigatePopup).toHaveBeenCalledWith(
      harness.popup,
      expect.stringContaining(
        'surface=embed&mode=popup&returnTo=%2Fworkshop%2Fdrafts%2Factive%3Ftab%3Dassets%23entry',
      ),
    );
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
  });

  it('stops before OAuth on explicit Cookie unavailability and does not cache it', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
      'probe-on-login',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
      presentation: {
        actions: ['open-top-level-workshop'],
      },
    });
    expect(harness.navigatePopup).not.toHaveBeenCalled();
    expect(harness.closePopup).toHaveBeenCalledWith(harness.popup);

    harness.popup.closed = false;
    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(harness.probeEmbedCookie).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
  });

  it('preserves a probe failure classification and never starts OAuth', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'terminal',
        stage: 'capability-probe',
        reason: 'unsupported-schema',
      },
    });
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
      'probe-on-login',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'capability-probe',
        reason: 'unsupported-schema',
      },
    });
    expect(harness.navigatePopup).not.toHaveBeenCalled();
  });

  it('selects a bound DPoP consumer only after a fresh session miss and explicit Cookie miss', async () => {
    const harness = createHarness();
    harness.setEmbedded(true);
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.readSession).toHaveBeenCalledTimes(1);
    expect(harness.probeEmbedCookie).toHaveBeenCalledTimes(1);
    expect(harness.createDpopKey).toHaveBeenCalledTimes(1);
    expect(harness.createDpopAttempt).toHaveBeenCalledWith(
      encodeBoundDpopAttempt({
        attemptId: 'r'.repeat(32),
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        jkt: 'j'.repeat(43),
      }),
      expect.any(AbortSignal),
    );
    expect(harness.openExternal).toHaveBeenCalledWith(
      expect.objectContaining({ bridgeId: 'b'.repeat(32) }),
      expect.stringContaining('mode=dpop'),
    );
    expect(results[0]).toMatchObject({
      kind: 'authorized',
      context: {
        kind: 'dpop-consumer',
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      },
    });
    expect(facade.getSnapshot().consumerAuthorizations).toHaveLength(1);
  });

  it('does not choose DPoP for probe network/schema failures or an ordinary Wiki iframe', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'retryable',
        stage: 'capability-probe',
        reason: 'network',
      },
    });
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'capability-probe',
        reason: 'network',
      },
    });
    expect(harness.createDpopKey).not.toHaveBeenCalled();
    expect(harness.createDpopAttempt).not.toHaveBeenCalled();
  });

  it('adds a fresh proof only to the fixed consumer request and drops it on logout', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota?characterId=52',
    );
    expect(harness.createDpopProof).toHaveBeenCalledWith(
      expect.any(Object),
      {
        accessToken: 'dpop-access-token-value',
        method: 'GET',
        url: 'https://wiki.example/api/v1/characters/applause/quota?characterId=52',
      },
    );
    expect(harness.dpopRequest).toHaveBeenCalledWith(
      'https://wiki.example/api/v1/characters/applause/quota?characterId=52',
      expect.objectContaining({
        credentials: 'omit',
        headers: expect.any(Headers),
      }),
    );
    const headers = harness.dpopRequest.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('DPoP dpop-access-token-value');
    expect(headers.get('DPoP')).toBe('signed-dpop-proof');

    await facade.logout();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('rejects a create response whose server binding differs from the current key', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    harness.createDpopAttempt.mockImplementationOnce(async (attempt) => success({
      attempt: encodeBoundDpopAttempt({
        ...attempt.data,
        jkt: 'x'.repeat(43),
      }),
      pollSecret: 'p'.repeat(43),
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`,
    }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'attempt-create',
        reason: 'invalid-credential',
      },
    });
    expect(harness.openExternal).not.toHaveBeenCalled();
    expect(harness.pollDpopAttempt).not.toHaveBeenCalled();
  });

  it('ignores a late DPoP create result from a replaced generation', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    let resolveOld: ((result: AuthHttpResult<DpopAttemptCreateResponse>) => void) | undefined;
    harness.createDpopAttempt.mockImplementationOnce((_attempt) => (
      new Promise((resolve) => {
        resolveOld = resolve;
      })
    ));
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    expect(resolveOld).toBeDefined();

    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    resolveOld?.(success({
      attempt: encodeBoundDpopAttempt({
        attemptId: 'o'.repeat(32),
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        jkt: 'j'.repeat(43),
      }),
      pollSecret: 'p'.repeat(43),
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${'o'.repeat(32)}`,
    }));
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ kind: 'authorized' });
    expect(harness.pollDpopAttempt).toHaveBeenCalledTimes(1);
  });

  it('prefers a newly valid Cookie session and removes the DPoP authorization', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startConsumerLogin(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    await facade.loadSession({ force: true });
    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.createDpopProof).not.toHaveBeenCalled();
    expect(harness.dpopRequest).toHaveBeenLastCalledWith(
      'https://wiki.example/api/v1/characters/applause/quota',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('rejects a Workshop returnTo outside the constrained route tree', () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness, 'workshop-top-level');

    facade.startLogin('settings', { returnTo: '/api/auth/logout' });

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'navigation',
        reason: 'invalid-request',
      },
    });
    expect(harness.openPopup).not.toHaveBeenCalled();
    expect(harness.assign).not.toHaveBeenCalled();
  });
});
