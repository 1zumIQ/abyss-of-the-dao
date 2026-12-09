import type {
  AuthResultChannelMessage,
  AuthSessionResponse,
  BoundDpopAttemptEnvelope,
  DpopAttemptCreateResponse,
  DpopAttemptResultResponse,
  DpopTokenExchangeError,
  DpopTokenExchangeRequest,
  DpopTokenExchangeSuccess,
  DiscordAuthStartRequest,
  ExternalAuthAttemptCreateResponse,
  ExternalAuthAttemptResultResponse,
  PendingAuthRedirect,
  ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import type { AuthAdapterFailure } from './types';

export type AuthHttpResult<Value> =
  | Readonly<{ kind: 'success'; value: Value }>
  | Readonly<{ kind: 'failure'; failure: AuthAdapterFailure }>;

type AuthEmptyHttpResult = AuthHttpResult<undefined>;

/**
 * A native key is a nonextractable CryptoKey. The fallback is JavaScript-managed bytes for runtimes
 * without native key operations; see the DPoP specification for its weaker protection.
 */
export type AuthDpopKeyHandle =
  | Readonly<{ privateKey: CryptoKey; publicJwk: JsonWebKey }>
  | Readonly<{ privateKeySeed: Uint8Array<ArrayBuffer>; publicJwk: JsonWebKey }>;

type AuthDpopKeyBinding = Readonly<{
  key: AuthDpopKeyHandle;
  jkt: string;
}>;

type AuthDpopProofInput = Readonly<{
  method: string;
  url: string;
  accessToken?: string;
}>;

export type AuthDpopPersistentCredential = AuthDpopKeyHandle & Readonly<{
  grant: string;
}>;

export type AuthDpopPersistentState = Readonly<{
  /** Version 3, or down-level version 2 whenever it represents the state exactly. */
  schemaVersion: 2 | 3;
  generation: string;
  credential: AuthDpopPersistentCredential | null;
}>;

export type AuthDpopStorageFailure = Readonly<{
  kind: 'failure';
  reason: 'storage-unavailable';
}>;

type AuthDpopStorageReadResult =
  | Readonly<{ kind: 'success'; state: AuthDpopPersistentState }>
  | AuthDpopStorageFailure;

export type AuthDpopStorageMutationResult =
  | Readonly<{ kind: 'committed'; state: AuthDpopPersistentState }>
  | Readonly<{ kind: 'superseded'; state: AuthDpopPersistentState }>
  | AuthDpopStorageFailure;

export type AuthDpopStoragePort = Readonly<{
  isSupported(): boolean;
  read(): Promise<AuthDpopStorageReadResult>;
  writeCredential(
    expectedGeneration: string,
    credential: AuthDpopPersistentCredential,
  ): Promise<AuthDpopStorageMutationResult>;
  clear(expectedGeneration?: string): Promise<AuthDpopStorageMutationResult>;
}>;

export type AuthDpopTokenExchangeResult =
  | Readonly<{ kind: 'success'; value: DpopTokenExchangeSuccess }>
  | Readonly<{
      kind: 'error';
      status: number;
      error: DpopTokenExchangeError;
      retryAfterSeconds?: number;
      diagnostics?: AuthAdapterFailure['diagnostics'];
    }>
  | Readonly<{ kind: 'failure'; failure: AuthAdapterFailure }>;

export type AuthDpopConsumerPort = Readonly<{
  isSupported(): boolean;
  createKey(): Promise<AuthHttpResult<AuthDpopKeyBinding>>;
  createProof(
    key: AuthDpopKeyHandle,
    input: AuthDpopProofInput,
  ): Promise<AuthHttpResult<string>>;
  request(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}>;

export type AuthHttpPort = Readonly<{
  readSession(signal?: AbortSignal): Promise<AuthHttpResult<AuthSessionResponse>>;
  probeEmbedCookie(signal: AbortSignal): Promise<AuthHttpResult<'available'>>;
  bootstrapEmbedSession(grant: string, signal: AbortSignal): Promise<AuthEmptyHttpResult>;
  synchronizeEmbedFallback(signal: AbortSignal): Promise<AuthEmptyHttpResult>;
  logout(signal: AbortSignal): Promise<AuthEmptyHttpResult>;
  createExternalAttempt(
    returnTo: string,
    legalVersion: DiscordAuthStartRequest['legalVersion'],
    signal: AbortSignal,
  ): Promise<AuthHttpResult<ExternalAuthAttemptCreateResponse>>;
  pollExternalAttempt(
    attemptId: string,
    pollSecret: string,
    signal: AbortSignal,
  ): Promise<AuthHttpResult<ExternalAuthAttemptResultResponse>>;
  createDpopAttempt(
    attempt: BoundDpopAttemptEnvelope,
    signal: AbortSignal,
  ): Promise<AuthHttpResult<DpopAttemptCreateResponse>>;
  pollDpopAttempt(
    attempt: BoundDpopAttemptEnvelope,
    pollSecret: string,
    signal: AbortSignal,
  ): Promise<AuthHttpResult<DpopAttemptResultResponse>>;
  exchangeDpopToken(
    request: DpopTokenExchangeRequest,
    proof: string,
    signal?: AbortSignal,
  ): Promise<AuthDpopTokenExchangeResult>;
}>;

export type AuthPopupHandle = object;

export type AuthWindowMessage = Readonly<{
  data: unknown;
  origin: string;
  source: unknown;
}>;

export type AuthNavigationPort = Readonly<{
  currentOrigin(): string;
  currentReturnTo(): string;
  prefersRedirect(): boolean;
  createRequestId(): string;
  /** True means native submission was dispatched, not that a popup was opened. */
  submitLoginForm(request: DiscordAuthStartRequest): boolean;
  /** Dispatches native navigation on a fresh gesture; no popup handle is required. */
  submitAuthAttempt(href: string): boolean;
  popupSource(source: unknown): AuthPopupHandle | null;
  closePopup(popup: AuthPopupHandle): void;
  isPopupClosed(popup: AuthPopupHandle | null): boolean;
  isPopupSource(popup: AuthPopupHandle, source: unknown): boolean;
  storePendingRedirect(pending: PendingAuthRedirect): void;
  readStoredRedirectResult(): ResolvedAuthResultMessage | null;
  subscribeWindowMessages(listener: (message: AuthWindowMessage) => void): () => void;
  subscribeResultChannel(
    listener: (message: AuthResultChannelMessage) => void,
  ): () => void;
}>;

export type StorageAccessResult = Readonly<{
  attempted: boolean;
  granted: boolean;
}>;

export type AuthStorageAccessPort = Readonly<{
  query(): Promise<boolean>;
  /** The continuation runs in native fulfillment, or synchronously for known access. */
  request(onResult?: (result: StorageAccessResult) => void): Promise<StorageAccessResult>;
}>;

export type ExternalAuthBridge = Readonly<{
  bridgeId: string;
  parent: object;
  targetOrigin: string;
}>;

export type AuthExternalBrowserPort = Readonly<{
  currentCapability(): ExternalAuthBridge | null;
  open(bridge: ExternalAuthBridge, href: string): boolean;
  openWorkshop(returnTo: string): boolean;
  subscribeCapability(listener: (bridge: ExternalAuthBridge) => void): () => void;
  /** Calls `listener` when this bridge's host reports that its opener failed. */
  subscribeOpenFailure(bridge: ExternalAuthBridge, listener: () => void): () => void;
}>;

export type AuthSessionBroadcastPort = Readonly<{
  broadcast(): void;
  subscribe(listener: () => void): () => void;
}>;

export type AuthLifecyclePort = Readonly<{
  isVisible(): boolean;
  subscribeVisible(listener: () => void): () => void;
}>;

/**
 * The wall clock Auth compares expiry and deadlines against. Delays and
 * deadlines themselves run on the facade runner's Effect `Clock`.
 */
export type AuthClockPort = Readonly<{
  now(): number;
  /**
   * @deprecated Pass a `runner` to the facade instead. Given together with
   * `clearTimeout` and no `runner`, these timers still run the facade's
   * deadlines and delays.
   */
  setTimeout?(callback: () => void, delayMs: number): unknown;
  /** @deprecated See `setTimeout`. */
  clearTimeout?(timer: unknown): void;
  /**
   * @deprecated Pass a `runner` to the facade instead. Still used for poll
   * delays when given, so callers that skip waits keep doing so.
   */
  delay?(delayMs: number, signal: AbortSignal): Promise<void>;
}>;

export type BrowserAuthPorts = Readonly<{
  dpop: AuthDpopConsumerPort;
  dpopStorage: AuthDpopStoragePort;
  http: AuthHttpPort;
  navigation: AuthNavigationPort;
  storageAccess: AuthStorageAccessPort;
  externalBrowser: AuthExternalBrowserPort;
  sessionBroadcast: AuthSessionBroadcastPort;
  lifecycle: AuthLifecyclePort;
  clock: AuthClockPort;
}>;
