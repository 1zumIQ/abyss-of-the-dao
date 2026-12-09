import { describe, expect, it, vi } from 'vitest';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { createDiscordAuthorizeUrl, DiscordProviderError, exchangeDiscordCode } from './discord';

const config: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: Buffer.alloc(32, 3),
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
  it('requests only identify with state and PKCE', () => {
    const url = new URL(createDiscordAuthorizeUrl(config, {
      state: 'state_value_abcdefghijklmnopqrstuvwxyz',
      challenge: 'challenge_value_abcdefghijklmnopqrstuvwxyz012345',
    }));
    expect(url.origin).toBe('https://discord.com');
    expect(url.pathname).toBe('/oauth2/authorize');
    expect(url.searchParams.get('scope')).toBe('identify');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(config.callbackUrl);
  });

  it('exchanges once, reads /users/@me once, and never requests guild data', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/oauth2/token')) {
        return Response.json({
          access_token: 'access_token_value_long_enough',
          token_type: 'Bearer',
          scope: 'identify',
          expires_in: 604800,
        });
      }
      if (url.endsWith('/api/users/@me')) {
        return Response.json({
          id: '123456789012345678',
          username: 'dao_user',
          global_name: '道友',
          avatar: null,
          public_flags: 0,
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

  it.each([
    'identify guilds',
    'guilds identify',
    'identify email',
    'email identify',
    'identify guilds email',
    'email guilds identify',
  ])('accepts a known cumulative Discord scope set in any order: %s', async (scope) => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/oauth2/token')) {
        return Response.json({
          access_token: 'access_token_value_long_enough',
          token_type: 'Bearer',
          scope,
          expires_in: 604800,
        });
      }
      if (url.endsWith('/api/users/@me')) {
        return Response.json({
          id: '123456789012345678',
          username: 'dao_user',
          global_name: '道友',
          avatar: null,
          email: 'ignored@example.test',
          verified: true,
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

  it.each([
    [{ access_token: 'too-short', token_type: 'Bearer', scope: 'identify' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'guilds' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'email guilds' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'identify connections' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'identify identify' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'identify email email' }, null],
    [{ access_token: 'access_token_value_long_enough', token_type: 'Bearer', scope: 'identify  guilds' }, null],
    [
      {
        access_token: 'access_token_value_long_enough',
        token_type: 'Bearer',
        scope: 'identify',
      },
      { id: 'not-a-snowflake', username: 'dao_user', global_name: null, avatar: null },
    ],
  ])('rejects malformed third-party JSON %#', async (tokenBody, userBody) => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('/api/oauth2/token')) return Response.json(tokenBody);
      if (String(input).endsWith('/api/users/@me') && userBody) return Response.json(userBody);
      throw new Error(`Unexpected URL ${String(input)}`);
    });

    await expect(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch)).rejects.toThrow('Discord response failed');
  });

  it('times out a token response whose body stalls after its headers', async () => {
    const test = makeTestRunner();
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => {
      signal = init!.signal!;
      const aborted = signal;
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          aborted.addEventListener('abort', () => controller.error(aborted.reason), { once: true });
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    const pending = exchangeDiscordCode(config, { code: 'code', verifier: 'verifier' }, fetchImpl, test.runner)
      .catch((error: unknown) => error);

    await test.advance('7999 millis');
    expect(signal?.aborted).toBe(false);
    await test.advance('1 millis');

    const error = await pending;
    expect(error).toBeInstanceOf(DiscordProviderError);
    expect(error).toMatchObject({ request: 'token', reason: 'timeout', name: 'TimeoutError' });
    expect(signal?.aborted).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
    await test.dispose();
  });
});
