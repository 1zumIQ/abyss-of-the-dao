import 'server-only';

import { AUTH_NO_STORE_HEADERS } from './response';
import {
  createDiscordAvatarProxy,
  createOAuthCallbackPages,
} from '@daoyuan/auth/wiki/discord-oauth';

export {
  AuthConfigError,
  readDpopConsumerRuntimeConfig,
  readAuthSessionRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
} from './config';
export {
  authError,
  authJson,
  authServiceUnavailable,
} from './response';
export { defineAuthRoute } from './route';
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
} from '@daoyuan/auth/wiki/session';
export {
  createDiscordAuthorizeUrl,
  createOAuthState,
  createPkcePair,
  DiscordProviderError,
  exchangeDiscordCode,
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  isDiscordOAuthStartFormRequest,
  parseDiscordOAuthStartRequest,
  readOAuthCallbackContext,
} from '@daoyuan/auth/wiki/discord-oauth';

export const {
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createOAuthStartErrorResponse,
} = createOAuthCallbackPages(AUTH_NO_STORE_HEADERS);
export const fetchDiscordAvatar = createDiscordAvatarProxy(AUTH_NO_STORE_HEADERS);
