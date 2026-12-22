import {
  EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  embedCookieProbeResponseCodec,
  encodeEmbedCookieProbeRequest,
} from '@daoyuan/auth/contracts';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  embedProbeCookieName,
  readAuthSessionRuntimeConfig,
} from '@/platform/auth/server';
import { POST } from './route';

const ROUTE_URL = 'https://daoyuan.mayuworld.com/api/auth/embed/cookie-probe';

function browserRequest(body: unknown, cookie?: string): NextRequest {
  return new NextRequest(ROUTE_URL, {
    method: 'POST',
    headers: {
      Origin: 'https://daoyuan.mayuworld.com',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function responseData(response: Response) {
  const payload: unknown = await response.json();
  return embedCookieProbeResponseCodec.decode(payload).data;
}

/** One browser Cookie partition that stores or deletes each response's Set-Cookie. */
function cookieJar() {
  const cookies = new Map<string, string>();
  return {
    header: () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    apply(response: Response) {
      for (const line of response.headers.getSetCookie()) {
        const [pair = '', ...attributes] = line.split(';');
        const separator = pair.indexOf('=');
        const name = pair.slice(0, separator);
        if (attributes.some((attribute) => /^\s*max-age=0$/iu.test(attribute))) cookies.delete(name);
        else cookies.set(name, pair.slice(separator + 1));
      }
    },
  };
}

async function issueProbe(jar: ReturnType<typeof cookieJar>, store = true): Promise<string> {
  const response = await POST(browserRequest(
    encodeEmbedCookieProbeRequest({ operation: 'issue' }),
    jar.header(),
  ));
  if (store) jar.apply(response);
  const data = await responseData(response);
  if (data.operation !== 'issued') throw new Error('Expected an issued probe');
  return data.challenge;
}

async function confirmProbe(jar: ReturnType<typeof cookieJar>, challenge: string) {
  const response = await POST(browserRequest(
    encodeEmbedCookieProbeRequest({ operation: 'confirm', challenge }),
    jar.header(),
  ));
  jar.apply(response);
  return responseData(response);
}

describe('/api/auth/embed/cookie-probe', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
    vi.stubEnv(
      'DAOYUAN_AUTH_SESSION_SECRET',
      Buffer.alloc(32, 3).toString('base64'),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('issues a short identity-free partitioned probe Cookie', async () => {
    const config = readAuthSessionRuntimeConfig();
    const response = await POST(browserRequest(encodeEmbedCookieProbeRequest({
      operation: 'issue',
    })));
    const data = await responseData(response);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(data).toMatchObject({
      operation: 'issued',
      challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
    });
    const challenge = data.operation === 'issued' ? data.challenge : '';
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toContain(`${embedProbeCookieName(config, challenge)}=${challenge};`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=none');
    expect(cookie).toContain('Partitioned');
    expect(cookie).toContain('Max-Age=60');
    expect(cookie).not.toContain(config.primaryCookieName);
    expect(cookie).not.toContain(config.embedCookieName);
  });

  it('confirms an exact round trip and clears the visible probe Cookie', async () => {
    const config = readAuthSessionRuntimeConfig();
    const challenge = 'a'.repeat(43);
    const response = await POST(browserRequest(
      encodeEmbedCookieProbeRequest({ operation: 'confirm', challenge }),
      `${embedProbeCookieName(config, challenge)}=${challenge}`,
    ));

    expect(await responseData(response)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'available',
    });
    expect(response.headers.get('set-cookie')).toContain(
      `${embedProbeCookieName(config, challenge)}=;`,
    );
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(response.headers.get('set-cookie')).toContain('Partitioned');
  });

  it('reports a missing or mismatched Cookie without treating it as an error', async () => {
    const config = readAuthSessionRuntimeConfig();
    const challenge = 'a'.repeat(43);
    const response = await POST(browserRequest(
      encodeEmbedCookieProbeRequest({ operation: 'confirm', challenge }),
      `${embedProbeCookieName(config, challenge)}=${'b'.repeat(43)}`,
    ));

    expect(await responseData(response)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'unavailable',
    });
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('confirms an isolated probe and leaves no probe Cookie behind', async () => {
    const jar = cookieJar();
    const challenge = await issueProbe(jar);

    expect(await confirmProbe(jar, challenge)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'available',
    });
    expect(jar.header()).toBe('');
  });

  it('reports a probe whose Cookie the browser did not store as unavailable', async () => {
    const jar = cookieJar();
    const challenge = await issueProbe(jar, false);

    expect(await confirmProbe(jar, challenge)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'unavailable',
    });
  });

  it('keeps overlapping probes in one partition independent', async () => {
    const jar = cookieJar();
    const first = await issueProbe(jar);
    const second = await issueProbe(jar);

    expect(await confirmProbe(jar, first)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'available',
    });
    expect(await confirmProbe(jar, second)).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'available',
    });
    expect(jar.header()).toBe('');
  });

  it.each([
    { operation: 'issue' },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION + 1,
      data: { operation: 'issue' },
    },
  ])('fails closed for flat and future request schemas', async (body) => {
    const response = await POST(browserRequest(body));

    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects requests without the existing browser source proof', async () => {
    const response = await POST(new NextRequest(ROUTE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeEmbedCookieProbeRequest({ operation: 'issue' })),
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
