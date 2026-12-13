import 'server-only';

import { parseOAuthCallbackQuery, type OAuthCallbackQuery } from './callback-query';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import * as Effect from 'effect/Effect';
import { decryptOAuthState, oauthStateCookieName, type OAuthState } from './oauth-state';

export type OAuthCallbackContext = {
  cookieName: string;
  query: OAuthCallbackQuery & { state: string };
  state: OAuthState;
};

export const readOAuthCallbackContext = Effect.fn('auth.read-oauth-callback-context')(function* (
  request: Request,
  config: DiscordOAuthRuntimeConfig,
): Effect.fn.Return<OAuthCallbackContext | null> {
  const query = parseOAuthCallbackQuery(new URL(request.url).searchParams);
  const stateValue = query.state;
  if (!stateValue) return null;

  const cookieName = oauthStateCookieName(config, stateValue);
  const token = readCookie(request.headers.get('cookie'), cookieName);
  if (!token) return null;

  const state = yield* decryptOAuthState(token, config).pipe(
    // A state Cookie that is expired, tampered or sealed with another secret starts recovery.
    Effect.orElseSucceed(() => null),
  );
  if (state === null || state.state !== stateValue) return null;
  return { cookieName, query: { ...query, state: stateValue }, state };
});

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1 || part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return value || null;
  }
  return null;
}
