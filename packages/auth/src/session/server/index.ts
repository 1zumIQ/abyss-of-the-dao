import 'server-only';

import { randomBytes } from 'node:crypto';

import {
  discordAvatarHashSchema,
  discordDisplayNameSchema,
  discordSubjectSchema,
  discordUsernameSchema,
} from '@daoyuan/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { parseCookie } from 'cookie';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';

export const AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_SESSION_SCHEMA_VERSION = 2 as const;
export const AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session';
export const LEGACY_AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session:v1';

export const AUTH_SESSION_PRIMARY_ONLY = ['primary'] as const;
export const AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK = ['primary', 'embed'] as const;

const authSessionKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);
const discordSessionClaimsDataSchema = z.object({
  discordUserId: discordSubjectSchema,
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
  sessionKey: authSessionKeySchema,
});
const discordSessionClaimsEnvelopeSchema = createEnvelopeSchema(
  AUTH_SESSION_SCHEMA_VERSION,
  discordSessionClaimsDataSchema,
);
const legacyDiscordSessionClaimsSchema = createUnversionedLegacySchema(z.object({
  version: z.literal(1),
  discordUserId: discordSubjectSchema,
  username: discordUsernameSchema,
  displayName: discordDisplayNameSchema,
  avatarHash: discordAvatarHashSchema,
  sessionKey: authSessionKeySchema,
}));
const persistedDiscordSessionClaimsSchema = z.union([
  discordSessionClaimsEnvelopeSchema,
  legacyDiscordSessionClaimsSchema,
]);
const discordSessionClaimsCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
  dataSchema: discordSessionClaimsDataSchema,
  persistedSchema: persistedDiscordSessionClaimsSchema,
  migrate: (persisted) => ('schemaVersion' in persisted ? persisted.data : {
    discordUserId: persisted.discordUserId,
    username: persisted.username,
    displayName: persisted.displayName,
    avatarHash: persisted.avatarHash,
    sessionKey: persisted.sessionKey,
  }),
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

export async function createDiscordSessionToken(
  identityInput: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<{ token: string; session: DiscordSession }> {
  const identity = z.object({
    id: discordSubjectSchema,
    username: discordUsernameSchema,
    displayName: discordDisplayNameSchema,
    avatarHash: discordAvatarHashSchema,
  }).parse(identityInput);
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + AUTH_SESSION_TTL_SECONDS;
  const sessionKey = randomBytes(18).toString('base64url');
  const claims = discordSessionClaimsCodec.encode({
    discordUserId: identity.id,
    username: identity.username,
    displayName: identity.displayName,
    avatarHash: identity.avatarHash,
    sessionKey,
  });
  const session: DiscordSession = {
    version: AUTH_SESSION_SCHEMA_VERSION,
    ...identity,
    sessionKey,
    issuedAt,
    expiresAt,
  };
  const token = await new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
    .setIssuer(issuerFor(config))
    .setAudience(AUTH_SESSION_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .encrypt(new Uint8Array(config.sessionSecret));
  return { token, session };
}

export async function decryptDiscordSessionToken(
  token: string,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<DiscordSession> {
  const { payload, protectedHeader } = await jwtDecrypt(
    token,
    new Uint8Array(config.sessionSecret),
    {
      issuer: issuerFor(config),
      audience: [AUTH_SESSION_AUDIENCE, LEGACY_AUTH_SESSION_AUDIENCE],
      currentDate: now,
      clockTolerance: 1,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    },
  );
  if (protectedHeader.typ !== 'daoyuan-session+jwe') throw new Error('Invalid session');
  const timing = jwtTimingSchema.parse(payload);
  const claims = discordSessionClaimsCodec.decode(payload).data;
  return {
    version: AUTH_SESSION_SCHEMA_VERSION,
    id: claims.discordUserId,
    username: claims.username,
    displayName: claims.displayName,
    avatarHash: claims.avatarHash,
    sessionKey: claims.sessionKey,
    issuedAt: timing.iat,
    expiresAt: timing.exp,
  };
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const value = parseCookie(header, { decode: (candidate) => candidate })[name];
  return value || null;
}

export async function inspectRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
  sources: readonly AuthSessionSource[] = AUTH_SESSION_PRIMARY_ONLY,
): Promise<RequestSessionInspection> {
  const cookieHeader = request.headers.get('cookie');
  let foundSessionCookie = false;
  for (const source of sources) {
    const cookieName = source === 'primary' ? config.primaryCookieName : config.embedCookieName;
    const token = readCookie(cookieHeader, cookieName);
    if (!token) continue;
    foundSessionCookie = true;
    try {
      const session = await decryptDiscordSessionToken(token, config, now);
      return {
        authenticated: true,
        requestSession: { source, token, session },
      };
    } catch {
      // Each allowed source is independently authenticated; a corrupt primary
      // only permits fallback when the caller explicitly enabled embed sources.
    }
  }
  return {
    authenticated: false,
    reason: foundSessionCookie ? 'session-invalid' : 'cookie-missing',
  };
}

export async function readRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
  sources: readonly AuthSessionSource[] = AUTH_SESSION_PRIMARY_ONLY,
): Promise<RequestSession | null> {
  const inspection = await inspectRequestSession(request, config, now, sources);
  return inspection.authenticated ? inspection.requestSession : null;
}
