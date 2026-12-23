import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@/platform/auth/server';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';

import { DELETE, PUT } from './route';

const ROUTE_URL = 'https://daoyuan.mayuworld.com/api/auth/embed/fallback';

function browserRequest(method: 'PUT' | 'DELETE', cookie?: string): Request {
  return new Request(ROUTE_URL, {
    method,
    headers: {
      Origin: 'https://daoyuan.mayuworld.com',
      'Sec-Fetch-Site': 'same-origin',
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
}

describe('/api/auth/embed/fallback', () => {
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

  it('synchronizes the verified primary session into the partitioned fallback', async () => {
    const config = readAuthSessionRuntimeConfig();
    const { token } = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);

    const response = await PUT(browserRequest(
      'PUT',
      `${config.primaryCookieName}=${token}`,
    ));

    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toContain(
      `${config.embedCookieName}=${token}`,
    );
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(response.headers.get('set-cookie')).toContain('Secure');
    expect(response.headers.get('set-cookie')).toContain('SameSite=none');
    expect(response.headers.get('set-cookie')).toContain('Partitioned');
    expect(response.headers.get('set-cookie')).not.toContain(config.primaryCookieName);
  });

  it('preserves a valid fallback while retiring an invalid primary session', async () => {
    const config = readAuthSessionRuntimeConfig();
    const { token } = await createDiscordSessionToken({
      id: '987654321098765432',
      username: 'stale_user',
      displayName: '旧会话',
      avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);

    const response = await PUT(browserRequest(
      'PUT',
      `${config.primaryCookieName}=corrupt; ${config.embedCookieName}=${token}`,
    ));

    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toContain(`${config.primaryCookieName}=`);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(response.headers.get('set-cookie')).not.toContain(`${config.embedCookieName}=`);
  });

  it('retires both session Cookies only after neither source can authenticate', async () => {
    const config = readAuthSessionRuntimeConfig();
    const response = await PUT(browserRequest(
      'PUT',
      `${config.primaryCookieName}=corrupt; ${config.embedCookieName}=also-corrupt`,
    ));

    expect(response.status).toBe(401);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${config.primaryCookieName}=`);
    expect(setCookie).toContain(`${config.embedCookieName}=`);
    expect(setCookie.match(/Max-Age=0/gu)).toHaveLength(2);
  });

  it('does not emit cleanup Cookies when the browser has no session', async () => {
    const response = await PUT(browserRequest('PUT'));

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects non-browser-shaped synchronization requests', async () => {
    const response = await PUT(new Request(ROUTE_URL, { method: 'PUT' }));

    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('retains explicit fallback retirement for logout and compatibility flows', async () => {
    const config = readAuthSessionRuntimeConfig();
    const response = await DELETE(browserRequest('DELETE'));

    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toContain(`${config.embedCookieName}=`);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });
});
