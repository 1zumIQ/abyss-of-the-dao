import { describe, expect, it, vi } from 'vitest';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { createDiscordAuthorizeUrl, DiscordProviderError, exchangeDiscordCode } from './discord';
import { runPromise } from '@daoyuan/effect-kit/run';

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
    await expect(runPromise(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch))).resolves.toEqual({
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

    await expect(runPromise(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch))).resolves.toEqual({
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

    await expect(runPromise(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch))).rejects.toThrow('Discord response failed');
  });

  it('sends one RFC 6749 token request with PKCE and one client authentication', async () => {
    // #1086: Discord answered `invalid_request`. RFC 6749 uses it for a missing,
    // repeated or unsupported parameter, or more than one client authentication.
    let request: Request | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      request = new Request(input, init);
      return Response.json({ error: 'invalid_request', error_description: 'synthetic' }, { status: 400 });
    });
    const verifier = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';

    await expect(runPromise(exchangeDiscordCode(config, { code: 'authorization_code', verifier }, fetchMock as typeof fetch)))
      .rejects.toBeInstanceOf(DiscordProviderError);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('https://discord.com/api/oauth2/token');
    expect(request?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(request?.headers.get('authorization'))
      .toBe(`Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`);
    const form = new URLSearchParams(await request!.text());
    // Each parameter once, the client credentials only in the Authorization header.
    expect([...form.keys()].sort()).toEqual(['code', 'code_verifier', 'grant_type', 'redirect_uri']);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'authorization_code',
      code: 'authorization_code',
      redirect_uri: config.callbackUrl,
      code_verifier: verifier,
    });
  });

  it.each([
    [400, { error: 'invalid_request', error_description: 'synthetic' }, 'invalid_request'],
    [400, { error: 'invalid_grant', error_description: 'synthetic' }, 'invalid_grant'],
    [401, { error: 'invalid_client' }, 'invalid_client'],
    [400, { error: 'synthetic_provider_value' }, 'other'],
    [500, { message: '500: Internal Server Error', code: 0 }, undefined],
    [500, 'synthetic outage page', undefined],
  ] as const)('keeps a bounded OAuth error category for a token %s response', async (status, body, providerError) => {
    const fetchMock = vi.fn<typeof fetch>(async () => (typeof body === 'string'
      ? new Response(body, { status, headers: { 'Content-Type': 'text/html' } })
      : Response.json(body, { status })));

    const error = await runPromise(exchangeDiscordCode(config, {
      code: 'authorization_code',
      verifier: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_',
    }, fetchMock as typeof fetch)).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DiscordProviderError);
    expect(error).toMatchObject({ request: 'token', reason: 'status', providerStatus: status });
    expect((error as DiscordProviderError).providerError).toBe(providerError);
    expect(fetchMock).toHaveBeenCalledOnce();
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
    const pending = runPromise(exchangeDiscordCode(config, { code: 'code', verifier: 'verifier' }, fetchImpl), { runner: test.runner })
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
