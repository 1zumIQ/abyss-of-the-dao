import {
  AUTH_SESSION_AUDIENCE,
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  AUTH_SESSION_SCHEMA_VERSION,
  AUTH_SESSION_TTL_SECONDS,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readRequestSession,
} from '@daoyuan/auth/session/server';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { describe, expect, it, vi } from 'vitest';
import { EncryptJWT, jwtDecrypt } from 'jose';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';

const LEGACY_AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session:v1';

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
const currentClaims = {
  schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
  data: {
    discordUserId: identity.id,
    username: identity.username,
    displayName: identity.displayName,
    avatarHash: identity.avatarHash,
    sessionKey: 'current_session_key_1234',
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
  },
};

type SessionTokenOptions = Readonly<{
  alg?: string;
  enc?: string;
  typ?: string;
  issuer?: string;
  audience?: string;
  issuedAt?: number;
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
    .setIssuedAt(options.issuedAt ?? issuedAt)
    .setExpirationTime(Math.max(options.issuedAt ?? issuedAt, issuedAt) + AUTH_SESSION_TTL_SECONDS)
    .encrypt(config.sessionSecret);
}

describe('shared encrypted Discord session', () => {
  it('round-trips the current envelope and stable audience', async () => {
    const created = await createDiscordSessionToken(
      identity,
      config,
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );
    expect(created.token).not.toContain(identity.id);
    expect(created.session.expiresAt - created.session.issuedAt).toBe(AUTH_SESSION_TTL_SECONDS);
    await expect(decryptDiscordSessionToken(created.token, config, NOW))
      .resolves.toEqual(created.session);
    await expect(decryptDiscordSessionToken(
      created.token, config, new Date(NOW.getTime() + 29 * 24 * 60 * 60 * 1_000),
    )).resolves.toEqual(created.session);
    await expect(decryptDiscordSessionToken(
      created.token, config, new Date(NOW.getTime() + 31 * 24 * 60 * 60 * 1_000),
    )).rejects.toThrow();

    const { payload } = await jwtDecrypt(created.token, config.sessionSecret, {
      issuer: 'daoyuan:development',
      audience: AUTH_SESSION_AUDIENCE,
      currentDate: NOW,
    });
    expect(payload).toMatchObject({
      schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
      data: {
        discordUserId: identity.id,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      },
    });
    expect(payload).not.toHaveProperty('version');
    expect(payload).not.toHaveProperty('discordUserId');
  });

  it('fails on a key this server cannot import instead of calling the session invalid', async () => {
    const { token } = await createDiscordSessionToken(identity, config, DAOYUAN_WIKI_LEGAL_VERSION, NOW);
    const fault = new DOMException('The operation failed', 'OperationError');
    using _importKey = vi.spyOn(nativeSubtleForTest(), 'importKey').mockRejectedValue(fault);

    await expect(inspectRequestSession(new Request('https://wiki.example/', {
      headers: { Cookie: `${config.primaryCookieName}=${token}` },
    }), config, NOW)).rejects.toBe(fault);
  });

  it('rejects the pre-consent session lineages', async () => {
    const legacy = await encryptSessionClaims(legacyClaims, {
      audience: LEGACY_AUTH_SESSION_AUDIENCE,
    });
    await expect(decryptDiscordSessionToken(legacy, config, NOW)).rejects.toThrow();

    const priorEnvelope = await encryptSessionClaims({
      schemaVersion: 2,
      data: {
        discordUserId: identity.id,
        username: identity.username,
        displayName: identity.displayName,
        avatarHash: identity.avatarHash,
        sessionKey: 'prior_session_key_12345',
      },
    });
    await expect(decryptDiscordSessionToken(priorEnvelope, config, NOW)).rejects.toThrow();
  });

  it('requires current consent and rejects future versions of otherwise valid claims', async () => {
    await expect(decryptDiscordSessionToken(
      await encryptSessionClaims(currentClaims), config, NOW,
    )).resolves.toMatchObject(identity);
    for (const claims of [
      { ...currentClaims, schemaVersion: AUTH_SESSION_SCHEMA_VERSION + 1 },
      { ...currentClaims, data: { ...currentClaims.data, legalVersion: undefined } },
    ]) {
      await expect(decryptDiscordSessionToken(
        await encryptSessionClaims(claims), config, NOW,
      )).rejects.toThrow();
    }
  });

  it('rejects tokens outside the fixed issuer, audience, and JWE algorithms', async () => {
    await expect(decryptDiscordSessionToken(
      await encryptSessionClaims(currentClaims), config, NOW,
    )).resolves.toMatchObject(identity);

    const invalidTokens = await Promise.all([
      encryptSessionClaims(currentClaims, { issuer: 'daoyuan:preview' }),
      encryptSessionClaims(currentClaims, { audience: 'not-a-daoyuan-session' }),
      encryptSessionClaims(currentClaims, { typ: 'not-a-daoyuan-session+jwe' }),
      encryptSessionClaims(currentClaims, { alg: 'A256KW' }),
      encryptSessionClaims(currentClaims, { enc: 'A128CBC-HS256' }),
    ]);

    for (const token of invalidTokens) {
      await expect(decryptDiscordSessionToken(token, config, NOW)).rejects.toThrow();
    }
  });

  it('accepts only a Discord subject and an issue time within the representable dates', async () => {
    const lastSecond = 253_402_300_799;
    await expect(decryptDiscordSessionToken(
      await encryptSessionClaims(currentClaims, { issuedAt: lastSecond }), config, NOW,
    )).resolves.toMatchObject({ issuedAt: lastSecond });
    for (const token of [
      await encryptSessionClaims(currentClaims, { issuedAt: lastSecond + 1 }),
      await encryptSessionClaims(currentClaims, { issuedAt: -1 }),
      await encryptSessionClaims({ ...currentClaims, data: { ...currentClaims.data, discordUserId: 'not-a-discord-id' } }),
    ]) {
      await expect(inspectRequestSession(new Request('https://wiki.example/', {
        headers: { Cookie: `${config.primaryCookieName}=${token}` },
      }), config, NOW)).resolves.toEqual({ authenticated: false, reason: 'session-invalid' });
    }
  });

  it('makes embed fallback an explicit source policy', async () => {
    const embed = await createDiscordSessionToken({
      ...identity,
      id: '987654321098765432',
    }, config, DAOYUAN_WIKI_LEGAL_VERSION, NOW);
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
    }, config, DAOYUAN_WIKI_LEGAL_VERSION, NOW);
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
