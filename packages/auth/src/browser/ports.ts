import type {
  AuthResultChannelMessage,
  AuthSessionResponse,
  AuthSurface as ProtocolAuthSurface,
  AuthWindowMode,
  BoundDpopAttemptEnvelope,
  DpopAttemptCreateResponse,
  DpopAttemptResultResponse,
  ExternalAuthAttemptCreateResponse,
  ExternalAuthAttemptResultResponse,
  PendingAuthRedirect,
  ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import type { AuthAdapterFailure } from './types';

export type AuthHttpResult<Value> =
  | Readonly<{ kind: 'success'; value: Value }>
  | Readonly<{ kind: 'failure'; failure: AuthAdapterFailure }>;

export type AuthEmptyHttpResult = AuthHttpResult<undefined>;

export type AuthDpopKeyHandle = Readonly<{
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
}>;

export type AuthDpopKeyBinding = Readonly<{
  key: AuthDpopKeyHandle;
  jkt: string;
}>;

export type AuthDpopProofInput = Readonly<{
  accessToken: string;
  method: string;
  url: string;
}>;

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
  createStartUrl(
    surface: ProtocolAuthSurface,
    mode: AuthWindowMode,
    returnTo: string,
    requestId?: string,
  ): string;
  reservePopup(): AuthPopupHandle | null;
  navigatePopup(popup: AuthPopupHandle, url: string): boolean;
  openPopup(url: string): AuthPopupHandle | null;
  focusPopup(popup: AuthPopupHandle): void;
  closePopup(popup: AuthPopupHandle): void;
  isPopupClosed(popup: AuthPopupHandle | null): boolean;
  isPopupSource(popup: AuthPopupHandle, source: unknown): boolean;
  assign(url: string): void;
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
  subscribeCapability(listener: (bridge: ExternalAuthBridge) => void): () => void;
}>;

export type AuthSessionBroadcastPort = Readonly<{
  broadcast(): void;
  subscribe(listener: () => void): () => void;
}>;

export type AuthLifecyclePort = Readonly<{
  isEmbeddedContext(): boolean;
  isVisible(): boolean;
  subscribeVisible(listener: () => void): () => void;
}>;

export type AuthClockPort = Readonly<{
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(timer: unknown): void;
  delay(delayMs: number, signal: AbortSignal): Promise<void>;
}>;

export type BrowserAuthPorts = Readonly<{
  dpop: AuthDpopConsumerPort;
  http: AuthHttpPort;
  navigation: AuthNavigationPort;
  storageAccess: AuthStorageAccessPort;
  externalBrowser: AuthExternalBrowserPort;
  sessionBroadcast: AuthSessionBroadcastPort;
  lifecycle: AuthLifecyclePort;
  clock: AuthClockPort;
}>;
