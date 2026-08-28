import 'server-only';

export {
  clearEmbedCookieProbe,
  clearEmbedSessionCookie,
  clearOAuthStateCookie,
  clearPrimarySessionCookie,
  clearSessionCookies,
  embedCookieProbeName,
  EMBED_COOKIE_PROBE_TTL_SECONDS,
  setEmbedCookieProbe,
  setEmbedSessionCookie,
  setOAuthStateCookie,
  setPrimarySessionCookie,
} from './cookies';
export {
  parseAuthSessionRuntimeConfigSchema,
  type AuthEnvironment,
  type AuthSessionRuntimeConfig,
  type AuthSessionRuntimeEnvVariable,
} from '@/modules/auth/config';
export {
  AUTH_SESSION_TTL_SECONDS,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readPrimaryRequestSession,
  readRequestSession,
  toAuthSessionResponse,
  type DiscordIdentity,
  type DiscordSession,
  type RequestSession,
  type RequestSessionInspection,
  type RequestSessionUnauthenticatedReason,
} from './session';
