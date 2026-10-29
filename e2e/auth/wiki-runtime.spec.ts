import {
  decodeAuthSessionResponse,
  decodeEmbedCookieProbeResponse,
  encodeEmbedCookieProbeRequest,
} from '@daoyuan/auth/contracts';
import { expect, test } from '@playwright/test';

const provider = process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER ?? 'vercel';

test('serves the Wiki login contract from the selected framework runtime', async ({
  baseURL,
  request,
}) => {
  const session = await request.get('/api/auth/session');
  expect(session.status()).toBe(200);
  expect(decodeAuthSessionResponse(await session.json())).toEqual({
    authenticated: false,
    reason: 'cookie-missing',
  });
  const selectedCacheHeader = provider === 'cloudflare'
    ? 'cloudflare-cdn-cache-control'
    : 'vercel-cdn-cache-control';
  const otherCacheHeader = provider === 'cloudflare'
    ? 'vercel-cdn-cache-control'
    : 'cloudflare-cdn-cache-control';
  if (provider === 'cloudflare') {
    // Completed-response admission owns the final policy on GET responses.
    expect(session.headers()['cache-control']).toContain('no-store');
    expect(session.headers()['cache-control']).not.toContain('public');
    expect(session.headers()[selectedCacheHeader]).toBeUndefined();
    expect(session.headers()['cdn-cache-control']).toBeUndefined();
    expect(session.headers()['cache-tag']).toBeUndefined();
  } else {
    expect(session.headers()['cache-control']).toBe('private, no-store');
    expect(session.headers()[selectedCacheHeader]).toBe('no-store');
  }
  expect(session.headers()[otherCacheHeader]).toBeUndefined();

  const cookieProbe = await request.post('/api/auth/embed/cookie-probe', {
    data: encodeEmbedCookieProbeRequest({ operation: 'issue' }),
    headers: {
      Origin: new URL(baseURL ?? 'http://127.0.0.1:3000').origin,
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  expect(cookieProbe.status()).toBe(200);
  expect(cookieProbe.headers()['cache-control']).toBe('private, no-store');
  expect(cookieProbe.headers()[selectedCacheHeader]).toBe(
    provider === 'cloudflare' ? undefined : 'no-store',
  );
  expect(decodeEmbedCookieProbeResponse(await cookieProbe.json())).toMatchObject({
    operation: 'issued',
    challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
  });

  const cookie = cookieProbe.headers()['set-cookie'] ?? '';
  expect(cookie).toMatch(/^__Host-daoyuan-embed-cookie-probe-[A-Za-z0-9_-]{16}=/u);
  expect(cookie).toMatch(/(?:^|;\s*)Path=\/(?:;|$)/iu);
  expect(cookie).toMatch(/(?:^|;\s*)Max-Age=60(?:;|$)/iu);
  expect(cookie).toMatch(/(?:^|;\s*)Secure(?:;|$)/iu);
  expect(cookie).toMatch(/(?:^|;\s*)HttpOnly(?:;|$)/iu);
  expect(cookie).toMatch(/(?:^|;\s*)SameSite=None(?:;|$)/iu);
  expect(cookie).toMatch(/(?:^|;\s*)Partitioned(?:;|$)/iu);
});
