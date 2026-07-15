import 'server-only';

import { getRequestUrl } from '@/platform/http/server';
import { parseOAuthCallbackQuery, type OAuthCallbackQuery } from './callback-query';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';
import { decryptOAuthState, oauthStateCookieName, type OAuthState } from './oauth-state';

export type OAuthCallbackContext = {
  cookieName: string;
  query: OAuthCallbackQuery & { state: string };
  state: OAuthState;
};

export async function readOAuthCallbackContext(
  request: Request,
  config: DiscordOAuthRuntimeConfig,
): Promise<OAuthCallbackContext | null> {
  const query = parseOAuthCallbackQuery(getRequestUrl(request).searchParams);
  const stateValue = query.state;
  if (!stateValue) return null;

  const cookieName = oauthStateCookieName(config, stateValue);
  const token = readCookie(request.headers.get('cookie'), cookieName);
  if (!token) return null;

  try {
    const state = await decryptOAuthState(token, config);
    if (state.state !== stateValue) return null;
    return { cookieName, query: { ...query, state: stateValue }, state };
  } catch {
    return null;
  }
}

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
