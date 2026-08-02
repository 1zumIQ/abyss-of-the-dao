import {
  decodeAuthSessionResponse,
  decodeEmbedCookieProbeResponse,
  encodeEmbedCookieProbeRequest,
} from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';

import {
  AUTH_RUNTIME_DISCORD_CLIENT_ID,
  AUTH_RUNTIME_ORIGIN,
  startWikiAuthRuntime,
  stopWikiAuthRuntime,
  type WikiAuthRuntime,
} from './auth-runtime-server';

const REQUEST_DEADLINE_MILLISECONDS = 5_000;
const AUTH_RUNTIMES = ['next', 'vinext'] as const satisfies readonly WikiAuthRuntime[];

function runtimeCdnHeader(runtime: WikiAuthRuntime): string {
  return runtime === 'next'
    ? 'vercel-cdn-cache-control'
    : 'cloudflare-cdn-cache-control';
}

function expectPrivateAuthResponse(
  response: Response,
  runtime: WikiAuthRuntime,
): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get(runtimeCdnHeader(runtime))).toBe('no-store');
  expect(response.headers.get('x-daoyuan-zone')).toBe('wiki');
}

function expectCookieAttribute(cookie: string, attribute: RegExp): void {
  expect(cookie).toMatch(attribute);
}

async function probeSession(origin: URL, runtime: WikiAuthRuntime): Promise<void> {
  const response = await fetch(new URL('/api/auth/session', origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  expect(response.status).toBe(200);
  expectPrivateAuthResponse(response, runtime);
  const payload: unknown = await response.json();
  expect(decodeAuthSessionResponse(payload)).toEqual({
    authenticated: false,
    reason: 'cookie-missing',
  });
}

async function probeDiscordStart(
  origin: URL,
  runtime: WikiAuthRuntime,
): Promise<void> {
  const url = new URL('/api/auth/discord/start', origin);
  url.searchParams.set('surface', 'settings');
  url.searchParams.set('mode', 'popup');
  url.searchParams.set('returnTo', '/v52');
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });

  expect(response.status).toBe(302);
  expectPrivateAuthResponse(response, runtime);
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');

  const location = new URL(response.headers.get('location') ?? '');
  expect(location.origin).toBe('https://discord.com');
  expect(location.pathname).toBe('/oauth2/authorize');
  expect(location.searchParams.get('response_type')).toBe('code');
  expect(location.searchParams.get('client_id')).toBe(
    AUTH_RUNTIME_DISCORD_CLIENT_ID,
  );
  expect(location.searchParams.get('scope')).toBe('identify guilds');
  expect(location.searchParams.get('redirect_uri')).toBe(
    `${AUTH_RUNTIME_ORIGIN}/api/auth/discord/callback`,
  );
  expect(location.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]+$/u);
  expect(location.searchParams.get('code_challenge')).toMatch(
    /^[A-Za-z0-9_-]{43}$/u,
  );
  expect(location.searchParams.get('code_challenge_method')).toBe('S256');

  const cookie = response.headers.get('set-cookie') ?? '';
  expect(cookie).toMatch(/^__Host-daoyuan-oauth-[A-Za-z0-9_-]+=/u);
  expectCookieAttribute(cookie, /(?:^|;\s*)Path=\/(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)Max-Age=600(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)Secure(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)HttpOnly(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)SameSite=Lax(?:;|$)/iu);
}

async function probeEmbedCookie(
  origin: URL,
  runtime: WikiAuthRuntime,
): Promise<void> {
  const response = await fetch(new URL('/api/auth/embed/cookie-probe', origin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin.origin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify(encodeEmbedCookieProbeRequest({ operation: 'issue' })),
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });

  expect(response.status).toBe(200);
  expectPrivateAuthResponse(response, runtime);
  const payload: unknown = await response.json();
  expect(decodeEmbedCookieProbeResponse(payload)).toMatchObject({
    operation: 'issued',
    challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
  });

  const cookie = response.headers.get('set-cookie') ?? '';
  expect(cookie).toMatch(/^__Host-daoyuan-embed-cookie-probe=/u);
  expectCookieAttribute(cookie, /(?:^|;\s*)Path=\/(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)Max-Age=60(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)Secure(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)HttpOnly(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)SameSite=None(?:;|$)/iu);
  expectCookieAttribute(cookie, /(?:^|;\s*)Partitioned(?:;|$)/iu);
}

async function probeInvalidCallback(
  origin: URL,
  runtime: WikiAuthRuntime,
): Promise<void> {
  const response = await fetch(new URL('/api/auth/discord/callback', origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_DEADLINE_MILLISECONDS),
  });
  expect(response.status).toBe(400);
  expectPrivateAuthResponse(response, runtime);
  expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
  expect(response.headers.get('content-security-policy')).toContain(
    "frame-ancestors 'none'",
  );
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  await response.body?.cancel();
}

describe.sequential('Wiki authentication framework runtime contract', () => {
  it.each(AUTH_RUNTIMES)(
    'preserves the public login contract in the %s runtime',
    async (runtime) => {
      const server = await startWikiAuthRuntime(runtime);
      try {
        await probeSession(server.origin, runtime);
        await probeDiscordStart(server.origin, runtime);
        await probeEmbedCookie(server.origin, runtime);
        await probeInvalidCallback(server.origin, runtime);
      } catch (error) {
        throw new Error(
          `${runtime} authentication runtime contract failed\n${server.diagnostics()}`,
          { cause: error },
        );
      } finally {
        await stopWikiAuthRuntime(server);
      }
    },
    90_000,
  );
});
