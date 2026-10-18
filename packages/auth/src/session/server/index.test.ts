import {
  AUTH_SESSION_AUDIENCE,
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  AUTH_SESSION_SCHEMA_VERSION,
  AUTH_SESSION_TTL_SECONDS,
  LEGACY_AUTH_SESSION_AUDIENCE,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readRequestSession,
} from '@daoyuan/auth/session/server';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { describe, expect, it } from 'vitest';
import { EncryptJWT, jwtDecrypt } from 'jose';

const NOW = new Date('2026-07-13T08:00:00.000Z');

const config: AuthSessionRuntimeConfig = {
  environment: 'development',
  sessionSecret: Buffer.alloc(32, 3),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development-',
  secureCookies: false,
};

const identity = {
  id: '123456789012345678',
  username: 'dao_user',
  displayName: '道友',
  avatarHash: 'a_abcdef123456',
};

const issuedAt = Math.floor(NOW.getTime() / 1000);
const legacyClaims = {
  version: 1,
  discordUserId: identity.id,
  username: identity.username,
  displayName: identity.displayName,
  avatarHash: identity.avatarHash,
  sessionKey: 'legacy_session_key_1234',
};

type SessionTokenOptions = Readonly<{
  alg?: string;
  enc?: string;
  typ?: string;
  issuer?: string;
  audience?: string;
}>;

function encryptSessionClaims(
  claims: Record<string, unknown>,
  options: SessionTokenOptions = {},
): Promise<string> {
  return new EncryptJWT(claims)
    .setProtectedHeader({
      alg: options.alg ?? 'dir',
      enc: options.enc ?? 'A256GCM',
      typ: options.typ ?? 'daoyuan-session+jwe',
    })
    .setIssuer(options.issuer ?? 'daoyuan:development')
    .setAudience(options.audience ?? AUTH_SESSION_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + AUTH_SESSION_TTL_SECONDS)
    .encrypt(config.sessionSecret);
}

describe('shared encrypted Discord session', () => {
  it('round-trips the current envelope and stable audience', async () => {
    const created = await createDiscordSessionToken(identity, config, NOW);
    expect(created.token).not.toContain(identity.id);
    expect(created.session.expiresAt - created.session.issuedAt).toBe(AUTH_SESSION_TTL_SECONDS);
    await expect(decryptDiscordSessionToken(created.token, config, NOW))
      .resolves.toEqual(created.session);

    const { payload } = await jwtDecrypt(created.token, config.sessionSecret, {
      issuer: 'daoyuan:development',
      audience: AUTH_SESSION_AUDIENCE,
      currentDate: NOW,
    });
    expect(payload).toMatchObject({
      schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
      data: { discordUserId: identity.id },
    });
  });

  it('migrates legacy claims but rejects unknown future envelopes', async () => {
    const legacy = await encryptSessionClaims(legacyClaims, {
      audience: LEGACY_AUTH_SESSION_AUDIENCE,
    });
    await expect(decryptDiscordSessionToken(legacy, config, NOW)).resolves.toMatchObject({
      version: AUTH_SESSION_SCHEMA_VERSION,
      id: identity.id,
      sessionKey: 'legacy_session_key_1234',
      issuedAt,
    });

    const future = await encryptSessionClaims({ schemaVersion: 99, data: {}, ...legacyClaims });
    await expect(decryptDiscordSessionToken(future, config, NOW)).rejects.toThrow();
  });

  it('rejects tokens outside the fixed issuer, audience, and JWE algorithms', async () => {
    const invalidTokens = await Promise.all([
      encryptSessionClaims(legacyClaims, { issuer: 'daoyuan:preview' }),
      encryptSessionClaims(legacyClaims, { audience: 'not-a-daoyuan-session' }),
      encryptSessionClaims(legacyClaims, { typ: 'not-a-daoyuan-session+jwe' }),
      encryptSessionClaims(legacyClaims, { alg: 'A256KW' }),
      encryptSessionClaims(legacyClaims, { enc: 'A128CBC-HS256' }),
    ]);

    for (const token of invalidTokens) {
      await expect(decryptDiscordSessionToken(token, config, NOW)).rejects.toThrow();
    }
  });

  it('makes embed fallback an explicit source policy', async () => {
    const embed = await createDiscordSessionToken({
      ...identity,
      id: '987654321098765432',
    }, config, NOW);
    const request = new Request('http://127.0.0.1/workshop', {
      headers: {
        Cookie: `${config.primaryCookieName}=corrupt; ${config.embedCookieName}=${embed.token}`,
      },
    });

    await expect(readRequestSession(request, config, NOW))
      .resolves.toBeNull();
    await expect(readRequestSession(request, config, NOW, AUTH_SESSION_PRIMARY_ONLY))
      .resolves.toBeNull();
    await expect(readRequestSession(
      request,
      config,
      NOW,
      AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
    )).resolves.toMatchObject({ source: 'embed', session: { id: embed.session.id } });
  });

  it('distinguishes a missing session cookie from an invalid session token', async () => {
    const withoutSessionCookie = new Request('http://127.0.0.1/workshop', {
      headers: { Cookie: 'unrelated=value' },
    });
    const withInvalidSession = new Request('http://127.0.0.1/workshop', {
      headers: { Cookie: `${config.primaryCookieName}=corrupt` },
    });

    await expect(inspectRequestSession(withoutSessionCookie, config, NOW)).resolves.toEqual({
      authenticated: false,
      reason: 'cookie-missing',
    });
    await expect(inspectRequestSession(withInvalidSession, config, NOW)).resolves.toEqual({
      authenticated: false,
      reason: 'session-invalid',
    });
  });

  it('reports a successful fallback instead of the invalid primary cookie', async () => {
    const embed = await createDiscordSessionToken({
      ...identity,
      id: '987654321098765432',
    }, config, NOW);
    const request = new Request('http://127.0.0.1/workshop', {
      headers: {
        Cookie: `${config.primaryCookieName}=corrupt; ${config.embedCookieName}=${embed.token}`,
      },
    });

    await expect(inspectRequestSession(
      request,
      config,
      NOW,
      AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
    )).resolves.toMatchObject({
      authenticated: true,
      requestSession: { source: 'embed', session: { id: embed.session.id } },
    });
  });
});
