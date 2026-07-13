import 'server-only';

import { createHmac, randomBytes } from 'node:crypto';
import { EncryptJWT, jwtDecrypt, type JWTPayload } from 'jose';
import { isAuthSessionKey, type AuthSessionResponse } from '../../auth/contracts';
import type { AuthSessionRuntimeConfig } from './config';

export const AUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export type DiscordIdentity = {
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
};

export type DiscordSession = DiscordIdentity & {
  version: 1;
  sessionKey: string;
  issuedAt: number;
  expiresAt: number;
};

export type RequestSession = {
  session: DiscordSession;
  token: string;
  source: 'primary' | 'embed';
};

function issuerFor(config: AuthSessionRuntimeConfig): string {
  return `daoyuan:${config.environment}`;
}

function validIdentity(value: DiscordIdentity): boolean {
  return /^\d{1,32}$/u.test(value.id)
    && value.username.length >= 1
    && value.username.length <= 80
    && value.displayName.length >= 1
    && value.displayName.length <= 100
    && (value.avatarHash === null || /^(?:a_)?[a-f0-9]{1,128}$/u.test(value.avatarHash));
}

function stringClaim(payload: JWTPayload, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' ? value : null;
}

export async function createDiscordSessionToken(
  identity: DiscordIdentity,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<{ token: string; session: DiscordSession }> {
  if (!validIdentity(identity)) throw new Error('Invalid Discord identity');
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + AUTH_SESSION_TTL_SECONDS;
  const sessionKey = randomBytes(18).toString('base64url');
  const session: DiscordSession = {
    version: 1,
    ...identity,
    sessionKey,
    issuedAt,
    expiresAt,
  };
  const encryptionKey = new Uint8Array(config.sessionSecret);
  const token = await new EncryptJWT({
    version: 1,
    discordUserId: identity.id,
    username: identity.username,
    displayName: identity.displayName,
    avatarHash: identity.avatarHash,
    sessionKey,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
    .setIssuer(issuerFor(config))
    .setAudience('daoyuan-browser-session:v1')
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
    audience: 'daoyuan-browser-session:v1',
    currentDate: now,
    clockTolerance: 1,
  });
  if (
    protectedHeader.typ !== 'daoyuan-session+jwe'
    || payload.version !== 1
    || !Number.isSafeInteger(payload.iat)
    || !Number.isSafeInteger(payload.exp)
  ) throw new Error('Invalid session');
  const identity: DiscordIdentity = {
    id: stringClaim(payload, 'discordUserId') ?? '',
    username: stringClaim(payload, 'username') ?? '',
    displayName: stringClaim(payload, 'displayName') ?? '',
    avatarHash: payload.avatarHash === null ? null : stringClaim(payload, 'avatarHash'),
  };
  const sessionKey = stringClaim(payload, 'sessionKey') ?? '';
  if (!validIdentity(identity) || !isAuthSessionKey(sessionKey)) {
    throw new Error('Invalid session');
  }
  return {
    version: 1,
    ...identity,
    sessionKey,
    issuedAt: payload.iat as number,
    expiresAt: payload.exp as number,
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

export async function readRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSession | null> {
  const cookieHeader = request.headers.get('cookie');
  const candidates = [
    { source: 'primary' as const, token: readCookie(cookieHeader, config.primaryCookieName) },
    { source: 'embed' as const, token: readCookie(cookieHeader, config.embedCookieName) },
  ];
  for (const candidate of candidates) {
    if (!candidate.token) continue;
    try {
      const session = await decryptDiscordSessionToken(candidate.token, config, now);
      return { source: candidate.source, token: candidate.token, session };
    } catch {
      // A malformed primary cookie must not prevent a valid partitioned fallback.
    }
  }
  return null;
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

export function getApplauseAccountIdentifier(
  discordUserId: string,
  config: AuthSessionRuntimeConfig,
): string {
  if (!/^\d{1,32}$/u.test(discordUserId)) throw new Error('Invalid Discord account');
  const message = `applause-discord-account:v1\0${config.environment}\0${discordUserId}`;
  return createHmac('sha256', config.accountHmacSecret).update(message, 'ascii').digest('hex');
}
