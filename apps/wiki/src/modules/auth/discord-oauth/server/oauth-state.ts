import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { AuthSurface, AuthWindowMode } from '@/modules/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';

export const OAUTH_STATE_SCHEMA_VERSION = 2 as const;
export const OAUTH_STATE_AUDIENCE = 'daoyuan-discord-oauth-state';
export const LEGACY_OAUTH_STATE_AUDIENCE = 'daoyuan-discord-oauth-state:v1';

const oauthStateValueSchema = z.object({
  state: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/u),
  surface: z.enum(['settings', 'prompt', 'embed']),
  mode: z.enum(['popup', 'redirect']),
  returnTo: z.string(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u).optional(),
});
const oauthStateEnvelopeSchema = createEnvelopeSchema(
  OAUTH_STATE_SCHEMA_VERSION,
  oauthStateValueSchema,
);
const persistedOAuthStateSchema = z.union([
  oauthStateEnvelopeSchema,
  createUnversionedLegacySchema(oauthStateValueSchema),
]);
const oauthStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: OAUTH_STATE_SCHEMA_VERSION,
  dataSchema: oauthStateValueSchema,
  persistedSchema: persistedOAuthStateSchema,
  migrate: (persisted) => ('schemaVersion' in persisted ? persisted.data : persisted),
});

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
  const token = await new EncryptJWT(oauthStateCodec.encode(value))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
    .setIssuer(`daoyuan:${config.environment}`)
    .setAudience(OAUTH_STATE_AUDIENCE)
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
    audience: [OAUTH_STATE_AUDIENCE, LEGACY_OAUTH_STATE_AUDIENCE],
    currentDate: now,
    clockTolerance: 1,
  });
  if (protectedHeader.typ !== 'daoyuan-oauth-state+jwe') throw new Error('Invalid OAuth state');
  const state = oauthStateCodec.decode(payload).data;
  if (normalizeAuthReturnTo(state.returnTo, config.authOrigin) !== state.returnTo) {
    throw new Error('Invalid OAuth state');
  }
  return state;
}

export function oauthStateCookieName(config: DiscordOAuthRuntimeConfig, state: string): string {
  if (!oauthStateValueSchema.shape.state.safeParse(state).success) throw new Error('Invalid OAuth state');
  return `${config.oauthCookiePrefix}${state.slice(0, 16)}`;
}
