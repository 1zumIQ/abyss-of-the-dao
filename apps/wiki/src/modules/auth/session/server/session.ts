import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { AuthSessionResponse } from '@/modules/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';

export const AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_SESSION_SCHEMA_VERSION = 2 as const;
export const AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session';
export const LEGACY_AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session:v1';

const discordUserIdSchema = z.string().regex(/^\d{1,32}$/u);
const discordUsernameSchema = z.string().min(1).max(80);
const discordDisplayNameSchema = z.string().min(1).max(100);
const discordAvatarHashSchema = z.string().regex(/^(?:a_)?[a-f0-9]{1,128}$/u).nullable();
const authSessionKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

const discordSessionClaimsDataSchema = z.object({
  discordUserId: discordUserIdSchema,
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
  discordUserId: discordUserIdSchema,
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

export type DiscordIdentity = {
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
};

export type DiscordSession = DiscordIdentity & {
  version: typeof AUTH_SESSION_SCHEMA_VERSION;
  sessionKey: string;
  issuedAt: number;
  expiresAt: number;
};

export type RequestSession = {
  session: DiscordSession;
  token: string;
  source: 'primary' | 'embed';
};

type RequestSessionSource = RequestSession['source'];

function issuerFor(config: AuthSessionRuntimeConfig): string {
  return `daoyuan:${config.environment}`;
}

export async function createDiscordSessionToken(
  identity: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<{ token: string; session: DiscordSession }> {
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
  const encryptionKey = new Uint8Array(config.sessionSecret);
  const token = await new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
    .setIssuer(issuerFor(config))
    .setAudience(AUTH_SESSION_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .encrypt(encryptionKey);
  return { token, session };
}

export async function decryptDiscordSessionToken(
  token: string,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<DiscordSession> {
  const { payload, protectedHeader } = await jwtDecrypt(token, new Uint8Array(config.sessionSecret), {
    issuer: issuerFor(config),
    audience: [AUTH_SESSION_AUDIENCE, LEGACY_AUTH_SESSION_AUDIENCE],
    currentDate: now,
    clockTolerance: 1,
  });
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
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return value || null;
  }
  return null;
}

async function readRequestSessionFromSources(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now: Date,
  sources: readonly RequestSessionSource[],
): Promise<RequestSession | null> {
  const cookieHeader = request.headers.get('cookie');
  for (const source of sources) {
    const cookieName = source === 'primary' ? config.primaryCookieName : config.embedCookieName;
    const token = readCookie(cookieHeader, cookieName);
    if (!token) continue;
    try {
      const session = await decryptDiscordSessionToken(token, config, now);
      return { source, token, session };
    } catch {
      // Each allowed source is authenticated independently; callers decide
      // whether a partitioned fallback is eligible for this operation.
    }
  }
  return null;
}

export function readRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSession | null> {
  return readRequestSessionFromSources(request, config, now, ['primary', 'embed']);
}

export function readPrimaryRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSession | null> {
  return readRequestSessionFromSources(request, config, now, ['primary']);
}

export function toAuthSessionResponse(session: DiscordSession): AuthSessionResponse {
  return {
    authenticated: true,
    profile: {
      username: session.username,
      displayName: session.displayName,
      avatarUrl: session.avatarHash ? '/api/auth/discord/avatar' : null,
    },
    sessionKey: session.sessionKey,
    expiresAt: new Date(session.expiresAt * 1000).toISOString(),
  };
}
