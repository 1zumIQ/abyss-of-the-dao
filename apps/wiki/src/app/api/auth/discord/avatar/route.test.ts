import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_FAILURE_ID_HEADER, DAOYUAN_WIKI_LEGAL_VERSION, decodeAuthErrorResponse } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';

import { GET } from './route';

const AVATAR_URL = 'http://127.0.0.1:3000/api/auth/discord/avatar';
const environment = {
  DAOYUAN_ENVIRONMENT: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 3).toString('base64'),
};

async function authenticatedRequest(): Promise<Request> {
  const config = readAuthSessionRuntimeConfig(environment);
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'test_user',
    displayName: 'Test user',
    avatarHash: 'abcdef123456',
  }, config, DAOYUAN_WIKI_LEGAL_VERSION);
  return new Request(AVATAR_URL, {
    headers: { Cookie: `${config.primaryCookieName}=${token}` },
  });
}

describe('GET /api/auth/discord/avatar', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('answers a missing Discord image as an unavailable avatar', async () => {
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 })));

    const response = await GET(await authenticatedRequest());

    expect(response.status).toBe(404);
    expect(output).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('');
  });

  it.each(['request', 'body'])('returns a private service error when the provider %s fails', async (failure) => {
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => {
      if (failure === 'request') throw new Error('Discord request failed');
      return new Response(new ReadableStream({
        start(controller) { controller.error(new Error('Discord body failed')); },
      }), { headers: { 'Content-Type': 'image/webp' } });
    }));

    const response = await GET(await authenticatedRequest());

    expect(response.status).toBe(503);
    expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(JSON.parse(String(output.mock.calls[0]?.[0])).failureId);
    expect(output).toHaveBeenCalledOnce();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(decodeAuthErrorResponse(await response.json())).toEqual({ error: 'AUTH_UNAVAILABLE' });
  });
});
