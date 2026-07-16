import {
  AUTH_SESSION_TTL_SECONDS,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
  readRequestSession,
  toAuthSessionResponse,
} from './session';
import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';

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
    const created = await createDiscordSessionToken(identity, config(), NOW);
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

  it('prefers a valid primary session and falls back from a corrupt primary to embed', async () => {
    const primary = await createDiscordSessionToken(identity, config(), NOW);
    const embed = await createDiscordSessionToken({ ...identity, id: '987654321098765432' }, config(), NOW);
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
  });
});
