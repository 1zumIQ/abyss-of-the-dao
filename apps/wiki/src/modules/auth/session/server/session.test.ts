import { describe, expect, it } from 'vitest';
import { EncryptJWT, jwtDecrypt } from 'jose';
import {
  AUTH_SESSION_AUDIENCE,
  AUTH_SESSION_SCHEMA_VERSION,
  AUTH_SESSION_TTL_SECONDS,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  inspectRequestSession,
  readPrimaryRequestSession,
  readRequestSession,
  toAuthSessionResponse,
} from './session';
import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';

const LEGACY_AUTH_SESSION_AUDIENCE = 'daoyuan-browser-session:v1';

const NOW = new Date('2026-07-13T08:00:00.000Z');

function config(environment: AuthSessionRuntimeConfig['environment'] = 'development'): AuthSessionRuntimeConfig {
  const secureCookies = environment !== 'development';
  return {
    environment,
    sessionSecret: Buffer.alloc(32, 3),
    primaryCookieName: secureCookies ? '__Host-daoyuan-session' : 'daoyuan-session-development',
    embedCookieName: secureCookies ? '__Host-daoyuan-embed-session' : 'daoyuan-embed-session-development',
    oauthCookiePrefix: secureCookies ? '__Host-daoyuan-oauth-' : 'daoyuan-oauth-development-',
    secureCookies,
  };
}

const identity = {
  id: '123456789012345678',
  username: 'dao_user',
  displayName: '道友',
  avatarHash: 'a_abcdef123456',
};

describe('encrypted Discord session', () => {
  it('round-trips a fixed 30-day session without exposing the Discord id', async () => {
    const created = await createDiscordSessionToken(
      identity,
      config(),
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );
    expect(created.token).not.toContain(identity.id);
    expect(created.session.expiresAt - created.session.issuedAt).toBe(AUTH_SESSION_TTL_SECONDS);
    await expect(decryptDiscordSessionToken(
      created.token,
      config(),
      new Date(NOW.getTime() + 29 * 24 * 60 * 60 * 1000),
    )).resolves.toEqual(created.session);
    await expect(decryptDiscordSessionToken(
      created.token,
      config(),
      new Date(NOW.getTime() + 31 * 24 * 60 * 60 * 1000),
    )).rejects.toThrow();

    const dto = toAuthSessionResponse(created.session);
    expect(dto).toMatchObject({
      authenticated: true,
      profile: { username: 'dao_user', displayName: '道友', avatarUrl: '/api/auth/discord/avatar' },
    });
    expect(JSON.stringify(dto)).not.toContain(identity.id);
  });

  it('writes current claims as an envelope under the stable audience', async () => {
    const created = await createDiscordSessionToken(
      identity,
      config(),
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );
    const { payload } = await jwtDecrypt(created.token, new Uint8Array(config().sessionSecret), {
      issuer: 'daoyuan:development',
      audience: AUTH_SESSION_AUDIENCE,
      currentDate: NOW,
    });

    expect(payload).toMatchObject({
      aud: AUTH_SESSION_AUDIENCE,
      schemaVersion: AUTH_SESSION_SCHEMA_VERSION,
      data: {
        discordUserId: identity.id,
        username: identity.username,
        displayName: identity.displayName,
        avatarHash: identity.avatarHash,
        sessionKey: created.session.sessionKey,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      },
    });
    expect(payload).not.toHaveProperty('version');
    expect(payload).not.toHaveProperty('discordUserId');
  });

  it('rejects legacy claims without current legal consent', async () => {
    const issuedAt = Math.floor(NOW.getTime() / 1000);
    const token = await new EncryptJWT({
      version: 1,
      discordUserId: identity.id,
      username: identity.username,
      displayName: identity.displayName,
      avatarHash: identity.avatarHash,
      sessionKey: 'legacy_session_key_1234',
    })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
      .setIssuer('daoyuan:development')
      .setAudience(LEGACY_AUTH_SESSION_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + AUTH_SESSION_TTL_SECONDS)
      .encrypt(new Uint8Array(config().sessionSecret));

    await expect(decryptDiscordSessionToken(token, config(), NOW)).rejects.toThrow();
  });

  it('rejects unknown future claims instead of downgrading their legacy-looking fields', async () => {
    const issuedAt = Math.floor(NOW.getTime() / 1000);
    const token = await new EncryptJWT({
      schemaVersion: 99,
      data: {},
      version: 1,
      discordUserId: identity.id,
      username: identity.username,
      displayName: identity.displayName,
      avatarHash: identity.avatarHash,
      sessionKey: 'legacy_session_key_1234',
    })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-session+jwe' })
      .setIssuer('daoyuan:development')
      .setAudience(AUTH_SESSION_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + AUTH_SESSION_TTL_SECONDS)
      .encrypt(new Uint8Array(config().sessionSecret));

    await expect(decryptDiscordSessionToken(token, config(), NOW)).rejects.toThrow();
  });

  it('keeps Wiki primary preference and explicit embed fallback', async () => {
    const primary = await createDiscordSessionToken(
      identity,
      config(),
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );
    const embed = await createDiscordSessionToken(
      { ...identity, id: '987654321098765432' },
      config(),
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );
    const primaryRequest = new Request('http://127.0.0.1:3000/api/auth/session', {
      headers: { Cookie: `daoyuan-session-development=${primary.token}; daoyuan-embed-session-development=${embed.token}` },
    });
    await expect(readRequestSession(primaryRequest, config(), NOW)).resolves.toMatchObject({
      source: 'primary',
      session: { id: identity.id },
    });

    const fallbackRequest = new Request('http://127.0.0.1:3000/api/auth/session', {
      headers: { Cookie: `daoyuan-session-development=corrupt; daoyuan-embed-session-development=${embed.token}` },
    });
    await expect(readRequestSession(fallbackRequest, config(), NOW)).resolves.toMatchObject({
      source: 'embed',
      session: { id: '987654321098765432' },
    });
    await expect(readPrimaryRequestSession(fallbackRequest, config(), NOW)).resolves.toBeNull();
  });

  it('exposes the unauthenticated reason through the Wiki session inspector', async () => {
    await expect(inspectRequestSession(
      new Request('http://127.0.0.1:3000/api/auth/session'),
      config(),
      NOW,
    )).resolves.toEqual({
      authenticated: false,
      reason: 'cookie-missing',
    });
    await expect(inspectRequestSession(
      new Request('http://127.0.0.1:3000/api/auth/session', {
        headers: { Cookie: 'daoyuan-session-development=corrupt' },
      }),
      config(),
      NOW,
    )).resolves.toEqual({
      authenticated: false,
      reason: 'session-invalid',
    });
  });
});
