import 'server-only';

import { randomBytes } from 'node:crypto';

import {
  daoyuanWikiLegalVersionSchema,
  discordAvatarHashSchema,
  discordDisplayNameSchema,
  discordSubjectSchema,
  discordUsernameSchema,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { parseCookie } from 'cookie';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_SESSION_SCHEMA_VERSION = 3 as const;
export const AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session';

export const AUTH_SESSION_PRIMARY_ONLY = ['primary'] as const;
export const AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK = ['primary', 'embed'] as const;

const authSessionKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);
const discordSessionClaimsDataSchema = z.object({
  discordUserId: discordSubjectSchema,
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
  sessionKey: authSessionKeySchema,
  legalVersion: daoyuanWikiLegalVersionSchema,
});
const discordSessionClaimsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
  dataSchema: discordSessionClaimsDataSchema,
});
const jwtTimingSchema = z.object({
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
}).refine(({ iat, exp }) => exp > iat, { message: 'Invalid session lifetime' });

export type DiscordIdentity = Readonly<{
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
}>;

export type DiscordSession = DiscordIdentity & Readonly<{
  version: typeof AUTH_SESSION_SCHEMA_VERSION;
  legalVersion: DaoyuanWikiLegalVersion;
  sessionKey: string;
  issuedAt: number;
  expiresAt: number;
}>;

export type AuthSessionSource = 'primary' | 'embed';

export type RequestSession = Readonly<{
  session: DiscordSession;
  token: string;
  source: AuthSessionSource;
}>;

export type RequestSessionUnauthenticatedReason = 'cookie-missing' | 'session-invalid';

export type RequestSessionInspection =
  | Readonly<{
    authenticated: true;
    requestSession: RequestSession;
  }>
  | Readonly<{
    authenticated: false;
    reason: RequestSessionUnauthenticatedReason;
  }>;

function issuerFor(config: AuthSessionRuntimeConfig): string {
  return `daoyuan:${config.environment}`;
}

const sessionToken = Effect.fn('auth.session.create-token')(function* (
  identityInput: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  legalVersionInput: DaoyuanWikiLegalVersion,
  now: Date,
): Effect.fn.Return<{ token: string; session: DiscordSession }, unknown> {
  const identity = z.object({
    id: discordSubjectSchema,
    username: discordUsernameSchema,
    displayName: discordDisplayNameSchema,
    avatarHash: discordAvatarHashSchema,
  }).parse(identityInput);
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + AUTH_SESSION_TTL_SECONDS;
  const sessionKey = randomBytes(18).toString('base64url');
  const legalVersion = daoyuanWikiLegalVersionSchema.parse(legalVersionInput);
  const claims = discordSessionClaimsCodec.encode({
    discordUserId: identity.id,
    username: identity.username,
    displayName: identity.displayName,
    avatarHash: identity.avatarHash,
    sessionKey,
    legalVersion,
  });
  const session: DiscordSession = {
    version: AUTH_SESSION_SCHEMA_VERSION,
    ...identity,
    legalVersion,
    sessionKey,
    issuedAt,
    expiresAt,
  };
  const token = yield* portStep(() => new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
    .setIssuer(issuerFor(config))
    .setAudience(AUTH_SESSION_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .encrypt(new Uint8Array(config.sessionSecret)));
  return { token, session };
});

export function createDiscordSessionToken(
  identityInput: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  legalVersionInput: DaoyuanWikiLegalVersion,
  now: Date = new Date(),
): Promise<{ token: string; session: DiscordSession }> {
  return runPromise(sessionToken(identityInput, config, legalVersionInput, now));
}

/** A token that is expired, tampered, malformed or sealed with another secret fails, never dies. */
const sessionFromToken = Effect.fn('auth.session.decrypt-token')(function* (
  token: string,
  config: AuthSessionRuntimeConfig,
  now: Date,
): Effect.fn.Return<DiscordSession, unknown> {
  const { payload, protectedHeader } = yield* portStep(() => jwtDecrypt(
    token,
    new Uint8Array(config.sessionSecret),
    {
      issuer: issuerFor(config),
      audience: AUTH_SESSION_AUDIENCE,
      currentDate: now,
      clockTolerance: 1,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    },
  ));
  if (protectedHeader.typ !== 'daoyuan-session+jwe') return yield* Effect.fail(new Error('Invalid session'));
  return yield* Effect.try({
    try: (): DiscordSession => {
      const timing = jwtTimingSchema.parse(payload);
      const claims = discordSessionClaimsCodec.decode(payload).data;
      return {
        version: AUTH_SESSION_SCHEMA_VERSION,
        id: claims.discordUserId,
        username: claims.username,
        displayName: claims.displayName,
        avatarHash: claims.avatarHash,
        legalVersion: claims.legalVersion,
        sessionKey: claims.sessionKey,
        issuedAt: timing.iat,
        expiresAt: timing.exp,
      };
    },
    catch: (cause) => cause,
  });
});

export function decryptDiscordSessionToken(
  token: string,
  config: AuthSessionRuntimeConfig,
  now: Date = new Date(),
): Promise<DiscordSession> {
  return runPromise(sessionFromToken(token, config, now));
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const value = parseCookie(header, { decode: (candidate) => candidate })[name];
  return value || null;
}

const requestSessionInspection = Effect.fn('auth.session.inspect-request')(function* (
  request: Request,
  config: AuthSessionRuntimeConfig,
  now: Date,
  sources: readonly AuthSessionSource[],
): Effect.fn.Return<RequestSessionInspection> {
  const cookieHeader = request.headers.get('cookie');
  let foundSessionCookie = false;
  for (const source of sources) {
    const cookieName = source === 'primary' ? config.primaryCookieName : config.embedCookieName;
    const token = readCookie(cookieHeader, cookieName);
    if (!token) continue;
    foundSessionCookie = true;
    const session = yield* sessionFromToken(token, config, now).pipe(
      // An expired, tampered or rotated-secret cookie is an expected per-request outcome that the
      // result reports as session-invalid; the error would carry nothing but token detail. Each
      // allowed source is authenticated on its own, so a corrupt primary only permits fallback
      // when the caller explicitly enabled embed sources.
      Effect.orElseSucceed(() => null),
    );
    if (session !== null) {
      return {
        authenticated: true,
        requestSession: { source, token, session },
      };
    }
  }
  return {
    authenticated: false,
    reason: foundSessionCookie ? 'session-invalid' : 'cookie-missing',
  };
});

export function inspectRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now: Date = new Date(),
  sources: readonly AuthSessionSource[] = AUTH_SESSION_PRIMARY_ONLY,
): Promise<RequestSessionInspection> {
  return runPromise(requestSessionInspection(request, config, now, sources));
}

export function readRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now: Date = new Date(),
  sources: readonly AuthSessionSource[] = AUTH_SESSION_PRIMARY_ONLY,
): Promise<RequestSession | null> {
  return runPromise(requestSessionInspection(request, config, now, sources).pipe(
    Effect.map((inspection) => (inspection.authenticated ? inspection.requestSession : null)),
  ));
}
