import {
  decodeAuthSessionResponse,
  embedCookieProbeResponseCodec,
  encodeEmbedCookieProbeRequest,
} from '@daoyuan/auth/contracts';
import { expect, test } from '@playwright/test';

test('serves the Wiki login contract from the Cloudflare framework runtime', async ({
  baseURL,
  request,
}) => {
  const session = await request.get('/api/auth/session');
  expect(session.status()).toBe(200);
  expect(decodeAuthSessionResponse(await session.json())).toEqual({
    authenticated: false,
    reason: 'cookie-missing',
  });
  // Completed-response admission owns the final policy on GET responses.
  expect(session.headers()['cache-control']).toContain('no-store');
  expect(session.headers()['cache-control']).not.toContain('public');
  expect(session.headers()['cloudflare-cdn-cache-control']).toBeUndefined();
  expect(session.headers()['vercel-cdn-cache-control']).toBeUndefined();
  expect(session.headers()['cdn-cache-control']).toBeUndefined();
  expect(session.headers()['cache-tag']).toBeUndefined();

  const cookieProbe = await request.post('/api/auth/embed/cookie-probe', {
    data: encodeEmbedCookieProbeRequest({ operation: 'issue' }),
    headers: {
      Origin: new URL(baseURL ?? 'http://127.0.0.1:3000').origin,
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  expect(cookieProbe.status()).toBe(200);
  expect(cookieProbe.headers()['cache-control']).toBe('private, no-store');
  expect(cookieProbe.headers()['cloudflare-cdn-cache-control']).toBeUndefined();
  expect(embedCookieProbeResponseCodec.decode(await cookieProbe.json()).data).toMatchObject({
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
