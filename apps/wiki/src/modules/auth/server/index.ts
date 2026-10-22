import 'server-only';

export {
  AuthConfigError,
  readDpopConsumerRuntimeConfig,
  readAuthSessionRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
} from './config';
export {
  AUTH_NO_STORE_HEADERS,
  authError,
  authJson,
  authServiceUnavailable,
  logAuthRequestFailure,
} from './response';
export {
  authCookieName,
  clearAuthCookies,
  clearOAuthStateCookie,
  setAuthCookie,
  setOAuthStateCookie,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readRequestSession,
  toAuthSessionResponse,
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
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  isDiscordOAuthStartFormRequest,
  parseDiscordOAuthStartRequest,
  readOAuthCallbackContext,
} from '@/modules/auth/discord-oauth/server';
