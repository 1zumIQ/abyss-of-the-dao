import type {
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
  PublicEd25519Jwk,
  PublicP256Jwk,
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
  | Readonly<{ privateKey: CryptoKey; publicJwk: PublicP256Jwk }>
  | Readonly<{ privateKeySeed: Uint8Array<ArrayBuffer>; publicJwk: PublicEd25519Jwk }>;

export type AuthDpopKeyBinding = Readonly<{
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
  /** Why, for this browser's report: an operation and an error, never a stored record. */
  cause?: unknown;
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

export type AuthNavigationPort = Readonly<{
  currentOrigin(): string;
  currentReturnTo(): string;
  createAttemptId(): string;
  /** Leaves this document. True means that native submission was dispatched. */
  submitLoginForm(request: DiscordAuthStartRequest & Readonly<{ mode: 'redirect' }>): boolean;
  /** Opens a tab from a click. True means that native navigation was dispatched, not that a tab opened. */
  submitAuthAttempt(href: string): boolean;
  storePendingRedirect(pending: PendingAuthRedirect): void;
  readStoredRedirectResult(): ResolvedAuthResultMessage | null;
}>;

export type StorageAccessResult = Readonly<{
  /** Whether the browser was asked, so a refusal may change after a first-party visit. */
  attempted: boolean;
  granted: boolean;
}>;

export type AuthStorageAccessPort = Readonly<{
  query(): Promise<boolean>;
  /** Asks the browser; call it inside a click. */
  request(): Promise<StorageAccessResult>;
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
