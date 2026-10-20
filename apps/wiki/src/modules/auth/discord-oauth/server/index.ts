import 'server-only';

export {
  fetchDiscordAvatar,
  type DiscordAvatarIdentity,
} from './avatar';
export {
  parseOAuthCallbackQuery,
  type OAuthCallbackQuery,
} from './callback-query';
export {
  readOAuthCallbackContext,
  type OAuthCallbackContext,
} from './callback-request';
export {
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createOAuthStartErrorResponse,
} from './callback-response';
export {
  parseDiscordOAuthProviderConfigSchema,
  type DiscordOAuthProviderConfig,
  type DiscordOAuthRuntimeConfig,
  type DiscordOAuthRuntimeEnvVariable,
} from '@/modules/auth/config';
export {
  createDiscordAuthorizeUrl,
  DiscordProviderError,
  exchangeDiscordCode,
  type DiscordIdentity,
} from './discord';
export {
  createOAuthState,
  createPkcePair,
  decryptOAuthState,
  normalizeAuthReturnTo,
  oauthStateCookieName,
  type OAuthState,
} from './oauth-state';
export {
  parseDiscordOAuthAttemptStartRequest,
  isDiscordOAuthStartFormRequest,
  parseDiscordOAuthStartRequest,
  type DiscordOAuthAttemptStartRequest,
} from './start-request';
