import { describe, expect, it, vi } from 'vitest';

import { AUTH_BROWSER_SCHEMA_VERSION, decodeAuthSessionResponse } from '@/modules/auth/contracts';

const inspectRequestSession = vi.hoisted(() => vi.fn());

vi.mock('@/modules/auth/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/auth/server')>(),
  inspectRequestSession,
  readAuthSessionRuntimeConfig: () => ({}),
}));

import { GET } from './route';

const SESSION_URL = 'http://127.0.0.1:3000/api/auth/session';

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
  });
});
