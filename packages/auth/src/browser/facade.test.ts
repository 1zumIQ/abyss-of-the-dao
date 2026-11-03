import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  decodeDpopTokenExchangeError,
  encodeAuthResultMessage,
  encodeBoundDpopAttempt,
  type AuthResultChannelMessage,
  type AuthSessionResponse,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptCreateResponse,
  type DpopAttemptResultResponse,
  type ExternalAuthAttemptCreateResponse,
  type ExternalAuthAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import { createBrowserAuthFacade, type BrowserAuthFacade } from './facade';
import type {
  AuthDpopPersistentState,
  AuthHttpResult,
  AuthWindowMessage,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from './ports';
import type { AuthAdapterFailure, AuthSurface, BrowserAuthLoginResult } from './types';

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
const EXTERNAL_AUTH_START_URL = `https://wiki.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${'a'.repeat(32)}`;
const WORKSHOP_EXTERNAL_AUTH_START_URL = `https://wiki.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fworkshop%2Fdrafts%2Factive&attemptId=${'a'.repeat(32)}`;
const UNAUTHENTICATED_SESSION = {
  authenticated: false,
  reason: 'cookie-missing',
} as const satisfies AuthSessionResponse;

function encodedJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function dpopGrant(
  jkt = 'j'.repeat(43),
  consumerPolicyIds: readonly (
    | typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID
    | typeof WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID
  )[] = [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
  issuedAt = Math.floor(Date.now() / 1_000),
): string {
  return [
    encodedJson({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encodedJson({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:preview',
      aud: DPOP_GRANT_AUDIENCE,
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      consumerPolicyIds,
      cnf: { jkt },
    }),
    'signature',
  ].join('.');
}

function persistentDpopState(
  generation = '00000000-0000-4000-8000-000000000002',
  consumerPolicyIds: readonly (
    | typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID
    | typeof WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID
  )[] = [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
  issuedAt = Math.floor(Date.now() / 1_000),
): AuthDpopPersistentState {
  return {
    schemaVersion: 2,
    generation,
    credential: {
      privateKey: {} as CryptoKey,
      publicJwk: {
        kty: 'EC',
        crv: 'P-256',
        x: 'x'.repeat(43),
        y: 'y'.repeat(43),
      },
      grant: dpopGrant('j'.repeat(43), consumerPolicyIds, issuedAt),
    },
  };
}

function success<Value>(value: Value): AuthHttpResult<Value> {
  return { kind: 'success', value };
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((next) => {
    resolve = next;
  });
  return { promise, resolve };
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
  let visible = true;
  let prefersRedirect = false;
  let storedResult: ReturnType<
    BrowserAuthPorts['navigation']['readStoredRedirectResult']
  > = null;
  let dpopState: AuthDpopPersistentState = {
    schemaVersion: 2,
    generation: '00000000-0000-4000-8000-000000000001',
    credential: null,
  };
  let dpopGeneration = 1;
  let dpopStorageSupported = true;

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
    startUrl: EXTERNAL_AUTH_START_URL,
  } satisfies ExternalAuthAttemptCreateResponse));
  const openFailureListeners = new Set<() => void>();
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
    grant: dpopGrant(),
  } satisfies DpopAttemptResultResponse));
  const exchangeDpopToken = vi.fn<
    BrowserAuthPorts['http']['exchangeDpopToken']
  >(async (request) => ({
    kind: 'success',
    value: {
      consumerPolicyId: request.consumerPolicyId,
      tokenType: 'DPoP',
      accessToken: 'access.header.signature',
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
    },
  }));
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
  const submitLoginForm = vi.fn(() => true);
  const submitAuthAttempt = vi.fn(() => true);
  const closePopup = vi.fn<
    BrowserAuthPorts['navigation']['closePopup']
  >((handle) => {
    if (handle === popup) popup.closed = true;
  });
  const storePendingRedirect = vi.fn<
    BrowserAuthPorts['navigation']['storePendingRedirect']
  >();
  const openExternal = vi.fn<
    BrowserAuthPorts['externalBrowser']['open']
  >(() => true);
  const broadcast = vi.fn<
    BrowserAuthPorts['sessionBroadcast']['broadcast']
  >();
  const readDpopStorage = vi.fn<
    BrowserAuthPorts['dpopStorage']['read']
  >(async () => ({ kind: 'success', state: dpopState }));
  const writeDpopCredential = vi.fn<
    BrowserAuthPorts['dpopStorage']['writeCredential']
  >(async (expectedGeneration, credential) => {
    if (dpopState.generation !== expectedGeneration) {
      return { kind: 'superseded', state: dpopState };
    }
    dpopGeneration += 1;
    dpopState = {
      schemaVersion: 2,
      generation: `00000000-0000-4000-8000-${String(dpopGeneration).padStart(12, '0')}`,
      credential,
    };
    return { kind: 'committed', state: dpopState };
  });
  const clearDpopStorage = vi.fn<
    BrowserAuthPorts['dpopStorage']['clear']
  >(async (expectedGeneration) => {
    if (
      expectedGeneration !== undefined
      && dpopState.generation !== expectedGeneration
    ) {
      return { kind: 'superseded', state: dpopState };
    }
    dpopGeneration += 1;
    dpopState = {
      schemaVersion: 2,
      generation: `00000000-0000-4000-8000-${String(dpopGeneration).padStart(12, '0')}`,
      credential: null,
    };
    return { kind: 'committed', state: dpopState };
  });

  const ports: BrowserAuthPorts = {
    dpop: {
      isSupported: () => true,
      createKey: createDpopKey,
      createProof: createDpopProof,
      request: dpopRequest,
    },
    dpopStorage: {
      isSupported: () => dpopStorageSupported,
      read: readDpopStorage,
      writeCredential: writeDpopCredential,
      clear: clearDpopStorage,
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
      exchangeDpopToken,
    },
    navigation: {
      currentOrigin: () => 'https://wiki.example',
      currentReturnTo: () => '/v52?tab=auth#account',
      prefersRedirect: () => prefersRedirect,
      createRequestId: () => 'r'.repeat(32),
      submitLoginForm,
      submitAuthAttempt,
      popupSource: (source) => source === popup ? popup : null,
      closePopup,
      isPopupClosed: (handle) => handle === null || (handle as typeof popup).closed,
      isPopupSource: (handle, source) => handle === source,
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
      request(onResult) {
        const result = storageAccessRequest();
        if (onResult) void result.then(onResult);
        return result;
      },
    },
    externalBrowser: {
      openWorkshop: vi.fn(() => false),
      currentCapability: () => externalBridge,
      open: openExternal,
      subscribeCapability: () => () => undefined,
      subscribeOpenFailure: (_bridge, listener) => {
        openFailureListeners.add(listener);
        return () => openFailureListeners.delete(listener);
      },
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
    submitLoginForm,
    submitAuthAttempt,
    ports,
    popup,
    readSession,
    bootstrapEmbedSession,
    probeEmbedCookie,
    synchronizeEmbedFallback,
    storageAccessRequest,
    storageAccessQuery,
    closePopup,
    storePendingRedirect,
    createExternalAttempt,
    pollExternalAttempt,
    createDpopAttempt,
    pollDpopAttempt,
    logout,
    createDpopKey,
    createDpopProof,
    dpopRequest,
    exchangeDpopToken,
    readDpopStorage,
    writeDpopCredential,
    clearDpopStorage,
    openExternal,
    broadcast,
    reportHostOpenFailure() {
      for (const listener of [...openFailureListeners]) listener();
    },
    openFailureListenerCount: () => openFailureListeners.size,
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
    setDpopState(value: AuthDpopPersistentState) {
      dpopState = value;
    },
    getDpopState() {
      return dpopState;
    },
    setDpopStorageSupported(value: boolean) {
      dpopStorageSupported = value;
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
  for (let index = 0; index < 50; index += 1) {
    await Promise.resolve();
  }
}

const activeFacades: BrowserAuthFacade[] = [];

function startFacade(
  harness: ReturnType<typeof createHarness>,
  surface: AuthSurface = 'wiki-top-level',
  adoptGrantedStorageAccessOnStart = true,
  onFailure?: (failure: AuthAdapterFailure) => void,
) {
  const facade = createBrowserAuthFacade({
    surface,
    ports: harness.ports,
    adoptGrantedStorageAccessOnStart,
    onFailure,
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

  it('allows initially blocked Safari storage to reach login and submits immediately after its grant', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({ kind: 'failure', failure: {
      kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed',
    } });
    const storage = deferred<StorageAccessResult>();
    harness.storageAccessRequest.mockReturnValue(storage.promise);
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID)).resolves.toMatchObject({ kind: 'unauthenticated' });
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    expect(harness.storageAccessRequest).toHaveBeenCalledOnce();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    harness.readSession.mockImplementation(() => new Promise(() => undefined));
    storage.resolve({ attempted: true, granted: true });
    await flushMicrotasks();
    expect(harness.submitLoginForm).toHaveBeenCalledWith({
      surface: 'embed', mode: 'popup', requestId: 'r'.repeat(32),
      returnTo: '/v52?tab=auth#account', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
    expect(results).toEqual([]);
  });

  it('starts top-level OAuth with native POST navigation without an HTTP preflight', () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    facade.startLogin('settings');
    expect(harness.submitLoginForm).toHaveBeenCalledWith(expect.objectContaining({ mode: 'popup', surface: 'settings' }));
  });

  it.each([
    {
      surface: 'wiki-top-level',
      intent: 'settings',
      returnTo: undefined,
      expectedReturnTo: '/v52?tab=auth#account',
      consumerPolicyId: undefined,
    },
    {
      surface: 'workshop-top-level',
      intent: 'prompt',
      returnTo: '/workshop/dashboard?tab=drafts#current',
      expectedReturnTo: '/workshop/dashboard?tab=drafts#current',
      consumerPolicyId: undefined,
    },
    {
      surface: 'workshop-top-level',
      intent: 'prompt',
      returnTo: '/workshop/packages/example',
      expectedReturnTo: '/workshop/packages/example',
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    },
  ] as const)('preserves $surface redirect navigation ($consumerPolicyId)', async ({
    surface, intent, returnTo, expectedReturnTo, consumerPolicyId,
  }) => {
    const harness = createHarness();
    harness.setPrefersRedirect(true);
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, surface);

    facade.startLogin(intent, { consumerPolicyId, returnTo });
    await flushMicrotasks();

    expect(harness.storePendingRedirect).toHaveBeenCalledWith({
      surface: intent,
      returnTo: expectedReturnTo,
    });
    expect(harness.submitLoginForm).toHaveBeenCalledExactlyOnceWith({
      surface: intent,
      mode: 'redirect',
      returnTo: expectedReturnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    expect(results).toEqual([{ kind: 'redirected', intent }]);
  });

  it('keeps desktop Workshop login in a popup', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', { returnTo: '/workshop/dashboard' });
    expect(harness.submitLoginForm).toHaveBeenCalledExactlyOnceWith({
      surface: 'prompt', mode: 'popup', returnTo: '/workshop/dashboard',
      requestId: 'r'.repeat(32), legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
  });

  it('reports a native form submission failure without claiming a redirect', async () => {
    const harness = createHarness();
    harness.submitLoginForm.mockReturnValue(false);
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', { returnTo: '/workshop/dashboard' });
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'navigation-unavailable' } });
    expect(harness.storePendingRedirect).not.toHaveBeenCalled();
  });

  it('confirms top-level login without any popup handle or result transport', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness);
    facade.startLogin('settings');
    await vi.advanceTimersByTimeAsync(1000);
    expect(results).toEqual([]);
    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    facade.continueLogin();
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'authenticated', context: { transport: 'primary-cookie' } });
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
  });

  it('keeps a Workshop consumer popup waiting when no handle is available', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', {
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      returnTo: '/workshop/packages/example',
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
    expect(results).toEqual([]);
  });

  it('coalesces duplicate embed login clicks within the current attempt', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    facade.continueLogin();
    await flushMicrotasks();
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
    expect(harness.probeEmbedCookie).toHaveBeenCalledOnce();
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
  });

  it('keeps Cookie login available when this browser has no DPoP storage API', async () => {
    const harness = createHarness();
    harness.setDpopStorageSupported(false);
    harness.readDpopStorage.mockResolvedValue({ kind: 'failure', reason: 'storage-unavailable' });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, 'wiki-top-level');
    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID))
      .resolves.toMatchObject({ kind: 'unauthenticated' });
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    facade.continueLogin();
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
  });

  it('waits for a fresh click after denied Storage Access before starting OAuth', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: false });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
    expect(harness.storageAccessRequest).toHaveBeenCalledOnce();
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
  });

  it.each(['deadline', 'cancel'] as const)('aborts the initial consumer session read on %s', async (ending) => {
    const harness = createHarness();
    let probeSignal: AbortSignal | undefined;
    harness.readSession.mockImplementation((signal) => {
      probeSignal = signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    const { facade } = startFacade(harness, 'wiki-iframe');

    const result = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    if (ending === 'cancel') {
      facade.cancelLogin();
      await expect(result).resolves.toEqual({ kind: 'superseded' });
    } else {
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toMatchObject({
        kind: 'failure',
        failure: { stage: 'capability-probe', reason: 'deadline-exceeded' },
      });
    }
    expect(probeSignal?.aborted).toBe(true);
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
  });

  it('drops a denied-storage continuation when the flow is cancelled', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: false });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await flushMicrotasks();
    facade.cancelLogin();
    facade.continueLogin();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
  });

  it('accepts a popup result only from the exact origin and popup source', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness);
    facade.startLogin('settings');
    const result = encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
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
    for (const invalid of [
      { ...result, data: { ...result.data, requestId: 'other-request-id-1234' } },
      { ...result, data: { ...result.data, requestId: undefined } },
      { ...result, data: { ...result.data, surface: 'embed' } },
      encodeAuthResultMessage({ type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed', requestId: 'r'.repeat(32) }),
    ]) {
      harness.emitWindowMessage({ data: invalid, origin: 'https://wiki.example', source: harness.popup });
    }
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
    const onFailure = vi.fn();
    const { facade, results } = startFacade(harness, 'wiki-iframe', true, onFailure);

    facade.startLogin('prompt');
    await flushMicrotasks();
    expect(harness.storageAccessRequest).toHaveBeenCalledTimes(1);
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();

    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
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
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('adopts a granted primary Storage Access session after OAuth returns', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await flushMicrotasks();
    harness.emitWindowMessage({ origin: 'https://wiki.example', source: harness.popup, data: encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'embed', grant: 'embed-grant',
    }) });
    await flushMicrotasks();
    expect(harness.synchronizeEmbedFallback).toHaveBeenCalledOnce();
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ kind: 'authenticated', context: { transport: 'embed-cookie' } });
  });

  it('recovers a returned grant that cannot establish embed Cookies through a fresh storage gesture', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.bootstrapEmbedSession.mockResolvedValue({ kind: 'failure', failure: { kind: 'terminal', stage: 'credential-establishment', reason: 'invalid-credential' } });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await flushMicrotasks();
    harness.emitWindowMessage({ origin: 'https://wiki.example', source: harness.popup, data: encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'embed', grant: 'embed-grant',
    }) });
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    facade.continueLogin();
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
    expect(harness.bootstrapEmbedSession).toHaveBeenCalledOnce();
  });

  it.each([
    { reason: 'network', status: undefined, noticeKey: 'network' },
    { reason: 'server-unavailable', status: 503, noticeKey: 'serviceUnavailable' },
  ] as const)('keeps a $reason bootstrap failure and reports it once before manual recovery', async ({
    reason, status, noticeKey,
  }) => {
    const harness = createHarness();
    const failure = {
      kind: 'retryable',
      stage: 'session-confirmation',
      reason,
      diagnostics: { error: new Error(reason), ...(status === undefined ? {} : { status }), failureId: 'f'.repeat(32) },
    } satisfies AuthAdapterFailure;
    harness.bootstrapEmbedSession.mockResolvedValueOnce({ kind: 'failure', failure });
    const onFailure = vi.fn();
    const { facade, results } = startFacade(harness, 'wiki-iframe', true, onFailure);
    facade.startLogin('prompt');
    await flushMicrotasks();
    harness.emitWindowMessage({ origin: 'https://wiki.example', source: harness.popup, data: encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'embed', grant: 'embed-grant',
    }) });
    await flushMicrotasks();

    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({ continuation: 'confirm-session', noticeKey });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(failure);

    facade.continueLogin();
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'authenticated', context: { transport: 'embed-cookie' } });
    expect(harness.bootstrapEmbedSession).toHaveBeenCalledOnce();
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it('keeps Cookie guidance for a bootstrapped session the browser did not keep', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await flushMicrotasks();
    harness.emitWindowMessage({ origin: 'https://wiki.example', source: harness.popup, data: encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'embed', grant: 'embed-grant',
    }) });
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({
      continuation: 'confirm-session', noticeKey: 'browserSessionStorageFailed',
    });
  });

  it('keeps a granted adoption 503 and survives a throwing reporter', async () => {
    const harness = createHarness();
    const failure = {
      kind: 'retryable',
      stage: 'session-confirmation',
      reason: 'server-unavailable',
      diagnostics: { error: new Error('503'), status: 503 },
    } satisfies AuthAdapterFailure;
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    harness.synchronizeEmbedFallback.mockResolvedValueOnce({ kind: 'failure', failure });
    const onFailure = vi.fn(() => {
      throw new Error('reporter failed');
    });
    const { facade, results } = startFacade(harness, 'wiki-iframe', true, onFailure);
    facade.startLogin('prompt');
    await flushMicrotasks();
    harness.emitWindowMessage({ origin: 'https://wiki.example', source: harness.popup, data: encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'embed', grant: 'embed-grant',
    }) });
    await flushMicrotasks();

    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({
      continuation: 'confirm-session', noticeKey: 'serviceUnavailable',
    });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(failure);
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();
  });

  it('keeps failed manual confirmation bounded by the original login deadline', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: false });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(60_000);
    facade.continueLogin();
    await flushMicrotasks();
    facade.continueLogin();
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
    await vi.advanceTimersByTimeAsync(AUTH_ATTEMPT_TIMEOUT_MS - 60_000);
    expect(results).toMatchObject([{ kind: 'failure', failure: { reason: 'deadline-exceeded' } }]);
    facade.continueLogin();
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();
  });

  it('uses the verified external-browser capability without requesting Storage Access', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
    const bridge = {
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    };
    harness.setExternalBridge(bridge);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.storageAccessRequest).not.toHaveBeenCalled();
    expect(harness.createExternalAttempt).toHaveBeenCalledTimes(1);
    expect(harness.openExternal).toHaveBeenCalledWith(
      bridge,
      EXTERNAL_AUTH_START_URL,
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
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');

    facade.cancelLogin();
    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
        ok: true,
        surface: 'embed',
        grant: 'late-grant',
      }),
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await flushMicrotasks();

    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    expect(harness.bootstrapEmbedSession).not.toHaveBeenCalled();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
  });

  it('terminates an embed attempt at its deadline and rejects later success', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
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
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();

    harness.emitWindowMessage({
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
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

  it('cancels replaced ambient reads and fences late results after stop and restart', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness, 'wiki-iframe', false);
    await facade.loadSession();
    const old = deferred<AuthHttpResult<AuthSessionResponse>>();
    const current = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    harness.emitVisible();
    const oldSignal = harness.readSession.mock.calls.at(-1)?.[0];
    harness.emitSessionBroadcast();
    const currentSignal = harness.readSession.mock.calls.at(-1)?.[0];
    expect(oldSignal?.aborted).toBe(true);
    expect(currentSignal?.aborted).toBe(false);
    facade.stop();
    expect(currentSignal?.aborted).toBe(true);
    facade.start();
    const listener = vi.fn();
    facade.subscribe(listener);
    const snapshot = facade.getSnapshot();
    old.resolve(success(REPLACEMENT_SESSION));
    current.resolve(success(REPLACEMENT_SESSION));
    await flushMicrotasks();
    expect(facade.getSnapshot()).toBe(snapshot);
    expect(listener).not.toHaveBeenCalled();
    harness.emitVisible();
    await flushMicrotasks();
    expect(harness.readSession.mock.calls.at(-1)?.[0]?.aborted).toBe(false);
  });

  it.each(['stop', 'surface'] as const)('ends a public session read on %s and permits a fresh read', async (ending) => {
    const harness = createHarness();
    const pending = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(pending.promise);
    const { facade } = startFacade(harness);
    const reading = facade.loadSession();
    const signal = harness.readSession.mock.calls.at(-1)?.[0];
    if (ending === 'stop') { facade.stop(); facade.start(); }
    else facade.setSurface('workshop-top-level');
    expect(signal?.aborted).toBe(true);
    pending.resolve(success(REPLACEMENT_SESSION));
    await expect(reading).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().session).toBeUndefined();
    await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'authenticated', session: AUTHENTICATED_SESSION });
  });

  it('ignores a Storage Access discovery from an earlier start', async () => {
    const harness = createHarness();
    const query = deferred<boolean>();
    harness.storageAccessQuery.mockReturnValueOnce(query.promise).mockResolvedValue(false);
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.stop(); facade.start();
    query.resolve(true);
    await flushMicrotasks();
    expect(harness.readSession).not.toHaveBeenCalled();
    expect(harness.synchronizeEmbedFallback).not.toHaveBeenCalled();
  });

  it('cancels popup confirmation without Storage Access and ignores its late response', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: false });
    const { facade, results } = startFacade(harness, 'wiki-iframe', false);
    facade.startLogin('prompt'); await flushMicrotasks();
    facade.continueLogin(); await flushMicrotasks();
    const pending = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(pending.promise);
    await vi.advanceTimersByTimeAsync(500);
    const signal = harness.readSession.mock.calls.at(-1)?.[0];
    expect(facade.getSnapshot().status).toBe('loading');
    facade.cancelLogin();
    expect(signal?.aborted).toBe(true);
    expect(facade.getSnapshot().status).not.toBe('loading');
    const snapshot = facade.getSnapshot();
    pending.resolve(success(AUTHENTICATED_SESSION)); await flushMicrotasks();
    expect(facade.getSnapshot()).toBe(snapshot);
    expect(results).toEqual([]);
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
      requestId: 'r'.repeat(32),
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

  it('bounds a stalled restored redirect confirmation and ignores its late result', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
      ok: true,
      surface: 'settings',
    });
    const read = deferred<AuthHttpResult<AuthSessionResponse>>();
    let readSignal: AbortSignal | undefined;
    harness.readSession.mockImplementationOnce((signal) => {
      readSignal = signal;
      return read.promise;
    });
    const { facade, results } = startFacade(harness);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.phase).toBe('verifying-session');

    await vi.advanceTimersByTimeAsync(10_000);
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded' },
    }]);
    expect(readSignal?.aborted).toBe(true);
    expect(facade.getSnapshot().flow.phase).toBe('failed');

    read.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();
    expect(results).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('failed');
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('keeps a newer session refresh alive when restored confirmation times out', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
      ok: true,
      surface: 'settings',
    });
    const confirmation = deferred<AuthHttpResult<AuthSessionResponse>>();
    const refresh = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(confirmation.promise).mockReturnValueOnce(refresh.promise);
    const { facade, results } = startFacade(harness);
    await vi.advanceTimersByTimeAsync(0);
    harness.emitSessionBroadcast();
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
    expect(facade.getSnapshot().status).toBe('loading');
    confirmation.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();
    expect(facade.getSnapshot().status).toBe('loading');
    expect(facade.getSnapshot().session).toBeUndefined();

    refresh.resolve(success(REPLACEMENT_SESSION));
    await flushMicrotasks();
    expect(facade.getSnapshot()).toMatchObject({
      status: 'authenticated', session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
  });

  it.each(['read', 'clear'] as const)(
    'ends loading without committing when restored confirmation times out during DPoP %s', async (stage) => {
      const harness = createHarness();
      harness.setStoredResult({ type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'settings' });
      const storage = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['read']>>>();
      const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
      if (stage === 'read') harness.readDpopStorage.mockReturnValue(storage.promise);
      else {
        harness.setDpopState(persistentDpopState());
        harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
      }
      const { facade, results } = startFacade(harness);
      await vi.advanceTimersByTimeAsync(0);
      await flushMicrotasks();
      expect(facade.getSnapshot().status).toBe('loading');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      expect(facade.getSnapshot().status).toBe('error');
      if (stage === 'read') storage.resolve({ kind: 'success', state: harness.getDpopState() });
      else clear.resolve({ kind: 'superseded', state: harness.getDpopState() });
      await flushMicrotasks();
      expect(facade.getSnapshot().status).toBe('error');
      expect(facade.getSnapshot().session).toBeUndefined();
    },
  );

  it.each(['read', 'clear'] as const)(
    'keeps a completed same-generation session read when an older DPoP %s is aborted', async (stage) => {
      const harness = createHarness();
      const original = persistentDpopState();
      const storage = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['read']>>>();
      const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
      harness.setDpopState(original);
      harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
      const { facade } = startFacade(harness, 'wiki-iframe');
      await facade.loadSession();
      await flushMicrotasks();

      harness.readDpopStorage.mockResolvedValueOnce({ kind: 'success', state: { ...original, credential: null } });
      if (stage === 'read') harness.readDpopStorage.mockReturnValueOnce(storage.promise);
      else harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
      harness.readSession.mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
        .mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
      const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await flushMicrotasks();
      await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'unauthenticated' });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      if (stage === 'read') storage.resolve({ kind: 'success', state: original });
      else clear.resolve({ kind: 'superseded', state: original });
      await flushMicrotasks();
      expect(facade.getSnapshot().status).toBe('unauthenticated');
      expect(facade.getSnapshot().session).toBeUndefined();
      // An aborted read must not go on to clear a credential it found afterwards.
      expect(harness.clearDpopStorage).toHaveBeenCalledTimes(stage === 'clear' ? 1 : 0);
    },
  );

  it('does not overwrite a completed newer read when an older HTTP read rejects on abort', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION))
      .mockImplementationOnce((signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce({
        kind: 'failure',
        failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'server-unavailable' },
      });
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.loadSession();
    const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await flushMicrotasks();
    await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'failure' });
    expect(facade.getSnapshot().status).toBe('error');

    await vi.advanceTimersByTimeAsync(10_000);
    await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
    await flushMicrotasks();
    expect(facade.getSnapshot().status).toBe('error');
  });

  it.each(['rejects', 'reports a failure'] as const)(
    'leaves a pending same-generation read loading when an aborted older read %s', async (settlement) => {
      const harness = createHarness();
      const next = deferred<AuthHttpResult<AuthSessionResponse>>();
      harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION))
        .mockImplementationOnce((signal) => new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            if (settlement === 'rejects') reject(signal.reason);
            else resolve({
              kind: 'failure',
              failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'server-unavailable' },
            });
          }, { once: true });
        }))
        .mockReturnValueOnce(next.promise);
      const { facade } = startFacade(harness, 'wiki-iframe');
      await facade.loadSession();
      const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await flushMicrotasks();
      const replacement = facade.loadSession();
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      await flushMicrotasks();
      expect(facade.getSnapshot().status).toBe('loading');
      next.resolve(success(UNAUTHENTICATED_SESSION));
      await expect(replacement).resolves.toMatchObject({ kind: 'unauthenticated' });
      expect(facade.getSnapshot().status).toBe('unauthenticated');
    },
  );

  it('syncs a completed DPoP clear after retry without committing the old session', async () => {
    const harness = createHarness();
    harness.setStoredResult({ type: AUTH_POPUP_MESSAGE_TYPE, requestId: 'r'.repeat(32), ok: true, surface: 'settings' });
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
    harness.setDpopState(original);
    harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
    const { facade } = startFacade(harness);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10_000);
    facade.startLogin('settings');
    expect(harness.submitLoginForm).toHaveBeenCalledOnce();

    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });
    await flushMicrotasks();
    expect(facade.getSnapshot().session).toBeUndefined();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.broadcast).toHaveBeenCalledOnce();
  });

  it('syncs and announces a DPoP clear that commits after its session read was replaced', async () => {
    const harness = createHarness();
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
    harness.setDpopState(original);
    harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
    const { facade } = startFacade(harness);
    await flushMicrotasks();
    const replaced = facade.loadSession();
    await flushMicrotasks();
    expect(harness.clearDpopStorage).toHaveBeenCalledOnce();

    facade.expireSession();
    await flushMicrotasks();
    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });

    await expect(replaced).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.broadcast).toHaveBeenCalledOnce();
  });

  it.each(['committed', 'failure'] as const)(
    'keeps a newer DPoP credential when an older clear settles as %s', async (settlement) => {
      const harness = createHarness();
      const original = persistentDpopState();
      const newer = persistentDpopState('00000000-0000-4000-8000-000000000004');
      const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
      harness.setDpopState(original);
      harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
      const { facade } = startFacade(harness);
      await flushMicrotasks();
      const replaced = facade.loadSession();
      await flushMicrotasks();

      harness.setDpopState(newer);
      harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
      harness.emitSessionBroadcast();
      await flushMicrotasks();
      clear.resolve(settlement === 'failure'
        ? { kind: 'failure', reason: 'storage-unavailable' }
        : { kind: 'committed', state: { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null } });

      await expect(replaced).resolves.toMatchObject({ kind: 'superseded' });
      expect(facade.getSnapshot().consumerAuthorizations).toMatchObject([
        { authorizationId: newer.generation },
      ]);
    },
  );

  it('does not restore a credential from a read that started before its clear committed', async () => {
    const harness = createHarness();
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    const clear = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
    const staleRead = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['read']>>>();
    harness.setDpopState(original);
    harness.clearDpopStorage.mockReturnValueOnce(clear.promise);
    const { facade } = startFacade(harness);
    await flushMicrotasks();
    const session = facade.loadSession();
    await flushMicrotasks();

    harness.readDpopStorage.mockReturnValueOnce(staleRead.promise);
    harness.emitVisible();
    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });
    await session;
    staleRead.resolve({ kind: 'success', state: original });
    await flushMicrotasks();

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('stops polled embed adoption when its login is cancelled', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    const { facade } = startFacade(harness, 'wiki-iframe', false);
    facade.startLogin('prompt');
    await flushMicrotasks();
    const visibleSession = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(visibleSession.promise);
    harness.popup.closed = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(harness.synchronizeEmbedFallback).not.toHaveBeenCalled();

    facade.cancelLogin();
    visibleSession.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();

    expect(harness.synchronizeEmbedFallback).not.toHaveBeenCalled();
  });

  it('confirms a restored redirect that completes within its bound', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
      ok: true,
      surface: 'settings',
    });
    const read = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockImplementationOnce(() => read.promise);
    const { results } = startFacade(harness);
    await vi.advanceTimersByTimeAsync(9_000);
    read.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(results).toMatchObject([{ kind: 'authenticated', intent: 'settings' }]);
  });

  it('confirms Workshop iframe login from its actual session without a popup handle', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await vi.advanceTimersByTimeAsync(500);
    expect(results[0]).toMatchObject({ kind: 'authenticated', context: { transport: 'embed-cookie' } });
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
  });

  it('restores a Storage Access login in a new Workshop document without another login gesture', async () => {
    const harness = createHarness();
    let primaryAccessible = false;
    let fallbackAvailable = false;
    harness.readSession.mockImplementation(async () => success(
      primaryAccessible || fallbackAvailable ? AUTHENTICATED_SESSION : UNAUTHENTICATED_SESSION,
    ));
    harness.storageAccessRequest.mockImplementation(async (onResult) => {
      primaryAccessible = true;
      const storage = { attempted: true, granted: true };
      onResult?.(storage);
      return storage;
    });
    harness.synchronizeEmbedFallback.mockImplementation(async () => {
      if (!primaryAccessible) return {
        kind: 'failure',
        failure: { kind: 'terminal', stage: 'credential-establishment', reason: 'unauthorized' },
      };
      fallbackAvailable = true;
      return success(undefined);
    });
    const first = startFacade(harness, 'workshop-tavern-iframe', false);
    expect(await first.facade.loadSession()).toMatchObject({ kind: 'unauthenticated' });
    first.facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(first.results).toMatchObject([{ kind: 'authenticated' }]);
    first.facade.stop();

    // A fresh document loses active Storage Access while retaining server-owned fallback state.
    primaryAccessible = false;
    const next = startFacade(harness, 'workshop-tavern-iframe', false);
    expect(await next.facade.loadSession()).toMatchObject({ kind: 'authenticated' });
    expect(next.facade.getSnapshot().status).toBe('authenticated');
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
  });

  it('does not complete or start OAuth when restoring the Workshop fallback fails', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockImplementation(async (onResult) => {
      const storage = { attempted: true, granted: true };
      onResult?.(storage);
      return storage;
    });
    harness.synchronizeEmbedFallback.mockResolvedValue({
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'credential-establishment', reason: 'server-unavailable' },
    });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'credential-establishment', reason: 'server-unavailable' },
    }]);
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(harness.createDpopAttempt).not.toHaveBeenCalled();
  });

  it('waits for fallback persistence and returns the final authoritative Workshop session', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: false, granted: true });
    const persisted = deferred<AuthHttpResult<undefined>>();
    harness.synchronizeEmbedFallback.mockReturnValue(persisted.promise);
    harness.readSession
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(REPLACEMENT_SESSION));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toEqual([]);
    persisted.resolve(success(undefined));
    await flushMicrotasks();
    expect(results).toMatchObject([{ kind: 'authenticated', session: REPLACEMENT_SESSION }]);
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
  });

  it('fails closed if the Workshop session disappears after fallback persistence', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    harness.readSession
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'terminal', stage: 'session-confirmation', reason: 'cookie-missing' },
    }]);
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
  });

  it('does not borrow another session when the final Workshop adoption read is superseded', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    const finalRead = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION))
      .mockReturnValueOnce(finalRead.promise)
      .mockResolvedValue(success(REPLACEMENT_SESSION));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(await facade.loadSession({ force: true })).toMatchObject({
      kind: 'authenticated', session: REPLACEMENT_SESSION,
    });
    finalRead.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure', failure: { reason: 'session-superseded' },
    }]);
    expect(facade.getSnapshot().session).toEqual(REPLACEMENT_SESSION);
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
  });

  it('cancels pending Workshop fallback adoption without accepting its later result', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    const persisted = deferred<AuthHttpResult<undefined>>();
    let persistenceSignal: AbortSignal | undefined;
    harness.synchronizeEmbedFallback.mockImplementation((signal) => {
      persistenceSignal = signal;
      return persisted.promise;
    });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(persistenceSignal?.aborted).toBe(false);
    facade.cancelLogin();
    expect(persistenceSignal?.aborted).toBe(true);
    persisted.resolve(success(undefined));
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
  });

  it('confirms only the replacement Workshop attempt after an older fallback write settles', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: true });
    const oldPersistence = deferred<AuthHttpResult<undefined>>();
    let primary = AUTHENTICATED_SESSION as AuthSessionResponse;
    let fallback: AuthSessionResponse = UNAUTHENTICATED_SESSION;
    harness.readSession.mockImplementation(async () => success(primary));
    harness.synchronizeEmbedFallback.mockImplementationOnce(async () => {
      const oldPrimary = primary;
      const result = await oldPersistence.promise;
      fallback = oldPrimary;
      return result;
    }).mockImplementation(async () => {
      fallback = primary;
      return success(undefined);
    });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    primary = REPLACEMENT_SESSION;
    facade.startLogin('prompt', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(results.some((result) => result.kind === 'authenticated')).toBe(false);
    oldPersistence.resolve(success(undefined));
    await flushMicrotasks();
    expect(results.filter((result) => result.kind === 'authenticated')).toMatchObject([{
      kind: 'authenticated', intent: 'prompt', session: REPLACEMENT_SESSION,
    }]);
    facade.stop();
    harness.readSession.mockImplementation(async () => success(fallback));
    const next = startFacade(harness, 'workshop-tavern-iframe', false);
    expect(await next.facade.loadSession()).toMatchObject({
      kind: 'authenticated', session: REPLACEMENT_SESSION,
    });
  });

  it('keeps an existing Workshop Cookie session without adopting ungranted primary storage', async () => {
    const harness = createHarness();
    harness.storageAccessRequest.mockResolvedValue({ attempted: true, granted: false });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', false);
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{ kind: 'authenticated', session: AUTHENTICATED_SESSION }]);
    expect(harness.synchronizeEmbedFallback).not.toHaveBeenCalled();
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
  });

  it('refuses full-session Workshop login when the embed Cookie round trip is unavailable', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
    });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
    });
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(harness.createExternalAttempt).not.toHaveBeenCalled();
    expect(harness.createDpopAttempt).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, false],
    [undefined, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, false],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, null],
  ] as const)('relays Workshop Cookie login on a fresh GET gesture (consumer: %s, storage granted: %s)', async (consumerPolicyId, storageGranted) => {
    const harness = createHarness();
    harness.storageAccessRequest.mockImplementation(async (onResult) => {
      const storage = { attempted: storageGranted !== null, granted: storageGranted === true };
      onResult?.(storage);
      return storage;
    });
    harness.readSession
      .mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION))
      .mockResolvedValue(success(AUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue(success({
      attemptId: 'a'.repeat(32),
      pollSecret: 's'.repeat(43),
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
      startUrl: WORKSHOP_EXTERNAL_AUTH_START_URL,
    }));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');

    facade.startLogin('settings', {
      returnTo: '/workshop/drafts/active',
      ...(consumerPolicyId ? { consumerPolicyId } : {}),
    });
    await flushMicrotasks();

    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
    expect(harness.pollExternalAttempt).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    expect(harness.submitAuthAttempt).toHaveBeenCalledWith(WORKSHOP_EXTERNAL_AUTH_START_URL);
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: { kind: 'cookie-session', transport: 'embed-cookie', authorizationClass: 'full-session' },
    });
    expect(facade.getSnapshot().session).toEqual(AUTHENTICATED_SESSION);
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    expect(harness.createDpopAttempt).not.toHaveBeenCalled();
  });

  describe.each([false, true])('exact start URL binding (URLSearchParams.size missing: %s)', (sizeMissing) => {
    beforeEach(() => {
      // Chrome/Edge before 113 have no URLSearchParams.size.
      if (sizeMissing) {
        vi.spyOn(URLSearchParams.prototype, 'size', 'get').mockReturnValue(undefined as unknown as number);
      }
    });

    const bridge = { bridgeId: 'b'.repeat(32), parent: {}, targetOrigin: 'tauri://localhost' };

    async function startExternalLogin(external: boolean, startUrl: string) {
      const harness = createHarness();
      if (external) harness.setExternalBridge(bridge);
      harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
      harness.createExternalAttempt.mockResolvedValue(success({
        attemptId: 'a'.repeat(32), pollSecret: 's'.repeat(43),
        expiresAt: new Date(Date.now() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
        startUrl,
      }));
      const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
      facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
      await flushMicrotasks();
      facade.continueLogin();
      return { facade, harness, results };
    }

    async function startDpopLogin(change: (url: URL) => void = () => {}) {
      const harness = createHarness();
      harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
      harness.probeEmbedCookie.mockResolvedValue({
        kind: 'failure',
        failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
      });
      harness.createDpopAttempt.mockImplementation(async (attempt) => {
        const url = new URL(`https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`);
        change(url);
        return success({
          attempt, pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
          startUrl: url.href,
        });
      });
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
      await flushMicrotasks();
      facade.continueLogin();
      return { facade, harness, results };
    }

    it.each([false, true])('continues an exact external start URL (bridge: %s)', async (external) => {
      const { harness, results } = await startExternalLogin(external, WORKSHOP_EXTERNAL_AUTH_START_URL);

      expect(results).toEqual([]);
      if (external) expect(harness.openExternal).toHaveBeenCalledWith(bridge, WORKSHOP_EXTERNAL_AUTH_START_URL);
      else expect(harness.submitAuthAttempt).toHaveBeenCalledWith(WORKSHOP_EXTERNAL_AUTH_START_URL);
    });

    it.each([false, true])('rejects an external start URL outside the exact request binding (bridge: %s)', async (external) => {
      const changes = [
        (url: URL) => { url.hostname = 'other.example'; },
        (url: URL) => { url.username = 'user'; },
        (url: URL) => { url.password = 'secret'; },
        (url: URL) => { url.hash = 'fragment'; },
        (url: URL) => { url.pathname = '/api/auth/discord/callback'; },
        (url: URL) => { url.searchParams.set('mode', 'dpop'); },
        (url: URL) => { url.searchParams.set('surface', 'settings'); },
        (url: URL) => { url.searchParams.set('attemptId', 'b'.repeat(32)); },
        (url: URL) => { url.searchParams.set('returnTo', '/workshop/dashboard'); },
        (url: URL) => { url.searchParams.delete('returnTo'); },
        (url: URL) => { url.searchParams.append('attemptId', 'a'.repeat(32)); },
        (url: URL) => { url.searchParams.append('mode', 'external'); },
        (url: URL) => { url.searchParams.append('surface', 'embed'); },
        (url: URL) => { url.searchParams.append('returnTo', '/workshop/drafts/active'); },
        (url: URL) => { url.searchParams.set('extra', 'value'); },
      ];
      for (const change of changes) {
        const url = new URL(WORKSHOP_EXTERNAL_AUTH_START_URL);
        change(url);
        const { facade, harness, results } = await startExternalLogin(external, url.href);
        expect(results[0]).toMatchObject({
          kind: 'failure',
          failure: { stage: 'attempt-create', reason: 'unauthorized' },
        });
        expect(harness.openExternal).not.toHaveBeenCalled();
        expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
        expect(harness.submitLoginForm).not.toHaveBeenCalled();
        facade.stop();
      }
    });

    it('continues an exact DPoP start URL', async () => {
      const { harness, results } = await startDpopLogin();

      expect(results).toEqual([]);
      expect(harness.submitAuthAttempt).toHaveBeenCalledWith(
        `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${'r'.repeat(32)}`,
      );
    });

    it('rejects a DPoP start URL outside the exact request binding', async () => {
      const changes = [
        (url: URL) => { url.hostname = 'other.example'; },
        (url: URL) => { url.username = 'user'; },
        (url: URL) => { url.password = 'secret'; },
        (url: URL) => { url.hash = 'fragment'; },
        (url: URL) => { url.pathname = '/api/auth/discord/callback'; },
        (url: URL) => { url.searchParams.set('mode', 'external'); },
        (url: URL) => { url.searchParams.set('attemptId', 'b'.repeat(32)); },
        (url: URL) => { url.searchParams.delete('mode'); },
        (url: URL) => { url.searchParams.append('attemptId', 'r'.repeat(32)); },
        (url: URL) => { url.searchParams.append('mode', 'dpop'); },
        (url: URL) => { url.searchParams.set('surface', 'embed'); },
      ];
      for (const change of changes) {
        const { facade, harness, results } = await startDpopLogin(change);
        expect(results[0]).toMatchObject({
          kind: 'failure',
          failure: { stage: 'attempt-create', reason: 'invalid-credential' },
        });
        expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
        expect(harness.pollDpopAttempt).not.toHaveBeenCalled();
        facade.stop();
      }
    });
  });

  it.each(['cancel', 'replace', 'deadline'] as const)('does not navigate a prepared Workshop relay after %s', async (ending) => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue(success({
      attemptId: 'a'.repeat(32), pollSecret: 's'.repeat(43),
      expiresAt: new Date(Date.now() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
      startUrl: WORKSHOP_EXTERNAL_AUTH_START_URL,
    }));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    if (ending === 'cancel') facade.cancelLogin();
    else if (ending === 'replace') {
      harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
      facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
      await flushMicrotasks();
    } else await vi.advanceTimersByTimeAsync(AUTH_ATTEMPT_TIMEOUT_MS);
    facade.continueLogin();
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
    expect(harness.pollExternalAttempt).not.toHaveBeenCalled();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    if (ending === 'deadline') expect(results[0]).toMatchObject({
      kind: 'failure', failure: { reason: 'deadline-exceeded' },
    });
  });

  it('requires a fresh iframe session after relay success and rejects a late earlier read', async () => {
    const harness = createHarness();
    const oldSession = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(oldSession.promise)
      .mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue(success({
      attemptId: 'a'.repeat(32), pollSecret: 's'.repeat(43),
      expiresAt: new Date(Date.now() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
      startUrl: WORKSHOP_EXTERNAL_AUTH_START_URL,
    }));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    const earlierLoad = facade.loadSession();
    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    facade.continueLogin();
    await vi.advanceTimersByTimeAsync(500);
    oldSession.resolve(success(AUTHENTICATED_SESSION));
    await earlierLoad;
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { stage: 'session-confirmation' } });
    expect(facade.getSnapshot().session).toBeUndefined();
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it.each([
    { refreshed: AUTHENTICATED_SESSION, expected: { kind: 'authenticated' } },
    { refreshed: REPLACEMENT_SESSION, expected: { kind: 'failure', failure: { reason: 'session-superseded' } } },
  ])('keeps relay login only when a concurrent refresh confirms the same session ($refreshed.sessionKey)', async ({
    refreshed, expected,
  }) => {
    const harness = createHarness();
    const confirmation = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
    harness.setExternalBridge({ bridgeId: 'b'.repeat(32), parent: {}, targetOrigin: 'tauri://localhost' });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    harness.readSession
      .mockReturnValueOnce(confirmation.promise)
      .mockResolvedValueOnce(success(refreshed));

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.phase).toBe('verifying-session');
    harness.emitSessionBroadcast();
    await flushMicrotasks();
    confirmation.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();

    expect(results).toMatchObject([expected]);
    expect(facade.getSnapshot().session?.sessionKey).toBe(refreshed.sessionKey);
  });

  it('reloads a cached session that has passed its expiry before requiring it', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValueOnce(success({
      ...AUTHENTICATED_SESSION,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    })).mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness);
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'authenticated' });
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'authenticated' });
    expect(harness.readSession).toHaveBeenCalledOnce();

    vi.setSystemTime(Date.now() + 61_000);
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'unauthenticated' });
    expect(harness.readSession).toHaveBeenCalledTimes(2);
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('uses the verified external relay after the Workshop Cookie preflight without reserving a popup', async () => {
    const harness = createHarness();
    const bridge = {
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    };
    harness.setExternalBridge(bridge);
    harness.readSession
      .mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION))
      .mockResolvedValueOnce(success(AUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue(success({
      attemptId: 'a'.repeat(32),
      pollSecret: 's'.repeat(43),
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
      startUrl: WORKSHOP_EXTERNAL_AUTH_START_URL,
    }));
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();

    expect(harness.readSession).toHaveBeenCalledTimes(1);
    expect(harness.probeEmbedCookie).toHaveBeenCalledTimes(1);
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(harness.createExternalAttempt).toHaveBeenCalledWith(
      '/workshop/drafts/active',
      DAOYUAN_WIKI_LEGAL_VERSION,
      expect.any(AbortSignal),
    );
    expect(harness.openExternal).toHaveBeenCalledWith(
      bridge,
      WORKSHOP_EXTERNAL_AUTH_START_URL,
    );

    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.pollExternalAttempt).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: {
        transport: 'embed-cookie',
        authorizationClass: 'full-session',
      },
    });
  });

  it('ends a system-browser attempt when the host reports that its opener failed', async () => {
    const harness = createHarness();
    const bridge = {
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    };
    harness.setExternalBridge(bridge);
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue(success({
      attemptId: 'a'.repeat(32),
      pollSecret: 's'.repeat(43),
      expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
      startUrl: WORKSHOP_EXTERNAL_AUTH_START_URL,
    }));
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');

    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(harness.openExternal).toHaveBeenCalledWith(bridge, WORKSHOP_EXTERNAL_AUTH_START_URL);
    harness.reportHostOpenFailure();
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: { stage: 'navigation', reason: 'navigation-unavailable' },
    });
    expect(harness.openFailureListenerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(harness.pollExternalAttempt).not.toHaveBeenCalled();
  });

  it('stops a relayed Workshop login before OAuth when the embed Cookie probe fails', async () => {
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
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(harness.createExternalAttempt).not.toHaveBeenCalled();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
  });

  it('does not fall back to a Workshop popup after a verified external attempt fails', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.createExternalAttempt.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'terminal',
        stage: 'attempt-create',
        reason: 'unauthorized',
      },
    });
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'attempt-create',
        reason: 'unauthorized',
      },
    });
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
  });

  it('stops before OAuth on explicit Cookie unavailability and does not cache it', async () => {
    const harness = createHarness();
    harness.setExternalBridge({ bridgeId: 'bridge', parent: {}, targetOrigin: 'tauri://localhost' });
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
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();

    harness.popup.closed = false;
    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(harness.probeEmbedCookie).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
  });

  it.each([
    { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
    { kind: 'retryable', stage: 'capability-probe', reason: 'deadline-exceeded' },
    { kind: 'terminal', stage: 'capability-probe', reason: 'unsupported-schema' },
    { kind: 'terminal', stage: 'capability-probe', reason: 'unexpected-http-status', status: 403 },
  ] as const)('preserves $reason probe failures for full and consumer login', async (failure) => {
    for (const [consumer, external] of [[false, true], [true, true], [true, false]]) {
      const harness = createHarness();
      if (external) harness.setExternalBridge({ bridgeId: 'bridge', parent: {}, targetOrigin: 'tauri://localhost' });
      harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
      harness.probeEmbedCookie.mockResolvedValue({ kind: 'failure', failure });
      const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
      if (consumer) {
        facade.startLogin('prompt', {
          consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          returnTo: '/workshop/configurations',
        });
      } else {
        facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
      }
      await flushMicrotasks();

      expect(results).toMatchObject([{ kind: 'failure', failure }]);
      expect(harness.createDpopAttempt).not.toHaveBeenCalled();
      expect(harness.openExternal).not.toHaveBeenCalled();
      expect(harness.submitLoginForm).not.toHaveBeenCalled();
      facade.stop();
    }
  });

  it.each([
    ['wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID, true],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true],
    ['wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID, false],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, false],
  ] as const)('connects settings on %s using %s (external host: %s)', async (surface, consumerPolicyId, external) => {
    const harness = createHarness();
    if (external) harness.setExternalBridge({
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
    harness.pollDpopAttempt.mockImplementation(async (attempt) => success({
      status: 'succeeded',
      attempt,
      grant: dpopGrant(attempt.data.jkt, [consumerPolicyId]),
    }));
    const { facade, results } = startFacade(harness, surface);

    facade.startLogin('settings', { consumerPolicyId, returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    if (!external) {
      expect(facade.getSnapshot().flow.continuation).toBe('authorize');
      expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
      facade.continueLogin();
      // Native navigation must happen in this click, not after another await.
      expect(harness.submitAuthAttempt).toHaveBeenCalledWith(
        `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${'r'.repeat(32)}`,
      );
    }
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.createDpopAttempt).toHaveBeenCalledWith(
      encodeBoundDpopAttempt({
        attemptId: 'r'.repeat(32),
        consumerPolicyId,
        jkt: 'j'.repeat(43),
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
      expect.any(AbortSignal),
    );
    if (external) expect(harness.openExternal).toHaveBeenCalledWith(
      expect.objectContaining({ bridgeId: 'b'.repeat(32) }),
      expect.stringContaining('mode=dpop'),
    );
    expect(results[0]).toMatchObject({
      kind: 'authorized',
      intent: 'settings',
      context: {
        kind: 'dpop-consumer',
        consumerPolicyId,
      },
    });
    expect(facade.getSnapshot()).toMatchObject({
      status: 'unauthenticated',
      consumerAuthorizations: [{ consumerPolicyId }],
    });
    facade.stop();
    const restored = startFacade(harness, surface).facade;
    await expect(restored.requireConsumer(consumerPolicyId)).resolves.toMatchObject({
      kind: 'authorized',
      context: { kind: 'dpop-consumer', consumerPolicyId },
    });
    await expect(restored.logout()).resolves.toEqual({ kind: 'success' });
    expect(harness.getDpopState().credential).toBeNull();
    expect(restored.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each(['cancel', 'deadline'] as const)('does not navigate a prepared browser authorization after %s', async (ending) => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure', failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
    });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    if (ending === 'cancel') facade.cancelLogin();
    else await vi.advanceTimersByTimeAsync(AUTH_ATTEMPT_TIMEOUT_MS);
    facade.continueLogin();
    await flushMicrotasks();
    expect(harness.submitAuthAttempt).not.toHaveBeenCalled();
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot().flow.phase).toBe(ending === 'cancel' ? 'cancelled' : 'failed');
    if (ending === 'deadline') expect(results[0]).toMatchObject({
      kind: 'failure', failure: { reason: 'deadline-exceeded' },
    });
  });

  it('submits Cookie login inside a granted native Storage Access callback before network work', async () => {
    const harness = createHarness();
    const events: string[] = [];
    const ports: BrowserAuthPorts = {
      ...harness.ports,
      storageAccess: {
        query: async () => false,
        request(onResult) {
          const storage = { attempted: true, granted: true };
          events.push('grant');
          onResult?.(storage);
          events.push('return');
          return Promise.resolve(storage);
        },
      },
      navigation: {
        ...harness.ports.navigation,
        submitLoginForm() { events.push('navigate'); return true; },
      },
    };
    const facade = createBrowserAuthFacade({ surface: 'wiki-iframe', ports });
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    expect(events).toEqual(['grant', 'navigate', 'return']);
    expect(harness.probeEmbedCookie).not.toHaveBeenCalled();
    facade.cancelLogin();
  });

  it('gives the user time to answer Storage Access before starting the network deadline', async () => {
    const harness = createHarness();
    const permission = deferred<StorageAccessResult>();
    harness.storageAccessRequest.mockReturnValue(permission.promise);
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(results).toEqual([]);
    permission.resolve({ attempted: true, granted: true });
    await flushMicrotasks();
    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    facade.continueLogin();
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'authenticated', intent: 'settings' });
  });

  it('restores only the persistent bundle and converges before operations without a broadcast', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000010',
      [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
    ));
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    expect(facade.getSnapshot().consumerAuthorizations).toHaveLength(2);
    expect(harness.exchangeDpopToken).not.toHaveBeenCalled();
    expect(harness.createDpopProof).not.toHaveBeenCalled();
    await expect(facade.requireConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({ kind: 'authorized' });
    expect(harness.exchangeDpopToken).not.toHaveBeenCalled();

    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(1);

    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000011',
      [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
    ));
    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(2);

    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000012',
      [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
    ));
    harness.emitVisible();
    await flushMicrotasks();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([
      expect.objectContaining({
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
        authorizationId: '00000000-0000-4000-8000-000000000012',
      }),
    ]);
  });

  it('preserves an old allowlist until one explicit re-login atomically replaces it', async () => {
    const harness = createHarness();
    harness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    harness.pollDpopAttempt.mockImplementation(async (attempt) => success({
      status: 'succeeded',
      attempt,
      grant: dpopGrant(attempt.data.jkt, [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ]),
    }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    await expect(facade.requireConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({
      kind: 'failure',
      failure: { reason: 'consumer-not-authorized' },
    });
    expect(harness.getDpopState().credential).not.toBeNull();
    expect(harness.createDpopAttempt).not.toHaveBeenCalled();

    facade.startLogin('prompt', { consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      kind: 'authorized',
      context: {
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
    });
    expect(harness.createDpopAttempt).toHaveBeenCalledTimes(1);
    expect(harness.writeDpopCredential).toHaveBeenCalledTimes(1);
    await expect(facade.requireConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({ kind: 'authorized' });
  });

  it('lets only one concurrent login win the captured generation CAS', async () => {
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
    const first = startFacade(harness, 'wiki-iframe');
    const second = startFacade(harness, 'wiki-iframe');

    first.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    second.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    const results = [...first.results, ...second.results];
    expect(results).toHaveLength(2);
    expect(results.filter((result) => result.kind === 'authorized')).toHaveLength(1);
    expect(results).toContainEqual(expect.objectContaining({
      kind: 'failure',
      failure: expect.objectContaining({
        stage: 'credential-storage',
        reason: 'session-superseded',
      }),
    }));
    expect(harness.writeDpopCredential).toHaveBeenCalledTimes(2);
    expect(harness.broadcast).toHaveBeenCalledTimes(1);
  });

  it('drops a late OAuth grant after logout advances the generation', async () => {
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
    let resolvePoll: (
      result: AuthHttpResult<DpopAttemptResultResponse>,
    ) => void = () => undefined;
    let polledAttempt: BoundDpopAttemptEnvelope | undefined;
    harness.pollDpopAttempt.mockImplementationOnce((attempt) => {
      polledAttempt = attempt;
      return new Promise((resolve) => {
        resolvePoll = resolve;
      });
    });
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();
    expect(polledAttempt).toBeDefined();

    await facade.logout();
    resolvePoll(success({
      status: 'succeeded',
      attempt: polledAttempt!,
      grant: dpopGrant(polledAttempt!.data.jkt),
    }));
    await flushMicrotasks();

    expect(results).toEqual([]);
    expect(harness.writeDpopCredential).not.toHaveBeenCalled();
    expect(harness.getDpopState().credential).toBeNull();
  });

  it('cancels a pending Storage Access grant before it can navigate a replaced login', async () => {
    const harness = createHarness();
    const storage = deferred<StorageAccessResult>();
    harness.storageAccessRequest.mockReturnValue(storage.promise);
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    facade.cancelLogin();
    storage.resolve({ attempted: true, granted: true });
    await flushMicrotasks();
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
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
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota?characterId=52',
    );
    expect(harness.createDpopProof).toHaveBeenNthCalledWith(
      1,
      expect.any(Object),
      {
        method: 'POST',
        url: 'https://wiki.example/api/auth/dpop/token',
      },
    );
    expect(harness.createDpopProof).toHaveBeenNthCalledWith(
      2,
      expect.any(Object),
      {
        accessToken: 'access.header.signature',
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
    expect(headers.get('Authorization')).toBe('DPoP access.header.signature');
    expect(headers.get('DPoP')).toBe('signed-dpop-proof');

    await facade.logout();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('clears a persistent bundle when an authoritative Cookie session is confirmed', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    await expect(facade.loadSession({ force: true })).resolves
      .toMatchObject({ kind: 'authenticated' });

    expect(harness.clearDpopStorage).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000002',
    );
    expect(harness.broadcast).toHaveBeenCalledTimes(1);
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot()).toMatchObject({
      status: 'authenticated',
      consumerAuthorizations: [],
    });
  });

  it('commits persistent logout before the Cookie request and broadcasts again once confirmed', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();
    const posted = deferred<AuthHttpResult<undefined>>();
    harness.logout.mockReturnValueOnce(posted.promise);

    const logout = facade.logout();
    await flushMicrotasks();
    expect(harness.getDpopState().credential).toBeNull();
    expect(harness.broadcast).toHaveBeenCalledTimes(1);
    posted.resolve(success(undefined));
    await expect(logout).resolves.toEqual({ kind: 'success' });

    expect(harness.clearDpopStorage).toHaveBeenCalledTimes(1);
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.broadcast).toHaveBeenCalledTimes(2);
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each([
    { outcome: 'succeeds', post: success(undefined) },
    { outcome: 'fails', post: { kind: 'failure', failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'network' } } },
  ] as const)('converges another tab that handled the DPoP broadcast early when logout $outcome', async ({ outcome, post }) => {
    let cookieAuthenticated = true;
    const readCookie = async () => success(cookieAuthenticated ? AUTHENTICATED_SESSION : UNAUTHENTICATED_SESSION);
    const sender = createHarness();
    const receiver = createHarness();
    sender.readSession.mockImplementation(readCookie);
    receiver.readSession.mockImplementation(readCookie);
    sender.broadcast.mockImplementation(() => receiver.emitSessionBroadcast());
    const { facade: senderTab } = startFacade(sender);
    const { facade: receiverTab } = startFacade(receiver);
    await senderTab.loadSession();
    await receiverTab.loadSession();
    const posted = deferred<AuthHttpResult<undefined>>();
    sender.logout.mockReturnValueOnce(posted.promise);

    const logout = senderTab.logout();
    await flushMicrotasks();
    // The receiver rereads the still-valid Cookie before the logout POST completes.
    expect(sender.broadcast).toHaveBeenCalledTimes(1);
    expect(receiver.readSession).toHaveBeenCalledTimes(2);
    expect(receiverTab.getSnapshot().status).toBe('authenticated');

    if (outcome === 'succeeds') cookieAuthenticated = false;
    posted.resolve(post);
    await expect(logout).resolves.toMatchObject({ kind: outcome === 'succeeds' ? 'success' : 'failure' });
    await flushMicrotasks();

    const status = outcome === 'succeeds' ? 'unauthenticated' : 'authenticated';
    expect(receiverTab.getSnapshot().status).toBe(status);
    await expect(receiverTab.loadSession()).resolves.toMatchObject({ kind: status });
  });

  it('confirms Cookie deletion with a fresh read before reporting logout success', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    const confirmation = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.readSession.mockReturnValueOnce(confirmation.promise);
    const logout = facade.logout();
    await flushMicrotasks();
    expect(facade.getSnapshot().status).toBe('authenticated');
    confirmation.resolve(success(UNAUTHENTICATED_SESSION));
    await expect(logout).resolves.toEqual({ kind: 'success' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('discards an ordinary session read started while logout was pending', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    const posted = deferred<AuthHttpResult<undefined>>();
    const oldSession = deferred<AuthHttpResult<AuthSessionResponse>>();
    harness.logout.mockReturnValueOnce(posted.promise);
    const logout = facade.logout();
    await flushMicrotasks();
    harness.readSession.mockReturnValueOnce(oldSession.promise);
    const ordinaryRead = facade.loadSession();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    posted.resolve(success(undefined));
    await expect(logout).resolves.toEqual({ kind: 'success' });
    oldSession.resolve(success(AUTHENTICATED_SESSION));
    await ordinaryRead;
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('discards session adoption waiting for persistent credential cleanup after logout', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    const { facade } = startFacade(harness);
    await flushMicrotasks();
    const cleanup = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['clear']>>>();
    harness.clearDpopStorage.mockReturnValueOnce(cleanup.promise);
    const oldSession = facade.loadSession();
    await flushMicrotasks();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });
    cleanup.resolve({ kind: 'committed', state: harness.getDpopState() });
    await expect(oldSession).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('retains the server-confirmed session when the browser rejects Cookie deletion', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    harness.readSession.mockResolvedValue(success(REPLACEMENT_SESSION));
    await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure' });
    expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: REPLACEMENT_SESSION });
  });

  it('does not report logout success when its confirmation cannot reach the server', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    const failure = { kind: 'retryable', stage: 'session-confirmation', reason: 'network' } as const;
    harness.readSession.mockResolvedValue({ kind: 'failure', failure });
    await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure', failure });
    expect(facade.getSnapshot().status).toBe('authenticated');
  });

  it.each(['login', 'logout', 'stop'] as const)(
    'ignores an old logout confirmation after a newer %s', async (replacement) => {
      const harness = createHarness();
      const { facade } = startFacade(harness);
      await facade.loadSession();
      const confirmation = deferred<AuthHttpResult<AuthSessionResponse>>();
      harness.readSession.mockReturnValueOnce(confirmation.promise);
      const oldLogout = facade.logout();
      await flushMicrotasks();
      if (replacement === 'login') facade.startLogin('settings');
      if (replacement === 'stop') facade.stop();
      if (replacement === 'logout') {
        harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
        await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure' });
      }
      confirmation.resolve(success(UNAUTHENTICATED_SESSION));
      await expect(oldLogout).resolves.toMatchObject({
        kind: 'failure', failure: { reason: 'session-superseded' },
      });
      expect(facade.getSnapshot().status).toBe('authenticated');
    },
  );

  it('does not restore persisted DPoP authorization from a read discarded by logout', async () => {
    const harness = createHarness();
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness);
    await flushMicrotasks();
    const previousCredential = persistentDpopState();
    const pendingRead = deferred<Awaited<ReturnType<BrowserAuthPorts['dpopStorage']['read']>>>();
    harness.readDpopStorage.mockReturnValueOnce(pendingRead.promise);
    harness.readSession.mockResolvedValue(success(AUTHENTICATED_SESSION));
    const loading = facade.loadSession({ force: true });
    await flushMicrotasks();

    // PR4 confirms logout with a fresh authoritative Cookie session read.
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    pendingRead.resolve({ kind: 'success', state: previousCredential });

    await expect(loading).resolves.toEqual({ kind: 'superseded' });
    expect(facade.getSnapshot()).toMatchObject({
      status: 'unauthenticated',
      consumerAuthorizations: [],
    });
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('preserves Cookie-only logout when persistent DPoP storage is unsupported', async () => {
    const harness = createHarness();
    harness.setDpopStorageSupported(false);
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness);

    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });

    expect(harness.clearDpopStorage).not.toHaveBeenCalled();
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.broadcast).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('preserves a failed exchange response and credential when the diagnostic owner throws: %s', async (reporterThrows) => {
    const harness = createHarness();
    const persistentState = persistentDpopState();
    harness.setDpopState(persistentState);
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const error = new TypeError('Token exchange connection lost');
    harness.exchangeDpopToken.mockResolvedValue({
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'grant-exchange', reason: 'network', diagnostics: { error } },
    });
    const onFailure = vi.fn(() => {
      if (reporterThrows) throw new Error('Diagnostic transport unavailable');
    });
    const { facade } = startFacade(harness, 'wiki-iframe', true, onFailure);
    await flushMicrotasks();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(503);
    expect(decodeDpopTokenExchangeError(await response.json())).toEqual({ error: 'service-unavailable' });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      stage: 'grant-exchange', diagnostics: { error },
    }));
    expect(harness.clearDpopStorage).not.toHaveBeenCalled();
    expect(harness.getDpopState()).toEqual(persistentState);
    expect(harness.dpopRequest).not.toHaveBeenCalled();
  });

  it('invalidates the bundle only for an exact decoded reauth-required response', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.exchangeDpopToken.mockResolvedValue({
      kind: 'error',
      status: 401,
      error: 'reauth-required',
    });
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(401);
    expect(decodeDpopTokenExchangeError(await response.json()))
      .toEqual({ error: 'reauth-required' });
    expect(harness.clearDpopStorage).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000002',
    );
    expect(harness.getDpopState().credential).toBeNull();
    expect(harness.broadcast).toHaveBeenCalledTimes(1);
  });

  it('keeps an expired bundle until exchange decodes reauth-required', async () => {
    const harness = createHarness();
    const expiredIssuedAt = Math.floor(Date.now() / 1_000)
      - DPOP_GRANT_TTL_SECONDS
      - 60;
    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000040',
      [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
      expiredIssuedAt,
    ));
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    await expect(facade.requireConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({
      kind: 'failure',
      failure: { reason: 'reauth-required' },
    });
    expect(harness.exchangeDpopToken).not.toHaveBeenCalled();
    expect(harness.clearDpopStorage).not.toHaveBeenCalled();
    expect(harness.getDpopState().credential).not.toBeNull();

    harness.exchangeDpopToken.mockResolvedValue({
      kind: 'error',
      status: 401,
      error: 'reauth-required',
    });
    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(401);
    expect(harness.clearDpopStorage).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000040',
    );
    expect(harness.getDpopState().credential).toBeNull();
  });

  it('does not resume a rejected generation when the anonymous commit fails', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.exchangeDpopToken.mockResolvedValue({
      kind: 'error',
      status: 401,
      error: 'reauth-required',
    });
    harness.clearDpopStorage.mockResolvedValue({
      kind: 'failure',
      reason: 'storage-unavailable',
    });
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    const failedCommit = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(failedCommit.status).toBe(503);
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);

    const nextOperation = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(nextOperation.status).toBe(401);
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(1);
    expect(harness.getDpopState().credential).not.toBeNull();
  });

  it('reports storage failure without claiming DPoP login or logout success', async () => {
    const loginHarness = createHarness();
    loginHarness.setExternalBridge({
      bridgeId: 'b'.repeat(32),
      parent: {},
      targetOrigin: 'tauri://localhost',
    });
    loginHarness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    loginHarness.probeEmbedCookie.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    loginHarness.writeDpopCredential.mockResolvedValue({
      kind: 'failure',
      reason: 'storage-unavailable',
    });
    const login = startFacade(loginHarness, 'wiki-iframe');
    login.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(login.results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'credential-storage',
        reason: 'storage-unavailable',
      },
    });
    expect(login.facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(loginHarness.broadcast).not.toHaveBeenCalled();

    const logoutHarness = createHarness();
    logoutHarness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000030',
    ));
    logoutHarness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    logoutHarness.clearDpopStorage.mockResolvedValue({
      kind: 'failure',
      reason: 'storage-unavailable',
    });
    const logout = startFacade(logoutHarness, 'wiki-iframe');
    await flushMicrotasks();

    await expect(logout.facade.logout()).resolves.toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'credential-storage',
        reason: 'storage-unavailable',
      },
    });
    expect(logoutHarness.logout).not.toHaveBeenCalled();
    expect(logoutHarness.broadcast).not.toHaveBeenCalled();
    expect(logout.facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('preserves the bundle for mismatched errors and local proof failures', async () => {
    const mismatched = createHarness();
    mismatched.setDpopState(persistentDpopState());
    mismatched.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    mismatched.exchangeDpopToken.mockResolvedValue({
      kind: 'error',
      status: 403,
      error: 'reauth-required',
    });
    const first = startFacade(mismatched, 'wiki-iframe');
    await flushMicrotasks();

    const response = await first.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(response.status).toBe(403);
    expect(mismatched.clearDpopStorage).not.toHaveBeenCalled();
    expect(mismatched.getDpopState().credential).not.toBeNull();

    const signingFailure = createHarness();
    signingFailure.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000020',
    ));
    signingFailure.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    signingFailure.createDpopProof.mockResolvedValue({
      kind: 'failure',
      failure: {
        kind: 'terminal',
        stage: 'credential-establishment',
        reason: 'invalid-credential',
      },
    });
    const second = startFacade(signingFailure, 'wiki-iframe');
    await flushMicrotasks();

    const unavailable = await second.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(unavailable.status).toBe(503);
    expect(signingFailure.exchangeDpopToken).not.toHaveBeenCalled();
    expect(signingFailure.clearDpopStorage).not.toHaveBeenCalled();
    expect(signingFailure.getDpopState().credential).not.toBeNull();

    const resourceSigningFailure = createHarness();
    resourceSigningFailure.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000021',
    ));
    resourceSigningFailure.readSession.mockResolvedValue(
      success(UNAUTHENTICATED_SESSION),
    );
    resourceSigningFailure.createDpopProof
      .mockResolvedValueOnce(success('exchange-proof'))
      .mockResolvedValueOnce({
        kind: 'failure',
        failure: {
          kind: 'terminal',
          stage: 'credential-establishment',
          reason: 'invalid-credential',
        },
      });
    const third = startFacade(resourceSigningFailure, 'wiki-iframe');
    await flushMicrotasks();

    const resourceUnavailable = await third.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(resourceUnavailable.status).toBe(503);
    expect(resourceSigningFailure.exchangeDpopToken).toHaveBeenCalledTimes(1);
    expect(resourceSigningFailure.dpopRequest).not.toHaveBeenCalled();
    expect(resourceSigningFailure.clearDpopStorage).not.toHaveBeenCalled();
    expect(resourceSigningFailure.getDpopState().credential).not.toBeNull();
  });

  it('retries invalid exchange proof once and then stops without clearing the bundle', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.exchangeDpopToken.mockResolvedValue({
      kind: 'error',
      status: 400,
      error: 'invalid-dpop-proof',
    });
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(400);
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(2);
    expect(harness.createDpopProof).toHaveBeenCalledTimes(2);
    expect(harness.clearDpopStorage).not.toHaveBeenCalled();
    expect(harness.getDpopState().credential).not.toBeNull();
  });

  it('keeps a recovered proof retry out of diagnostics', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    harness.exchangeDpopToken.mockResolvedValueOnce({
      kind: 'error', status: 400, error: 'invalid-dpop-proof',
    });
    const onFailure = vi.fn();
    const { facade } = startFacade(harness, 'wiki-iframe', true, onFailure);
    await flushMicrotasks();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(204);
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(2);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('ends an in-flight token exchange without starting a late consumer request', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const pending = deferred<Awaited<ReturnType<BrowserAuthPorts['http']['exchangeDpopToken']>>>();
    harness.exchangeDpopToken.mockReturnValueOnce(pending.promise);
    const { facade } = startFacade(harness, 'wiki-iframe');
    const reading = facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, '/api/v1/characters/applause/quota');
    const outcome = expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    await flushMicrotasks();
    const signal = harness.exchangeDpopToken.mock.calls.at(-1)?.[2];
    facade.stop();
    expect(signal?.aborted).toBe(true);
    pending.resolve({ kind: 'success', value: { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      tokenType: 'DPoP', accessToken: 'late-token', expiresAt: new Date(Date.now() + 60_000).toISOString() } });
    await outcome;
    expect(harness.dpopRequest).not.toHaveBeenCalled();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each([204, 401])('releases the first 401 body and bounds recovery when the retry returns %s', async (status) => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const retryBody = status === 204 ? null : 'Still unauthorized';
    harness.dpopRequest
      .mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { status: 401 }))
      .mockResolvedValueOnce(new Response(retryBody, { status }));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await flushMicrotasks();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(status);
    await expect(response.text()).resolves.toBe(retryBody ?? '');
    expect(cancel).toHaveBeenCalledOnce();
    expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(2);
    expect(harness.dpopRequest).toHaveBeenCalledTimes(2);
    expect(harness.createDpopProof).toHaveBeenCalledTimes(4);
    expect(harness.clearDpopStorage).not.toHaveBeenCalled();
    expect(harness.getDpopState().credential).not.toBeNull();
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

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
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

  describe('client clock skew', () => {
    function startSkewedLogin(slowMs: number, consumerPolicyId?: typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID) {
      const harness = createHarness();
      harness.setExternalBridge({ bridgeId: 'b'.repeat(32), parent: {}, targetOrigin: 'tauri://localhost' });
      if (consumerPolicyId) {
        harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
        harness.probeEmbedCookie.mockResolvedValue({ kind: 'failure', failure: {
          kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed',
        } });
      } else {
        harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
      }
      vi.spyOn(harness.ports.clock, 'now').mockImplementation(() => Date.now() - slowMs);
      const started = startFacade(harness, 'wiki-iframe');
      started.facade.startLogin('prompt', { returnTo: '/embed/applause', consumerPolicyId });
      return { harness, ...started };
    }

    async function settleLogin() {
      await flushMicrotasks();
      await vi.advanceTimersByTimeAsync(500);
      await flushMicrotasks();
    }

    it.each([0, 61_000, 5 * 60 * 1_000])('accepts a fresh external attempt on a clock %i ms slow', async (slowMs) => {
      const { harness, results } = startSkewedLogin(slowMs);
      await settleLogin();
      expect(harness.openExternal).toHaveBeenCalledOnce();
      expect(results[0]).toMatchObject({ kind: 'authenticated' });
    });

    it('rejects an external attempt deadline beyond the skew bound', async () => {
      const { harness, results } = startSkewedLogin(7 * 60 * 1_000);
      await settleLogin();
      expect(harness.openExternal).not.toHaveBeenCalled();
      expect(results[0]).toMatchObject({
        kind: 'failure', failure: { stage: 'attempt-create', reason: 'unauthorized' },
      });
    });

    it('keeps the local attempt window within the protocol maximum on a slow clock', async () => {
      const harness = createHarness();
      harness.pollExternalAttempt.mockResolvedValue(success({ status: 'pending' }));
      harness.setExternalBridge({ bridgeId: 'b'.repeat(32), parent: {}, targetOrigin: 'tauri://localhost' });
      harness.readSession.mockResolvedValueOnce(success(UNAUTHENTICATED_SESSION));
      vi.spyOn(harness.ports.clock, 'now').mockImplementation(() => Date.now() - 4 * 60 * 1_000);
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { returnTo: '/embed/applause' });
      await settleLogin();
      expect(harness.openExternal).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(6 * 60 * 1_000);
      expect(results).toMatchObject([{
        kind: 'failure', failure: { stage: 'result-poll', reason: 'deadline-exceeded' },
      }]);
    });

    it.each([0, 2_000, 4 * 60 * 1_000])('establishes and uses a DPoP grant on a clock %i ms slow', async (slowMs) => {
      const { harness, facade, results } = startSkewedLogin(slowMs, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      expect(results).toMatchObject([{ kind: 'authorized' }]);
      expect(harness.writeDpopCredential).toHaveBeenCalledOnce();
      const response = await facade.fetchConsumer(
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        '/api/v1/characters/applause/quota?characterId=52',
      );
      expect(response.status).toBe(204);
      expect(harness.dpopRequest).toHaveBeenCalledOnce();
    });

    it('rejects a DPoP grant issued beyond the skew bound', async () => {
      const harness = createHarness();
      harness.setExternalBridge({ bridgeId: 'b'.repeat(32), parent: {}, targetOrigin: 'tauri://localhost' });
      harness.readSession.mockResolvedValue(success(UNAUTHENTICATED_SESSION));
      harness.probeEmbedCookie.mockResolvedValue({ kind: 'failure', failure: {
        kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed',
      } });
      harness.pollDpopAttempt.mockImplementationOnce(async (attempt) => success({
        status: 'succeeded',
        attempt,
        grant: dpopGrant(undefined, undefined, Math.floor(Date.now() / 1_000) + 6 * 60),
      }));
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
      await settleLogin();
      expect(results[0]).toMatchObject({
        kind: 'failure', failure: { stage: 'credential-establishment', reason: 'invalid-credential' },
      });
      expect(harness.writeDpopCredential).not.toHaveBeenCalled();
    });

    it('rejects an access token expiring beyond the skew bound', async () => {
      const { harness, facade } = startSkewedLogin(0, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      harness.exchangeDpopToken.mockImplementationOnce(async (request) => success({
        consumerPolicyId: request.consumerPolicyId,
        tokenType: 'DPoP',
        accessToken: 'access.header.signature',
        expiresAt: new Date(Date.now() + 11 * 60 * 1_000).toISOString(),
      }));
      const response = await facade.fetchConsumer(
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        '/api/v1/characters/applause/quota?characterId=52',
      );
      expect(response.status).toBe(503);
      expect(harness.dpopRequest).not.toHaveBeenCalled();
    });

    it('does not cache an access token past its lifetime on a slow clock', async () => {
      const { harness, facade } = startSkewedLogin(2 * 60 * 1_000, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      const path = '/api/v1/characters/applause/quota?characterId=52';
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      expect(harness.exchangeDpopToken).toHaveBeenCalledOnce();
      vi.setSystemTime(Date.now() + 5 * 60 * 1_000 + 1_000);
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      expect(harness.exchangeDpopToken).toHaveBeenCalledTimes(2);
    });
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

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    expect(resolveOld).toBeDefined();

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await flushMicrotasks();
    resolveOld?.(success({
      attempt: encodeBoundDpopAttempt({
        attemptId: 'o'.repeat(32),
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        jkt: 'j'.repeat(43),
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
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
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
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
    expect(harness.submitLoginForm).not.toHaveBeenCalled();
  });
});
