import type { AuthMessageKey } from './messages';
import type {
  AuthSessionResponse,
  AuthSessionUnauthenticatedReason,
  AuthStatus,
  DiscordAuthStartRequest,
  ConsumerPolicyId as ContractConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import type { RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';

export type ConsumerPolicyId = ContractConsumerPolicyId;

export type AuthSurface =
  | 'wiki-top-level'
  | 'wiki-iframe'
  | 'workshop-top-level'
  | 'workshop-tavern-iframe';

/**
 * How a sign-in reaches Discord: by leaving this document, or beside it in a
 * new tab or in the browser that a verified host opens.
 */
export type AuthNavigation = 'redirect' | 'new-tab' | 'external-browser';

export type AuthFailureStage =
  | 'capability-probe'
  | 'navigation'
  | 'attempt-create'
  | 'oauth-callback'
  | 'result-poll'
  | 'credential-establishment'
  | 'credential-storage'
  | 'grant-exchange'
  | 'resource-request'
  | 'session-confirmation';

/**
 * Correlates a rejected fetch without its URL query, body or credentials: the
 * same-origin path without its `/api/auth` segment.
 */
type AuthRequestCorrelation = RequestLifetimeFacts & Readonly<{ endpoint: string }>;

/**
 * The sign-in state this page last confirmed. A failed read says nothing
 * about the session itself, so this never means that the user was signed out.
 */
export type AuthKnownSession = 'authenticated' | 'anonymous' | 'unknown';

/** Diagnostic evidence stays in this browser's memory, outside auth wire/storage contracts. */
export type AuthFailureDiagnostics = Readonly<{
  error: unknown;
  status?: number;
  failureId?: string;
  request?: AuthRequestCorrelation;
  /** How often a retried read was made before this failure was final; absent where nothing retries. */
  attempts?: number;
  /** What the page knew before a session read failed. */
  sessionBefore?: AuthKnownSession;
}>;

export type AuthAdapterFailure = Readonly<{
  diagnostics?: AuthFailureDiagnostics;
}> & (
  | Readonly<{
      kind: 'capability-unavailable';
      reason: 'cookie-roundtrip-missed' | 'verified-host-unsupported';
    }>
  | Readonly<{
      kind: 'retryable';
      stage: AuthFailureStage;
      /** `network`: no response arrived; `response-interrupted`: one started and its body stopped. */
      reason: 'network' | 'response-interrupted' | 'deadline-exceeded' | 'server-unavailable';
    }>
  | Readonly<{
      kind: 'terminal';
      stage: AuthFailureStage;
      reason:
        | 'invalid-request'
        | 'unauthorized'
        | 'forbidden'
        | 'invalid-oauth-state'
        | 'invalid-credential'
        | 'response-not-json'
        | 'invalid-schema'
        | 'unsupported-schema'
        | 'navigation-unavailable'
        | 'cookie-missing'
        | 'session-invalid'
        | 'session-superseded'
        | 'storage-unavailable'
        | 'reauth-required'
        | 'consumer-not-authorized'
        | 'resource-unauthorized'
        | 'rate-limited';
    }>
  | Readonly<{
      kind: 'terminal';
      stage: AuthFailureStage;
      reason: 'unexpected-http-status';
      status: number;
    }>);

/**
 * The reason a report classifies the failure by. A flow that threw instead of
 * answering has status 0 and no reason: its exception is the only evidence,
 * and unrelated exceptions must not share one group.
 */
export function authFailureReason(failure: AuthAdapterFailure): AuthAdapterFailure['reason'] | undefined {
  return failure.reason === 'unexpected-http-status' && failure.status === 0 ? undefined : failure.reason;
}

export type AuthRecoveryAction =
  | 'retry-current-stage'
  | 'restart-login'
  | 'open-top-level-workshop'
  | 'refresh-page'
  | 'update-host'
  | 'adjust-cookie-settings'
  | 'none';

export type AuthTerminalPresentation = Readonly<{
  severity: 'info' | 'error';
  messageKey: AuthMessageKey;
  actions: readonly AuthRecoveryAction[];
}>;

export type AuthFlowPhase =
  | 'idle'
  /** A link is being prepared for a sign-in the user has not asked for yet. */
  | 'preparing'
  | 'probing'
  | 'authorizing'
  | 'waiting-result'
  | 'establishing-session'
  | 'verifying-session'
  | 'authenticated'
  | 'failed'
  | 'cancelled';

export type BrowserConsumerAuthorization = Readonly<{
  consumerPolicyId: ConsumerPolicyId;
  authorizationId: string;
  expiresAt: string;
}>;

export type BrowserAuthLoginIntent = DiscordAuthStartRequest['surface'];
export type AuthenticatedSession = Extract<AuthSessionResponse, { authenticated: true }>;

export type BrowserAuthLoginResult =
  | Readonly<{
      kind: 'authenticated';
      intent: BrowserAuthLoginIntent;
      session: AuthenticatedSession;
    }>
  | Readonly<{
      kind: 'authorized';
      intent: BrowserAuthLoginIntent;
      authorization: BrowserConsumerAuthorization;
    }>
  | Readonly<{
      kind: 'failure';
      intent: BrowserAuthLoginIntent;
      failure: AuthAdapterFailure;
      presentation: AuthTerminalPresentation;
    }>
  | Readonly<{
      kind: 'user-cancelled';
      intent: BrowserAuthLoginIntent;
      presentation: AuthTerminalPresentation;
    }>
  | Readonly<{
      kind: 'redirected';
      intent: BrowserAuthLoginIntent;
    }>;

export type BrowserAuthSnapshot = Readonly<{
  status: AuthStatus;
  session?: AuthenticatedSession;
  /**
   * Increments for every authoritative session application, including a
   * same-account refresh. Consumers can use it to refresh account-scoped data
   * without owning a second session state machine.
   */
  sessionRevision: number;
  consumerAuthorizations: readonly BrowserConsumerAuthorization[];
  flow: Readonly<{
    generation: number;
    phase: AuthFlowPhase;
    noticeKey?: AuthMessageKey;
    /** The click the sign-in waits for: to open Discord, or to read the session afterwards. */
    continuation?: 'authorize' | 'confirm-session';
  }>;
}>;

export function isBrowserAuthLoginPending(flow: BrowserAuthSnapshot['flow']): boolean {
  return flow.phase === 'probing'
    || flow.phase === 'authorizing'
    || flow.phase === 'waiting-result'
    || flow.phase === 'establishing-session'
    || flow.phase === 'verifying-session';
}

export type BrowserAuthConsumerResult =
  | Readonly<{
      kind: 'authorized';
      authorization?: BrowserConsumerAuthorization;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      reason: AuthSessionUnauthenticatedReason;
    }>
  | Readonly<{
      kind: 'failure';
      failure: AuthAdapterFailure;
      presentation: AuthTerminalPresentation;
    }>
  | Readonly<{ kind: 'superseded' }>;

export type BrowserAuthSessionResult =
  | Readonly<{ kind: 'authenticated'; session: AuthenticatedSession }>
  | Readonly<{
      kind: 'unauthenticated';
      reason: AuthSessionUnauthenticatedReason;
    }>
  | Readonly<{
      kind: 'failure';
      failure: AuthAdapterFailure;
      presentation: AuthTerminalPresentation;
    }>
  | Readonly<{ kind: 'superseded' }>;

export type BrowserAuthLogoutResult =
  | Readonly<{ kind: 'success' }>
  | Readonly<{
      kind: 'failure';
      failure: AuthAdapterFailure;
      presentation: AuthTerminalPresentation;
    }>;
