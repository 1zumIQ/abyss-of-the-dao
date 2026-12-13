import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  boundDpopAttemptCodec,
  daoyuanWikiLegalVersionSchema,
  externalAuthAttemptIdSchema,
  externalAuthEmbedReturnToSchema,
  normalizeAuthReturnTo,
} from '@daoyuan/auth/contracts';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

export const OAUTH_STATE_SCHEMA_VERSION = 5 as const;
export const OAUTH_STATE_AUDIENCE = 'daoyuan-discord-oauth-state';

const oauthStateIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);
const oauthStateBaseSchema = z.object({
  state: oauthStateIdSchema,
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/u),
  surface: z.enum(['settings', 'prompt', 'embed']),
  returnTo: z.string(),
  legalVersion: daoyuanWikiLegalVersionSchema,
});
const oauthStateValueSchema = z.discriminatedUnion('mode', [
  oauthStateBaseSchema.extend({
    mode: z.literal('popup'),
    requestId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u).optional(),
  }).strict(),
  oauthStateBaseSchema.extend({
    mode: z.literal('redirect'),
    requestId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u).optional(),
  }).strict(),
  oauthStateBaseSchema.extend({
    surface: z.literal('embed'),
    mode: z.literal('external'),
    returnTo: externalAuthEmbedReturnToSchema,
    attemptId: externalAuthAttemptIdSchema,
  }).strict(),
  oauthStateBaseSchema.extend({
    surface: z.literal('embed'),
    mode: z.literal('dpop'),
    returnTo: z.literal('/embed/applause'),
    attempt: boundDpopAttemptCodec.currentSchema,
  }).strict(),
]);
const oauthStateCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: OAUTH_STATE_SCHEMA_VERSION,
  dataSchema: oauthStateValueSchema,
});

export type OAuthState = z.infer<typeof oauthStateValueSchema>;

type OAuthStateInput = OAuthState extends infer State
  ? State extends OAuthState
    ? Omit<State, 'state'>
    : never
  : never;

function randomBase64Url(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

export { normalizeAuthReturnTo } from '@daoyuan/auth/contracts';

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBase64Url(48);
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge };
}

export const createOAuthState = Effect.fn('auth.create-oauth-state')(function* (
  input: OAuthStateInput,
  config: DiscordOAuthRuntimeConfig,
  now: Date = new Date(),
): Effect.fn.Return<{ value: OAuthState; token: string }, unknown> {
  const state = randomBase64Url(24);
  const issuedAt = Math.floor(now.getTime() / 1000);
  const value = oauthStateValueSchema.parse({ state, ...input }) as OAuthState;
  const encryptionKey = new Uint8Array(config.sessionSecret);
  const token = yield* portStep(() => new EncryptJWT(oauthStateCodec.encode(value))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
    .setIssuer(`daoyuan:${config.environment}`)
    .setAudience(OAUTH_STATE_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 10 * 60)
    .encrypt(encryptionKey));
  return { value, token };
});

export const decryptOAuthState = Effect.fn('auth.decrypt-oauth-state')(function* (
  token: string,
  config: DiscordOAuthRuntimeConfig,
  now: Date = new Date(),
): Effect.fn.Return<OAuthState, unknown> {
  const { payload, protectedHeader } = yield* portStep(() => jwtDecrypt(token, new Uint8Array(config.sessionSecret), {
    issuer: `daoyuan:${config.environment}`,
    audience: OAUTH_STATE_AUDIENCE,
    currentDate: now,
    clockTolerance: 1,
  }));
  if (protectedHeader.typ !== 'daoyuan-oauth-state+jwe') return yield* Effect.fail(new Error('Invalid OAuth state'));
  const state = yield* Effect.try({ try: () => oauthStateCodec.decode(payload).data, catch: (cause) => cause });
  if (normalizeAuthReturnTo(state.returnTo, config.authOrigin) !== state.returnTo) {
    return yield* Effect.fail(new Error('Invalid OAuth state'));
  }
  return state;
});

export function oauthStateCookieName(config: DiscordOAuthRuntimeConfig, state: string): string {
  if (!oauthStateIdSchema.safeParse(state).success) throw new Error('Invalid OAuth state');
  return `${config.oauthCookiePrefix}${state.slice(0, 16)}`;
}
