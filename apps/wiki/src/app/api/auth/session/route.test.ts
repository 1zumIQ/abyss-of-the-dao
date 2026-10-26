import { describe, expect, it, vi } from 'vitest';

import { AUTH_BROWSER_SCHEMA_VERSION, decodeAuthSessionResponse } from '@daoyuan/auth/contracts';

const { inspectRequestSession, SESSION_CONFIG } = vi.hoisted(() => ({
  inspectRequestSession: vi.fn(),
  SESSION_CONFIG: {
    environment: 'development',
    sessionSecret: new Uint8Array(32).fill(3),
    primaryCookieName: 'daoyuan-session-development',
    embedCookieName: 'daoyuan-embed-session-development',
    oauthCookiePrefix: 'daoyuan-oauth-development-',
    secureCookies: false,
  } as const,
}));

vi.mock('@/platform/auth/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/server')>(),
  inspectRequestSession,
  readAuthSessionRuntimeConfig: () => SESSION_CONFIG,
}));

import { GET } from './route';

const SESSION_URL = 'http://127.0.0.1:3000/api/auth/session';
const CURRENT_SESSION = {
  version: 3,
  id: '123456789012345678',
  username: 'snow',
  displayName: 'Snow',
  avatarHash: null,
  legalVersion: '2026-08-28',
  sessionKey: 'abcdefghijklmnop',
  issuedAt: 1_700_000_000,
  expiresAt: 1_702_592_000,
} as const;

describe('GET /api/auth/session', () => {
  it('reports when the browser did not send a session cookie', async () => {
    inspectRequestSession.mockResolvedValueOnce({
      authenticated: false,
      reason: 'cookie-missing',
    });

    const response = await GET(new Request(SESSION_URL));
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(body).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { authenticated: false, reason: 'cookie-missing' },
    });
    expect(decodeAuthSessionResponse(body)).toEqual({
      authenticated: false,
      reason: 'cookie-missing',
    });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('reports when a session cookie exists but cannot be authenticated', async () => {
    inspectRequestSession.mockResolvedValueOnce({
      authenticated: false,
      reason: 'session-invalid',
    });

    const response = await GET(new Request(SESSION_URL, {
      headers: { Cookie: 'daoyuan-session-development=corrupt' },
    }));
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { authenticated: false, reason: 'session-invalid' },
    });
    expect(decodeAuthSessionResponse(body)).toEqual({
      authenticated: false,
      reason: 'session-invalid',
    });
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_CONFIG.primaryCookieName}=`);
    expect(setCookie).toContain(`${SESSION_CONFIG.embedCookieName}=`);
    expect(setCookie.match(/Max-Age=0/gu)).toHaveLength(2);
  });

  it('retires an invalid primary Cookie after a valid embed fallback', async () => {
    inspectRequestSession.mockResolvedValueOnce({
      authenticated: true,
      requestSession: {
        source: 'embed',
        token: 'embed-token',
        session: CURRENT_SESSION,
      },
    });

    const response = await GET(new Request(SESSION_URL, {
      headers: {
        Cookie: `${SESSION_CONFIG.primaryCookieName}=corrupt; ${SESSION_CONFIG.embedCookieName}=valid`,
      },
    }));

    expect(response.status).toBe(200);
    expect(decodeAuthSessionResponse(await response.json())?.authenticated).toBe(true);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_CONFIG.primaryCookieName}=`);
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).not.toContain(`${SESSION_CONFIG.embedCookieName}=`);
  });

  it('does not rewrite a valid primary session Cookie', async () => {
    inspectRequestSession.mockResolvedValueOnce({
      authenticated: true,
      requestSession: {
        source: 'primary',
        token: 'primary-token',
        session: CURRENT_SESSION,
      },
    });

    const response = await GET(new Request(SESSION_URL, {
      headers: { Cookie: `${SESSION_CONFIG.primaryCookieName}=valid` },
    }));

    expect(response.status).toBe(200);
    expect(decodeAuthSessionResponse(await response.json())?.authenticated).toBe(true);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
