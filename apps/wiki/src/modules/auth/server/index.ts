import 'server-only';

export {
  AuthConfigError,
  readAuthSessionRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
  type AuthEnvironment,
  type AuthSessionRuntimeConfig,
  type DiscordOAuthRuntimeConfig,
} from './config';
export {
  parseAuthSessionRuntimeConfigSchema,
  parseDiscordOAuthRuntimeConfigSchema,
  type AuthOwnedDiscordOAuthRuntimeConfig,
  type AuthOwnedSessionRuntimeConfig,
  type AuthRuntimeEnvVariable,
} from '@/modules/auth/config';
export {
  AUTH_NO_STORE_HEADERS,
  authError,
  authJson,
  authServiceUnavailable,
} from './response';
export {
  clearEmbedCookieProbe,
  clearEmbedSessionCookie,
  clearOAuthStateCookie,
  clearSessionCookies,
  embedCookieProbeName,
  EMBED_COOKIE_PROBE_TTL_SECONDS,
  setEmbedCookieProbe,
  setEmbedSessionCookie,
  setOAuthStateCookie,
  setPrimarySessionCookie,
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
  createOAuthState,
  createPkcePair,
  exchangeDiscordCode,
  fetchDiscordAvatar,
  normalizeAuthReturnTo,
  oauthStateCookieName,
  parseDiscordOAuthStartRequest,
  readOAuthCallbackContext,
  type DiscordOAuthStartRequest,
  type OAuthCallbackContext,
  type OAuthState,
} from '@/modules/auth/discord-oauth/server';
