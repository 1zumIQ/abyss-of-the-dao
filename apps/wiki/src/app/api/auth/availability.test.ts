import {
  AUTH_FAILURE_ID_HEADER,
  encodeAuthErrorResponse,
  AUTH_BROWSER_SCHEMA_VERSION,
  encodeEmbedCookieProbeRequest,
  readAuthFailureId,
} from '@daoyuan/auth/contracts';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as session } from './session/route';
import { POST as logout } from './logout/route';
import { POST as bootstrap } from './embed/bootstrap/route';
import { PUT as synchronizeFallback, DELETE as clearFallback } from './embed/fallback/route';
import { POST as cookieProbe } from './embed/cookie-probe/route';
import { GET as avatar } from './discord/avatar/route';

beforeEach(() => {
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
  vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', 'invalid-secret-value');
});
afterEach(() => vi.unstubAllEnvs());

describe('Auth service failure response correlation', () => {
  it.each([
    { path: 'session', method: 'GET', handler: session },
    { path: 'logout', method: 'POST', handler: logout },
    { path: 'embed/bootstrap', method: 'POST', handler: bootstrap, body: { schemaVersion: AUTH_BROWSER_SCHEMA_VERSION, data: { grant: 'g'.repeat(32) } } },
    { path: 'embed/fallback', method: 'PUT', handler: synchronizeFallback },
    { path: 'embed/fallback', method: 'DELETE', handler: clearFallback },
    { path: 'embed/cookie-probe', method: 'POST', handler: cookieProbe, body: encodeEmbedCookieProbeRequest({ operation: 'issue' }) },
    { path: 'discord/avatar', method: 'GET', handler: avatar },
  ])('preserves $method $path failure status and correlates its private report', async ({ path, method, handler, body }) => {
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const request = new NextRequest(`http://localhost/api/auth/${path}`, {
      method,
      headers: { Origin: 'http://localhost', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await handler(request);

    expect(response.status).toBe(503);
    expect(output).toHaveBeenCalledOnce();
    const record = JSON.parse(String(output.mock.calls[0]?.[0])) as { failureId: string };
    expect(readAuthFailureId(response.headers)).toBe(record.failureId);
    expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(record.failureId);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.json()).toEqual(encodeAuthErrorResponse('AUTH_UNAVAILABLE'));
    expect(JSON.stringify(output.mock.calls)).not.toContain('invalid-secret-value');
  });
});
