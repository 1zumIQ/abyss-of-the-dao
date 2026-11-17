import { describe, expect, it } from 'vitest';
import {
  inspectRequestSession,
  readPrimaryRequestSession,
  readRequestSession,
  toAuthSessionResponse,
} from './session';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';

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

describe('Wiki Discord session adapter', () => {
  it('projects a signed-in profile without exposing its Discord identity', async () => {
    const created = await createDiscordSessionToken(
      identity,
      config(),
      DAOYUAN_WIKI_LEGAL_VERSION,
      NOW,
    );

    const dto = toAuthSessionResponse(created.session);
    expect(dto).toMatchObject({
      authenticated: true,
      profile: { username: 'dao_user', displayName: '道友', avatarUrl: '/api/auth/discord/avatar' },
      sessionKey: created.session.sessionKey,
      expiresAt: new Date(created.session.expiresAt * 1000).toISOString(),
    });
    expect(JSON.stringify(dto)).not.toContain(identity.id);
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
