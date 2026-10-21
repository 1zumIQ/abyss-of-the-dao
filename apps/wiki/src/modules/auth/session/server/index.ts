import 'server-only';

export {
  authCookieName,
  clearAuthCookies,
  clearOAuthStateCookie,
  setAuthCookie,
  setOAuthStateCookie,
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
