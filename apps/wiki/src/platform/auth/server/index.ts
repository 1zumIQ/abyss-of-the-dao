import 'server-only';

import { AUTH_NO_STORE_HEADERS } from './response';
import {
  createDiscordAvatarProxy,
  createOAuthCallbackPages,
} from '@daoyuan/auth/wiki/discord-oauth';

export {
  AuthConfigError,
  readConsumerSubjectRuntimeConfig,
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
  clearAuthCookies,
  clearEmbedProbeCookie,
  clearOAuthStateCookie,
  embedProbeCookieName,
  setAuthCookie,
  setEmbedProbeCookie,
  setOAuthStateCookie,
  inspectRequestSession,
  readRequestSession,
  toAuthSessionResponse,
} from '@daoyuan/auth/wiki/session';
export { decryptDiscordSessionToken } from '@daoyuan/auth/session/server';
export {
  isDiscordOAuthStartFormRequest,
} from '@daoyuan/auth/wiki/discord-oauth';

export const {
  createOAuthStartErrorResponse,
} = createOAuthCallbackPages(AUTH_NO_STORE_HEADERS);
export const fetchDiscordAvatar = createDiscordAvatarProxy(AUTH_NO_STORE_HEADERS);
