export {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserAuthFacadeOptions,
  type BrowserAuthLoginOptions,
} from './facade';
export { authFailureReason, isBrowserAuthLoginPending } from './types';
export type {
  AuthAccessClass,
  AuthAdapterFailure,
  AuthCapabilities,
  AuthCapabilityState,
  AuthenticatedContext,
  AuthenticatedSession,
  AuthFailureDiagnostics,
  AuthFailureStage,
  AuthFlowPhase,
  AuthKnownSession,
  AuthNavigation,
  AuthPlan,
  AuthRecoveryAction,
  AuthSessionTransport,
  AuthSurface,
  AuthTerminalPresentation,
  BrowserAuthLoginIntent,
  BrowserAuthLoginResult,
  BrowserAuthConsumerResult,
  BrowserConsumerAuthorization,
  BrowserAuthLogoutResult,
  BrowserAuthSessionResult,
  BrowserAuthSnapshot,
  ConsumerPolicyId,
} from './types';

export { getAuthMessage, type AuthMessageKey } from './messages';
