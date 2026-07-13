import 'server-only';

import type { NextRequest } from 'next/server';
import { parseOAuthCallbackQuery, type OAuthCallbackQuery } from './callback-query';
import type { DiscordOAuthRuntimeConfig } from './config';
import { decryptOAuthState, oauthStateCookieName, type OAuthState } from './oauth-state';

export type OAuthCallbackContext = {
  cookieName: string;
  query: OAuthCallbackQuery & { state: string };
  state: OAuthState;
};

export async function readOAuthCallbackContext(
  request: Pick<NextRequest, 'cookies' | 'nextUrl'>,
  config: DiscordOAuthRuntimeConfig,
): Promise<OAuthCallbackContext | null> {
  const query = parseOAuthCallbackQuery(request.nextUrl.searchParams);
  const stateValue = query.state;
  if (!stateValue) return null;

  const cookieName = oauthStateCookieName(config, stateValue);
  const token = request.cookies.get(cookieName)?.value;
  if (!token) return null;

  try {
    const state = await decryptOAuthState(token, config);
    if (state.state !== stateValue) return null;
    return { cookieName, query: { ...query, state: stateValue }, state };
  } catch {
    return null;
  }
}
