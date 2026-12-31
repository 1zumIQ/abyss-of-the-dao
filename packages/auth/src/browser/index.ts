export {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserAuthFacadeOptions,
} from './facade';
export type { BrowserAuthLoginOptions } from './login';
export { authFailureReason, isBrowserAuthLoginPending } from './types';
export type {
  AuthAdapterFailure,
  AuthenticatedSession,
  AuthFailureDiagnostics,
  AuthFailureStage,
  AuthFlowPhase,
  AuthKnownSession,
  AuthNavigation,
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
