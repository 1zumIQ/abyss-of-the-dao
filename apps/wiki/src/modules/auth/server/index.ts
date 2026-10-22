import 'server-only';

export {
  AuthConfigError,
  readDpopConsumerRuntimeConfig,
  readAuthSessionRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
  type AuthEnvironment,
  type AuthSessionRuntimeConfig,
  type DpopConsumerRuntimeConfig,
  type DiscordOAuthRuntimeConfig,
} from './config';
export {
  parseAuthSessionRuntimeConfigSchema,
  parseDpopConsumerRuntimeConfigSchema,
  parseDiscordOAuthRuntimeConfigSchema,
  type AuthOwnedDiscordOAuthRuntimeConfig,
  type AuthOwnedSessionRuntimeConfig,
  type AuthRuntimeEnvVariable,
  type DpopConsumerRuntimeEnvVariable,
} from '@/modules/auth/config';
export {
  AUTH_NO_STORE_HEADERS,
  authError,
  authJson,
  authServiceUnavailable,
  logAuthRequestFailure,
} from './response';
export {
  defineAuthRoute,
  type AuthRouteContext,
  type AuthRouteDefinition,
} from './route';
export {
  authCookieName,
  clearAuthCookies,
  clearOAuthStateCookie,
  setAuthCookie,
  setOAuthStateCookie,
  AUTH_SESSION_TTL_SECONDS,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readPrimaryRequestSession,
  readRequestSession,
  toAuthSessionResponse,
  type DiscordSession,
  type RequestSession,
  type RequestSessionInspection,
  type RequestSessionUnauthenticatedReason,
} from '@/modules/auth/session/server';
export {
  createDiscordAuthorizeUrl,
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createOAuthStartErrorResponse,
  createOAuthState,
  createPkcePair,
  DiscordProviderError,
  exchangeDiscordCode,
  fetchDiscordAvatar,
  normalizeAuthReturnTo,
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  isDiscordOAuthStartFormRequest,
  parseDiscordOAuthStartRequest,
  readOAuthCallbackContext,
  type DiscordOAuthAttemptStartRequest,
  type OAuthCallbackContext,
  type OAuthState,
} from '@/modules/auth/discord-oauth/server';
