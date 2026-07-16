import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import {
  isAuthRequestId,
  isAuthSurface,
  isAuthWindowMode,
  type AuthSurface,
  type AuthWindowMode,
} from '@/modules/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';

export type OAuthState = {
  state: string;
  verifier: string;
  surface: AuthSurface;
  mode: AuthWindowMode;
  returnTo: string;
  requestId?: string;
};

function randomBase64Url(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

export function normalizeAuthReturnTo(value: string | null, authOrigin: string): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  try {
    const url = new URL(value, authOrigin);
    if (url.origin !== authOrigin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBase64Url(48);
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge };
}

export async function createOAuthState(
  input: Omit<OAuthState, 'state' | 'verifier'> & { verifier: string },
  config: DiscordOAuthRuntimeConfig,
  now = new Date(),
): Promise<{ value: OAuthState; token: string }> {
  const state = randomBase64Url(24);
  const issuedAt = Math.floor(now.getTime() / 1000);
  const value: OAuthState = { state, ...input };
  const encryptionKey = new Uint8Array(config.sessionSecret);
  const token = await new EncryptJWT(value)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
    .setIssuer(`daoyuan:${config.environment}`)
    .setAudience('daoyuan-discord-oauth-state:v1')
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 10 * 60)
    .encrypt(encryptionKey);
  return { value, token };
}

export async function decryptOAuthState(
  token: string,
  config: DiscordOAuthRuntimeConfig,
  now = new Date(),
): Promise<OAuthState> {
  const { payload, protectedHeader } = await jwtDecrypt(token, new Uint8Array(config.sessionSecret), {
    issuer: `daoyuan:${config.environment}`,
    audience: 'daoyuan-discord-oauth-state:v1',
    currentDate: now,
    clockTolerance: 1,
  });
  if (protectedHeader.typ !== 'daoyuan-oauth-state+jwe') throw new Error('Invalid OAuth state');
  const state = payload.state;
  const verifier = payload.verifier;
  const surface = payload.surface;
  const mode = payload.mode;
  const returnTo = payload.returnTo;
  const requestId = payload.requestId;
  if (
    typeof state !== 'string'
    || !/^[A-Za-z0-9_-]{32,64}$/u.test(state)
    || typeof verifier !== 'string'
    || !/^[A-Za-z0-9_-]{43,128}$/u.test(verifier)
    || !isAuthSurface(surface)
    || !isAuthWindowMode(mode)
    || typeof returnTo !== 'string'
    || normalizeAuthReturnTo(returnTo, config.authOrigin) !== returnTo
    || (requestId !== undefined && !isAuthRequestId(requestId))
  ) throw new Error('Invalid OAuth state');
  return {
    state,
    verifier,
    surface,
    mode,
    returnTo,
    ...(requestId !== undefined ? { requestId } : {}),
  };
}

export function oauthStateCookieName(config: DiscordOAuthRuntimeConfig, state: string): string {
  if (!/^[A-Za-z0-9_-]{32,64}$/u.test(state)) throw new Error('Invalid OAuth state');
  return `${config.oauthCookiePrefix}${state.slice(0, 16)}`;
}
