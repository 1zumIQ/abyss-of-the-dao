/**
 * An in-memory browser and Auth server for the browser Auth facade tests.
 *
 * Every port the facade owns is a real boundary (HTTP, navigation, Storage
 * Access, IndexedDB, WebCrypto, BroadcastChannel, the clock). The fake keeps
 * their state: the session Cookie the server sees, whether embed Cookies
 * survive a round trip, the persisted DPoP bundle, the navigations the page
 * dispatched and the requests the server received. Tests change that state
 * and assert what the facade reports, stores, sends or navigates to.
 */
import * as Clock from 'effect/Clock';
import type * as Duration from 'effect/Duration';
import * as TestClock from 'effect/testing/TestClock';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import {
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeAuthResultMessage,
  type AuthResultChannelMessage,
  type AuthSessionResponse,
  type DiscordAuthStartRequest,
  type PendingAuthRedirect,
  type WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { createBrowserAuthFacade, type BrowserAuthFacade } from '../facade';
import type {
  AuthAdapterFailure,
  AuthSurface,
  BrowserAuthLoginResult,
} from '../types';
import type {
  AuthDpopConsumerPort,
  AuthDpopPersistentState,
  AuthDpopStoragePort,
  AuthHttpPort,
  AuthHttpResult,
  AuthStorageAccessPort,
  AuthWindowMessage,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from '../ports';

type ConsumerPolicyId =
  | typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID
  | typeof WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID;

export const AUTHENTICATED_SESSION = {
  authenticated: true,
  profile: {
    username: 'dao_user',
    displayName: '道友',
    avatarUrl: null,
  },
  sessionKey: 'test_auth_session_key_1234',
  expiresAt: '2026-08-12T08:00:00.000Z',
} as const satisfies AuthSessionResponse;

export const REPLACEMENT_SESSION = {
  ...AUTHENTICATED_SESSION,
  profile: {
    ...AUTHENTICATED_SESSION.profile,
    username: 'replacement_user',
  },
  sessionKey: 'replacement_auth_session_key_5678',
} as const satisfies AuthSessionResponse;

export const UNAUTHENTICATED_SESSION = {
  authenticated: false,
  reason: 'cookie-missing',
} as const satisfies AuthSessionResponse;

export const AUTH_ATTEMPT_TIMEOUT_MS = 5 * 60 * 1_000;
export const REQUEST_ID = 'r'.repeat(32);
export const EXTERNAL_AUTH_START_URL = `https://wiki.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${'a'.repeat(32)}`;
export const WORKSHOP_EXTERNAL_AUTH_START_URL = `https://wiki.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fworkshop%2Fdrafts%2Factive&attemptId=${'a'.repeat(32)}`;
export const DPOP_START_URL = `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${REQUEST_ID}`;
export const EXTERNAL_BRIDGE = {
  bridgeId: 'b'.repeat(32),
  parent: {},
  targetOrigin: 'tauri://localhost',
} as const satisfies ExternalAuthBridge;
const COOKIE_ROUNDTRIP_MISSED = {
  kind: 'capability-unavailable',
  reason: 'cookie-roundtrip-missed',
} as const satisfies AuthAdapterFailure;

function encodedJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function dpopGrant(
  jkt = 'j'.repeat(43),
  consumerPolicyIds: readonly ConsumerPolicyId[] = [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
  issuedAt = Math.floor(fixtureNow() / 1_000),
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

export function persistentDpopState(
  generation = '00000000-0000-4000-8000-000000000002',
  consumerPolicyIds: readonly ConsumerPolicyId[] = [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
  issuedAt = Math.floor(fixtureNow() / 1_000),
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

export function success<Value>(value: Value): AuthHttpResult<Value> {
  return { kind: 'success', value };
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((next, fail) => {
    resolve = next;
    reject = fail;
  });
  return { promise, resolve, reject };
}

let testClock: TestRunner | undefined;

function currentTestClock(): TestRunner {
  if (!testClock) throw new Error('Call startAuthTestClock() in beforeEach before using the Auth fake');
  return testClock;
}

/** Starts the virtual clock every harness and facade of the test runs on, at `at`. */
export async function startAuthTestClock(at: string): Promise<void> {
  testClock = makeTestRunner();
  await testClock.runner.runPromiseExit(TestClock.setTime(Date.parse(at)));
}

export async function stopAuthTestClock(): Promise<void> {
  await testClock?.dispose();
  testClock = undefined;
}

/** The test's local time in milliseconds. */
export function fixtureNow(): number {
  return currentTestClock().runner.runSync(Clock.currentTimeMillis);
}

/**
 * Lets the work the last step started run as far as it can without time
 * passing: every promise chain the fake ports settle, and every task the
 * facade scheduled.
 */
export function settle(): Promise<void> {
  return currentTestClock().advance(0);
}

/** Moves the virtual clock, running every delay and deadline that falls due on the way. */
export function advance(duration: Duration.Input): Promise<void> {
  return currentTestClock().advance(duration);
}

/** Every request or platform call the fake answers, named by what it reaches. */
type Operations = {
  'session': AuthHttpPort['readSession'];
  'embed-probe': AuthHttpPort['probeEmbedCookie'];
  'embed-bootstrap': AuthHttpPort['bootstrapEmbedSession'];
  'embed-sync': AuthHttpPort['synchronizeEmbedFallback'];
  'logout': AuthHttpPort['logout'];
  'external-create': AuthHttpPort['createExternalAttempt'];
  'external-poll': AuthHttpPort['pollExternalAttempt'];
  'dpop-create': AuthHttpPort['createDpopAttempt'];
  'dpop-poll': AuthHttpPort['pollDpopAttempt'];
  'token-exchange': AuthHttpPort['exchangeDpopToken'];
  'resource': AuthDpopConsumerPort['request'];
  'dpop-key': AuthDpopConsumerPort['createKey'];
  'dpop-proof': AuthDpopConsumerPort['createProof'];
  'dpop-read': AuthDpopStoragePort['read'];
  'dpop-write': AuthDpopStoragePort['writeCredential'];
  'dpop-clear': AuthDpopStoragePort['clear'];
  'storage-access': () => Promise<StorageAccessResult>;
  'storage-access-query': AuthStorageAccessPort['query'];
};
type OperationName = keyof Operations;
type Args<Name extends OperationName> = Parameters<Operations[Name]>;
type Result<Name extends OperationName> = Awaited<ReturnType<Operations[Name]>>;
type Handler<Name extends OperationName> = (...args: Args<Name>) => Promise<Result<Name>>;

const SIGNAL_ARGUMENT: Partial<Record<OperationName, number>> = {
  'session': 0,
  'embed-probe': 0,
  'embed-bootstrap': 1,
  'embed-sync': 0,
  'logout': 0,
  'external-create': 2,
  'external-poll': 2,
  'dpop-create': 1,
  'dpop-poll': 2,
  'token-exchange': 2,
};

/** A request the fake has not answered yet. */
type HeldRequest<Name extends OperationName> = Readonly<{
  resolve(value: Result<Name>): void;
  reject(reason: unknown): void;
  readonly requested: boolean;
  readonly args: Args<Name> | undefined;
  readonly signal: AbortSignal | undefined;
}>;

type Navigation =
  | Readonly<{ kind: 'login-form'; request: DiscordAuthStartRequest }>
  | Readonly<{ kind: 'auth-attempt'; href: string }>
  | Readonly<{ kind: 'external-browser'; bridge: ExternalAuthBridge; href: string }>;

/** Server and browser state that several tabs of one browser share. */
type SharedState = {
  /** The first-party session Cookie. */
  session: AuthSessionResponse;
  /** The server-owned embed fallback a document without Storage Access reads. */
  fallbackSession: AuthSessionResponse;
  rejectsCookieDeletion: boolean;
  dpopState: AuthDpopPersistentState;
  dpopGeneration: number;
  readonly tabs: Set<{ deliverBroadcast(): void }>;
};

function nextGeneration(shared: SharedState): string {
  shared.dpopGeneration += 1;
  return `00000000-0000-4000-8000-${String(shared.dpopGeneration).padStart(12, '0')}`;
}

type FakeBrowserAuth = ReturnType<typeof createHarness>;

/**
 * One browser tab. Pass `sharing` to open another tab of the same browser:
 * both see one Cookie jar and one DPoP store, and each receives the other's
 * session broadcasts.
 */
export function createHarness(options: { sharing?: FakeBrowserAuth } = {}) {
  const shared: SharedState = options.sharing?.shared ?? {
    session: AUTHENTICATED_SESSION,
    fallbackSession: UNAUTHENTICATED_SESSION,
    rejectsCookieDeletion: false,
    dpopState: {
      schemaVersion: 2,
      generation: '00000000-0000-4000-8000-000000000001',
      credential: null,
    },
    dpopGeneration: 1,
    tabs: new Set(),
  };
  const popup = { closed: false };
  const navigations: Navigation[] = [];
  const pendingRedirects: PendingAuthRedirect[] = [];
  const windowListeners = new Set<(message: AuthWindowMessage) => void>();
  const resultChannelListeners = new Set<(message: AuthResultChannelMessage) => void>();
  const broadcastListeners = new Set<() => void>();
  const visibleListeners = new Set<() => void>();
  const openFailureListeners = new Set<() => void>();
  let broadcasts = 0;
  let externalBridge: ExternalAuthBridge | null = null;
  let visible = true;
  let prefersRedirect = false;
  let navigationAvailable = true;
  let embedCookies: 'available' | 'blocked' = 'available';
  let storageAccess: StorageAccessResult = { attempted: false, granted: false };
  let firstPartyCookies: 'readable' | 'needs-storage-access' | 'granted' = 'readable';
  const visibleSession = () => (
    firstPartyCookies === 'needs-storage-access' ? shared.fallbackSession : shared.session
  );
  let externalStartUrl = EXTERNAL_AUTH_START_URL;
  let grantedConsumers: readonly ConsumerPolicyId[] = [WIKI_APPLAUSE_CONSUMER_POLICY_ID];
  let dpopStorageSupported = true;
  let clockOffsetMs = 0;
  let storedResult: ReturnType<BrowserAuthPorts['navigation']['readStoredRedirectResult']> = null;

  const received = new Map<OperationName, unknown[][]>();
  const overrides = new Map<OperationName, Handler<OperationName>>();
  const nextResponses = new Map<OperationName, Handler<OperationName>[]>();
  const signInTriggers = new Map<OperationName, AuthSessionResponse>();

  function operation<Name extends OperationName>(name: Name, fallback: Handler<Name>): Operations[Name] {
    return ((...args: Args<Name>) => {
      const log = received.get(name) ?? [];
      log.push(args);
      received.set(name, log);
      const handler = (nextResponses.get(name)?.shift() ?? overrides.get(name) ?? fallback) as Handler<Name>;
      const session = signInTriggers.get(name);
      if (session === undefined) return handler(...args);
      return handler(...args).then((result) => {
        if ((result as { kind?: string }).kind === 'success' && signInTriggers.get(name) === session) {
          signInTriggers.delete(name);
          shared.session = session;
        }
        return result;
      });
    }) as Operations[Name];
  }

  const tab = {
    deliverBroadcast() {
      for (const listener of [...broadcastListeners]) listener();
    },
  };
  shared.tabs.add(tab);

  const ports: BrowserAuthPorts = {
    dpop: {
      isSupported: () => true,
      createKey: operation('dpop-key', async () => success({
        key: {
          privateKey: {} as CryptoKey,
          publicJwk: { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) },
        },
        jkt: 'j'.repeat(43),
      })),
      createProof: operation('dpop-proof', async () => success('signed-dpop-proof')),
      request: operation('resource', async () => new Response(null, { status: 204 })),
    },
    dpopStorage: {
      isSupported: () => dpopStorageSupported,
      read: operation('dpop-read', async () => (
        dpopStorageSupported
          ? { kind: 'success', state: shared.dpopState }
          : { kind: 'failure', reason: 'storage-unavailable' }
      )),
      writeCredential: operation('dpop-write', async (expectedGeneration, credential) => {
        if (shared.dpopState.generation !== expectedGeneration) {
          return { kind: 'superseded', state: shared.dpopState };
        }
        shared.dpopState = { schemaVersion: 2, generation: nextGeneration(shared), credential };
        return { kind: 'committed', state: shared.dpopState };
      }),
      clear: operation('dpop-clear', async (expectedGeneration) => {
        if (expectedGeneration !== undefined && shared.dpopState.generation !== expectedGeneration) {
          return { kind: 'superseded', state: shared.dpopState };
        }
        shared.dpopState = { schemaVersion: 2, generation: nextGeneration(shared), credential: null };
        return { kind: 'committed', state: shared.dpopState };
      }),
    },
    http: {
      readSession: operation('session', async () => success(visibleSession())),
      probeEmbedCookie: operation('embed-probe', async () => (
        embedCookies === 'available'
          ? success('available' as const)
          : { kind: 'failure', failure: COOKIE_ROUNDTRIP_MISSED }
      )),
      bootstrapEmbedSession: operation('embed-bootstrap', async () => success(undefined)),
      synchronizeEmbedFallback: operation('embed-sync', async () => {
        if (firstPartyCookies === 'needs-storage-access') {
          return { kind: 'failure', failure: { kind: 'terminal', stage: 'credential-establishment', reason: 'unauthorized' } };
        }
        shared.fallbackSession = shared.session;
        return success(undefined);
      }),
      logout: operation('logout', async () => {
        if (!shared.rejectsCookieDeletion) shared.session = UNAUTHENTICATED_SESSION;
        return success(undefined);
      }),
      createExternalAttempt: operation('external-create', async () => success({
        attemptId: 'a'.repeat(32),
        pollSecret: 's'.repeat(43),
        expiresAt: new Date(fixtureNow() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
        startUrl: externalStartUrl,
      })),
      pollExternalAttempt: operation('external-poll', async () => success({ status: 'succeeded' as const })),
      createDpopAttempt: operation('dpop-create', async (attempt) => success({
        attempt,
        pollSecret: 'p'.repeat(43),
        expiresAt: new Date(fixtureNow() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
        startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`,
      })),
      pollDpopAttempt: operation('dpop-poll', async (attempt) => success({
        status: 'succeeded' as const,
        attempt,
        grant: dpopGrant(attempt.data.jkt, grantedConsumers),
      })),
      exchangeDpopToken: operation('token-exchange', async (request) => success({
        consumerPolicyId: request.consumerPolicyId,
        tokenType: 'DPoP' as const,
        accessToken: 'access.header.signature',
        expiresAt: new Date(fixtureNow() + 5 * 60 * 1_000).toISOString(),
      })),
    },
    navigation: {
      currentOrigin: () => 'https://wiki.example',
      currentReturnTo: () => '/v52?tab=auth#account',
      prefersRedirect: () => prefersRedirect,
      createRequestId: () => REQUEST_ID,
      submitLoginForm(request) {
        if (!navigationAvailable) return false;
        navigations.push({ kind: 'login-form', request });
        return true;
      },
      submitAuthAttempt(href) {
        navigations.push({ kind: 'auth-attempt', href });
        return true;
      },
      popupSource: (source) => source === popup ? popup : null,
      closePopup(handle) {
        if (handle === popup) popup.closed = true;
      },
      isPopupClosed: (handle) => handle === null || (handle as typeof popup).closed,
      isPopupSource: (handle, source) => handle === source,
      storePendingRedirect(pending) {
        pendingRedirects.push(pending);
      },
      readStoredRedirectResult: () => storedResult,
      subscribeWindowMessages(listener) {
        windowListeners.add(listener);
        return () => windowListeners.delete(listener);
      },
      subscribeResultChannel(listener) {
        resultChannelListeners.add(listener);
        return () => resultChannelListeners.delete(listener);
      },
    },
    storageAccess: {
      query: operation('storage-access-query', async () => false),
      request(onResult) {
        const result = requestStorageAccess();
        if (onResult) void result.then(onResult);
        return result;
      },
    },
    externalBrowser: {
      openWorkshop: () => false,
      currentCapability: () => externalBridge,
      open(bridge, href) {
        navigations.push({ kind: 'external-browser', bridge, href });
        return true;
      },
      subscribeCapability: () => () => undefined,
      subscribeOpenFailure: (_bridge, listener) => {
        openFailureListeners.add(listener);
        return () => openFailureListeners.delete(listener);
      },
    },
    sessionBroadcast: {
      broadcast() {
        broadcasts += 1;
        for (const other of shared.tabs) if (other !== tab) other.deliverBroadcast();
      },
      subscribe(listener) {
        broadcastListeners.add(listener);
        return () => broadcastListeners.delete(listener);
      },
    },
    lifecycle: {
      isVisible: () => visible,
      subscribeVisible(listener) {
        visibleListeners.add(listener);
        return () => visibleListeners.delete(listener);
      },
    },
    // The wall clock can run ahead of or behind the timers, as on a skewed or sleeping machine.
    clock: { now: () => fixtureNow() + clockOffsetMs },
  };
  const requestStorageAccess = operation('storage-access', async () => {
    if (storageAccess.granted && firstPartyCookies === 'needs-storage-access') firstPartyCookies = 'granted';
    return storageAccess;
  });

  return {
    shared,
    ports,
    popup,

    // Server and browser state.
    signIn(session: AuthSessionResponse = AUTHENTICATED_SESSION) {
      shared.session = session;
    },
    signOut() {
      shared.session = UNAUTHENTICATED_SESSION;
    },
    /**
     * This document reads the first-party Cookie only after a granted Storage
     * Access request; until then it sees the server-owned embed fallback.
     */
    requireStorageAccess() {
      firstPartyCookies = 'needs-storage-access';
    },
    setFallbackSession(session: AuthSessionResponse) {
      shared.fallbackSession = session;
    },
    /** The session becomes `session` once the next `name` request succeeds. */
    sessionAfter(name: OperationName, session: AuthSessionResponse = AUTHENTICATED_SESSION) {
      signInTriggers.set(name, session);
    },
    /** The browser keeps the session Cookie after a logout request succeeds. */
    rejectCookieDeletion() {
      shared.rejectsCookieDeletion = true;
    },
    blockEmbedCookies() {
      embedCookies = 'blocked';
    },
    answerStorageAccess(result: StorageAccessResult) {
      storageAccess = result;
    },
    setExternalStartUrl(url: string) {
      externalStartUrl = url;
    },
    grantConsumers(consumerPolicyIds: readonly ConsumerPolicyId[]) {
      grantedConsumers = consumerPolicyIds;
    },
    blockNavigation() {
      navigationAvailable = false;
    },
    setClockOffset(offsetMs: number) {
      clockOffsetMs = offsetMs;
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
    setStoredResult(value: ReturnType<BrowserAuthPorts['navigation']['readStoredRedirectResult']>) {
      storedResult = value;
    },
    setDpopState(value: AuthDpopPersistentState) {
      shared.dpopState = value;
    },
    getDpopState() {
      return shared.dpopState;
    },
    setDpopStorageSupported(value: boolean) {
      dpopStorageSupported = value;
    },

    // Scripted server behaviour for failures and races.
    /** Answers every later `name` request with `handler`. */
    respond<Name extends OperationName>(name: Name, handler: Handler<Name>) {
      overrides.set(name, handler as Handler<OperationName>);
    },
    /** Answers only the next `name` request with `handler`. */
    respondOnce<Name extends OperationName>(name: Name, handler: Handler<Name>) {
      const queue = nextResponses.get(name) ?? [];
      queue.push(handler as Handler<OperationName>);
      nextResponses.set(name, queue);
    },
    /** Answers every later `name` request with `failure`. */
    fail(name: Exclude<OperationName, 'dpop-read' | 'dpop-write' | 'dpop-clear' | 'storage-access' | 'storage-access-query' | 'resource' | 'token-exchange'>, failure: AuthAdapterFailure) {
      overrides.set(name, async () => ({ kind: 'failure', failure }));
    },
    /** IndexedDB refuses every later DPoP bundle `name` operation. */
    failStorage(name: 'dpop-read' | 'dpop-write' | 'dpop-clear') {
      overrides.set(name, async () => ({ kind: 'failure', reason: 'storage-unavailable' }));
    },
    /** Leaves every later `name` request unanswered. */
    hang(name: OperationName) {
      overrides.set(name, () => new Promise(() => undefined));
    },
    /**
     * Holds the next `name` request until the test answers it. With `onAbort`
     * the request settles when its signal aborts: `'reject'` rejects with the
     * abort reason, any other value resolves with it.
     */
    hold<Name extends OperationName>(
      name: Name,
      options: { onAbort?: 'reject' | Result<Name> } = {},
    ): HeldRequest<Name> {
      const response = deferred<Result<Name>>();
      let args: Args<Name> | undefined;
      const signalOf = (values: Args<Name> | undefined) => {
        const index = SIGNAL_ARGUMENT[name];
        return index === undefined ? undefined : values?.[index] as AbortSignal | undefined;
      };
      this.respondOnce(name, ((...values: Args<Name>) => {
        args = values;
        const signal = signalOf(values);
        if (options.onAbort !== undefined && signal) {
          const onAbort = options.onAbort;
          signal.addEventListener('abort', () => {
            if (onAbort === 'reject') response.reject(signal.reason);
            else response.resolve(onAbort);
          }, { once: true });
        }
        return response.promise;
      }) as Handler<Name>);
      return {
        resolve: response.resolve,
        reject: response.reject,
        get requested() {
          return args !== undefined;
        },
        get args() {
          return args;
        },
        get signal() {
          return signalOf(args);
        },
      };
    },

    // What the facade did.
    /** The requests `name` received, oldest first. */
    requests<Name extends OperationName>(name: Name): readonly Args<Name>[] {
      return (received.get(name) ?? []) as Args<Name>[];
    },
    /** The abort signal of the latest `name` request. */
    lastSignal(name: OperationName): AbortSignal | undefined {
      const index = SIGNAL_ARGUMENT[name];
      const last = received.get(name)?.at(-1);
      return index === undefined ? undefined : last?.[index] as AbortSignal | undefined;
    },
    navigations: navigations as readonly Navigation[],
    navigationsOf<Kind extends Navigation['kind']>(kind: Kind) {
      return navigations.filter((navigation): navigation is Extract<Navigation, { kind: Kind }> => (
        navigation.kind === kind
      ));
    },
    pendingRedirects: pendingRedirects as readonly PendingAuthRedirect[],
    get broadcasts() {
      return broadcasts;
    },
    openFailureListenerCount: () => openFailureListeners.size,

    // Events from the page's surroundings.
    reportHostOpenFailure() {
      for (const listener of [...openFailureListeners]) listener();
    },
    emitWindowMessage(message: AuthWindowMessage) {
      for (const listener of [...windowListeners]) listener(message);
    },
    /** The login popup posts a successful result from the Wiki origin. */
    completePopup(result: { surface: 'embed' | 'settings' | 'prompt'; grant?: string }) {
      this.emitWindowMessage({
        origin: 'https://wiki.example',
        source: popup,
        data: encodeAuthResultMessage({
          type: AUTH_POPUP_MESSAGE_TYPE,
          requestId: REQUEST_ID,
          ok: true,
          ...result,
        } as Parameters<typeof encodeAuthResultMessage>[0]),
      });
    },
    emitResultChannel(message: AuthResultChannelMessage) {
      for (const listener of [...resultChannelListeners]) listener(message);
    },
    emitSessionBroadcast() {
      tab.deliverBroadcast();
    },
    emitVisible() {
      for (const listener of [...visibleListeners]) listener();
    },
  };
}

const startedFacades: BrowserAuthFacade[] = [];

type StartedFacade = Readonly<{
  facade: BrowserAuthFacade;
  results: BrowserAuthLoginResult[];
  failures: AuthAdapterFailure[];
}>;

/**
 * Starts a facade on `harness`, collecting its login results and reported
 * failures. `reporterThrows` makes the failure reporter throw after recording.
 */
export function startFacade(
  harness: FakeBrowserAuth,
  surface: AuthSurface = 'wiki-top-level',
  options: { adoptGrantedStorageAccessOnStart?: boolean; reporterThrows?: boolean } = {},
): StartedFacade {
  const results: BrowserAuthLoginResult[] = [];
  const failures: AuthAdapterFailure[] = [];
  const facade = createBrowserAuthFacade({
    surface,
    ports: harness.ports,
    runner: currentTestClock().runner,
    adoptGrantedStorageAccessOnStart: options.adoptGrantedStorageAccessOnStart ?? true,
    onFailure(failure) {
      failures.push(failure);
      if (options.reporterThrows) throw new Error('reporter failed');
    },
  });
  facade.subscribeLoginResults((result) => results.push(result));
  facade.start();
  startedFacades.push(facade);
  return { facade, results, failures };
}

export function stopStartedFacades(): void {
  for (const facade of startedFacades.splice(0)) facade.stop();
}
