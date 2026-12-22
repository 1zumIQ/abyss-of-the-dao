export {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserAuthFacadeOptions,
  type BrowserAuthLoginOptions,
} from './facade';
export { authFailureReason, isBrowserAuthLoginPending } from './types';
export type {
  AuthAdapterFailure,
  AuthenticatedSession,
  AuthFailureDiagnostics,
  AuthFailureStage,
  AuthFlowPhase,
  AuthKnownSession,
  AuthNavigation,
  AuthPlan,
  AuthRecoveryAction,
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
