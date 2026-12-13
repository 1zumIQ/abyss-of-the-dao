import 'server-only';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import { completeDiscordOAuthCallback as completeCallback } from './callback';
import { startDiscordOAuth as start, startDiscordOAuthAttempt as startAttempt } from './start';

export {
  createDiscordAvatarProxy,
} from './avatar';
export {
  readOAuthCallbackContext,
} from './callback-request';
export {
  createOAuthCallbackPages,
} from './callback-response';
export {
  createDiscordAuthorizeUrl,
  DiscordProviderError,
  exchangeDiscordCode,
} from './discord';
export {
  createOAuthState,
  createPkcePair,
  decryptOAuthState,
  oauthStateCookieName,
} from './oauth-state';
export {
  parseDiscordOAuthAttemptStartRequest,
  isDiscordOAuthStartFormRequest,
  parseDiscordOAuthStartRequest,
} from './start-request';

// The Wiki App awaits these entries, so they stay Promise functions built from
// the Effect operations until its routes move to Effect.
export const startDiscordOAuth = promiseFunction(start);
export const startDiscordOAuthAttempt = promiseFunction(startAttempt);
export const completeDiscordOAuthCallback = promiseFunction(completeCallback);
