import type { AuthMessageKey } from './messages';
import type {
  AuthSessionResponse,
  ConsumerPolicyId as ContractConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import type { RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';

export type ConsumerPolicyId = ContractConsumerPolicyId;

export type AuthSurface =
  | 'wiki-top-level'
  | 'wiki-iframe'
  | 'tauri-wiki-iframe'
  | 'workshop-top-level'
  | 'workshop-tavern-iframe';

export type AuthAccessClass = 'full-session' | 'consumer';
export type AuthCapabilityState = 'available' | 'unavailable' | 'unknown';
export type AuthNavigation = 'redirect' | 'popup' | 'external-browser';
export type AuthSessionTransport = 'primary-cookie' | 'embed-cookie' | 'dpop';

export type AuthCapabilities = Readonly<{
  embedCookieRoundTrip: AuthCapabilityState;
  dpopKey: AuthCapabilityState;
  storageAccess: 'granted' | 'requestable' | 'unavailable' | 'unknown';
  externalBrowser: AuthCapabilityState;
}>;

export type AuthPlan =
  | Readonly<{
      kind: 'cookie-session';
      navigation: AuthNavigation;
      session: 'primary-cookie' | 'embed-cookie';
    }>
  | Readonly<{
      kind: 'dpop-consumer';
      navigation: Exclude<AuthNavigation, 'redirect'>;
      session: 'dpop';
      consumerPolicyId: ConsumerPolicyId;
    }>;

export type AuthPlanInput = Readonly<{
  surface: AuthSurface;
  accessClass: AuthAccessClass;
  capabilities: AuthCapabilities;
  consumerPolicyId: ConsumerPolicyId | null;
  preferredTopLevelNavigation: 'popup' | 'redirect';
}>;

export type AuthPlanDecision =
  | Readonly<{ kind: 'selected'; plan: AuthPlan }>
  | Readonly<{ kind: 'unavailable'; reason: 'capability-unavailable' }>
  | Readonly<{ kind: 'indeterminate'; reason: 'capability-unknown' }>;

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
  | 'allow-popup'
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
  | 'probing'
  | 'authorizing'
  | 'waiting-result'
  | 'establishing-session'
  | 'verifying-session'
  | 'authenticated'
  | 'failed'
  | 'cancelled';

export type AuthenticatedContext = Readonly<{
  kind: 'cookie-session';
  transport: 'primary-cookie' | 'embed-cookie';
  authorizationClass: 'full-session';
}> | Readonly<{
  kind: 'dpop-consumer';
  transport: 'dpop';
  authorizationClass: 'consumer';
  consumerPolicyId: ConsumerPolicyId;
}>;

export type BrowserConsumerAuthorization = Readonly<{
  consumerPolicyId: ConsumerPolicyId;
  authorizationId: string;
  expiresAt: string;
}>;

export type BrowserAuthLoginIntent = 'settings' | 'prompt';
export type AuthenticatedSession = Extract<AuthSessionResponse, { authenticated: true }>;

export type BrowserAuthLoginResult =
  | Readonly<{
      kind: 'authenticated';
      intent: BrowserAuthLoginIntent;
      session: AuthenticatedSession;
      context: AuthenticatedContext;
    }>
  | Readonly<{
      kind: 'authorized';
      intent: BrowserAuthLoginIntent;
      authorization: BrowserConsumerAuthorization;
      context: Extract<AuthenticatedContext, { kind: 'dpop-consumer' }>;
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
  status: 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';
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
      context: AuthenticatedContext;
      authorization?: BrowserConsumerAuthorization;
    }>
  | Readonly<{
      kind: 'unauthenticated';
      reason: Extract<AuthSessionResponse, { authenticated: false }>['reason'];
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
      reason: Extract<AuthSessionResponse, { authenticated: false }>['reason'];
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
