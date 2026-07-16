import 'server-only';

import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';

export type DiscordIdentity = {
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
};

const DISCORD_API_ORIGIN = 'https://discord.com';
const DISCORD_AUTHORIZE_URL = `${DISCORD_API_ORIGIN}/oauth2/authorize`;
const DISCORD_TOKEN_URL = `${DISCORD_API_ORIGIN}/api/oauth2/token`;
const DISCORD_CURRENT_USER_URL = `${DISCORD_API_ORIGIN}/api/users/@me`;

export function createDiscordAuthorizeUrl(
  config: DiscordOAuthRuntimeConfig,
  input: { state: string; challenge: string },
): string {
  const url = new URL(DISCORD_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('scope', 'identify guilds');
  url.searchParams.set('redirect_uri', config.callbackUrl);
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) throw new Error('Discord response failed');
  return response.json();
}

export async function exchangeDiscordCode(
  config: DiscordOAuthRuntimeConfig,
  input: { code: string; verifier: string },
  fetchImpl: typeof fetch = fetch,
): Promise<DiscordIdentity> {
  if (!/^[A-Za-z0-9_-]{1,256}$/u.test(input.code)) throw new Error('Discord response failed');
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: config.callbackUrl,
    code_verifier: input.verifier,
  });
  const tokenResponse = await fetchImpl(DISCORD_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  });
  if (!tokenResponse.ok) throw new Error('Discord response failed');
  const tokenBody = await readJson(tokenResponse);
  if (!plainObject(tokenBody)) throw new Error('Discord response failed');
  const accessToken = tokenBody.access_token;
  const tokenType = tokenBody.token_type;
  const scope = tokenBody.scope;
  if (
    typeof accessToken !== 'string'
    || accessToken.length < 16
    || accessToken.length > 4096
    || typeof tokenType !== 'string'
    || tokenType.toLowerCase() !== 'bearer'
    || typeof scope !== 'string'
    || !scope.split(/\s+/u).includes('identify')
  ) throw new Error('Discord response failed');

  const userResponse = await fetchImpl(DISCORD_CURRENT_USER_URL, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  });
  if (!userResponse.ok) throw new Error('Discord response failed');
  const user = await readJson(userResponse);
  if (!plainObject(user)) throw new Error('Discord response failed');
  const id = user.id;
  const username = user.username;
  const globalName = user.global_name;
  const avatar = user.avatar;
  if (
    typeof id !== 'string'
    || !/^\d{1,32}$/u.test(id)
    || typeof username !== 'string'
    || username.length < 1
    || username.length > 80
    || (globalName !== null && (typeof globalName !== 'string' || globalName.length > 100))
    || (avatar !== null && (typeof avatar !== 'string' || !/^(?:a_)?[a-f0-9]{1,128}$/u.test(avatar)))
  ) throw new Error('Discord response failed');
  const displayName = typeof globalName === 'string' && globalName.length > 0 ? globalName : username;
  return { id, username, displayName, avatarHash: avatar };
}
