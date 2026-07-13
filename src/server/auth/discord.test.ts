import type { DiscordOAuthRuntimeConfig } from './config';
import { createDiscordAuthorizeUrl, exchangeDiscordCode } from './discord';

const config: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: Buffer.alloc(32, 3),
  accountHmacSecret: Buffer.alloc(32, 7),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development-',
  secureCookies: false,
  authOrigin: 'http://127.0.0.1:3000',
  clientId: '123456789012345678',
  clientSecret: 'secret',
  callbackUrl: 'http://127.0.0.1:3000/api/auth/discord/callback',
};

describe('Discord OAuth client', () => {
  it('requests only identify and guilds with state and PKCE', () => {
    const url = new URL(createDiscordAuthorizeUrl(config, {
      state: 'state_value_abcdefghijklmnopqrstuvwxyz',
      challenge: 'challenge_value_abcdefghijklmnopqrstuvwxyz012345',
    }));
    expect(url.origin).toBe('https://discord.com');
    expect(url.pathname).toBe('/oauth2/authorize');
    expect(url.searchParams.get('scope')).toBe('identify guilds');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(config.callbackUrl);
  });

  it('exchanges once, reads /users/@me once, and never requests guild data', async () => {
    const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/oauth2/token')) {
        return Response.json({
          access_token: 'access_token_value_long_enough',
          token_type: 'Bearer',
          scope: 'identify guilds',
        });
      }
      if (url.endsWith('/api/users/@me')) {
        return Response.json({
          id: '123456789012345678',
          username: 'dao_user',
          global_name: '道友',
          avatar: null,
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    await expect(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch)).resolves.toEqual({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([input]) => String(input)).join('\n')).not.toContain('/guilds');
  });
});
