import 'server-only';

import { randomBytes } from 'node:crypto';

import {
  authIdentitySnapshotSchema,
  authSessionKeySchema,
  authTokenIssuer,
  daoyuanWikiLegalVersionSchema,
  discordSubjectSchema,
  type AuthSessionResponse,
  type AuthSessionUnauthenticatedReason,
  type DiscordIdentity,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { parseCookie } from 'cookie';
import { EncryptJWT, jwtDecrypt } from 'jose';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { declareTokenRejection } from '../../token-rejection';

/** For other tokens encrypted with the session secret, such as the notification ticket. */
export { declareTokenRejection };

export const AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_SESSION_SCHEMA_VERSION = 3 as const;
export const AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session';

export const AUTH_SESSION_PRIMARY_ONLY = ['primary'] as const;
export const AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK = ['primary', 'embed'] as const;

const discordSessionClaimsDataSchema = z.object({
  discordUserId: discordSubjectSchema,
  ...authIdentitySnapshotSchema.shape,
  sessionKey: authSessionKeySchema,
  legalVersion: daoyuanWikiLegalVersionSchema,
});
const discordSessionClaimsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
  dataSchema: discordSessionClaimsDataSchema,
});
/** A sealed session token as the sign-in relays store it. */
export const sessionTokenSchema = z.string().min(1).max(4_096);

const jwtTimingSchema = z.object({
  // Consumers turn this NumericDate into a Date, so it ends with year 9999.
  iat: z.number().int().nonnegative().max(253_402_300_799),
  exp: z.number().int().positive(),
}).refine(({ iat, exp }) => exp > iat, { message: 'Invalid session lifetime' });

function sessionFromClaims(
  { discordUserId, ...claims }: z.output<typeof discordSessionClaimsDataSchema>,
  issuedAt: number,
  expiresAt: number,
) {
  return { version: AUTH_SESSION_SCHEMA_VERSION, id: discordUserId, ...claims, issuedAt, expiresAt };
}

export type DiscordSession = Readonly<ReturnType<typeof sessionFromClaims>>;

export type AuthSessionSource = 'primary' | 'embed';

export type RequestSession = Readonly<{
  session: DiscordSession;
  token: string;
  source: AuthSessionSource;
}>;

export type RequestSessionUnauthenticatedReason = Exclude<AuthSessionUnauthenticatedReason, 'unknown'>;

export type RequestSessionInspection =
  | Readonly<{
    authenticated: true;
    requestSession: RequestSession;
  }>
  | Readonly<{
    authenticated: false;
    reason: RequestSessionUnauthenticatedReason;
  }>;

export function authSessionCookieName(config: AuthSessionRuntimeConfig, source: AuthSessionSource): string {
  return source === 'primary' ? config.primaryCookieName : config.embedCookieName;
}

const sessionToken = Effect.fn('auth.session.create-token')(function* (
  identityInput: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  legalVersionInput: DaoyuanWikiLegalVersion,
  now: Date,
): Effect.fn.Return<{ token: string; session: DiscordSession }, unknown> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + AUTH_SESSION_TTL_SECONDS;
  const sessionKey = randomBytes(18).toString('base64url');
  const claims = discordSessionClaimsCodec.encode({
    ...identityInput,
    discordUserId: identityInput.id,
    sessionKey,
    legalVersion: legalVersionInput,
  });
  const session = sessionFromClaims(claims.data, issuedAt, expiresAt);
  const token = yield* portStep(() => new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
    .setIssuer(authTokenIssuer(config.environment))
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

/**
 * A token that is expired, tampered, malformed or sealed with another secret
 * fails. A key this server cannot import is a defect, never an invalid session.
 */
const sessionFromToken = Effect.fn('auth.session.decrypt-token')(function* (
  token: string,
  config: AuthSessionRuntimeConfig,
  now: Date,
): Effect.fn.Return<DiscordSession, unknown> {
  const { payload, protectedHeader } = yield* portStep(() => jwtDecrypt(
    token,
    new Uint8Array(config.sessionSecret),
    {
      issuer: authTokenIssuer(config.environment),
      audience: AUTH_SESSION_AUDIENCE,
      currentDate: now,
      clockTolerance: 1,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    },
  ), declareTokenRejection);
  if (protectedHeader.typ !== 'daoyuan-session+jwe') return yield* Effect.fail(new Error('Invalid session'));
  return yield* Effect.try({
    try: (): DiscordSession => {
      const timing = jwtTimingSchema.parse(payload);
      const claims = discordSessionClaimsCodec.decode(payload).data;
      return sessionFromClaims(claims, timing.iat, timing.exp);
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

/** The first Cookie of a name, without percent-decoding. An empty value reads as absent. */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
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
  let foundSessionCookie = false;
  for (const source of sources) {
    const token = readCookie(request, authSessionCookieName(config, source));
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

/** The session a browser may see. Only the Wiki proxies avatars, so each application passes its own URL. */
export function toAuthSessionResponse(
  session: DiscordSession,
  avatarUrl: Extract<AuthSessionResponse, { authenticated: true }>['profile']['avatarUrl'],
): AuthSessionResponse {
  return {
    authenticated: true,
    profile: { username: session.username, displayName: session.displayName, avatarUrl },
    sessionKey: session.sessionKey,
    expiresAt: new Date(session.expiresAt * 1_000).toISOString(),
  };
}
