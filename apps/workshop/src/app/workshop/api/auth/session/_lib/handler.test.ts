import {
  AUTH_BROWSER_SCHEMA_VERSION,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeAuthSessionResponse,
} from '@daoyuan/auth/contracts';
import {
  createDiscordSessionToken,
} from '@daoyuan/auth/session/server';
import { describe, expect, it } from 'vitest';

import { createWorkshopSessionHandler } from './handler';

const sessionSecret = Buffer.alloc(32, 7).toString('base64');
const environment = Object.freeze({
  DAOYUAN_AUTH_SESSION_SECRET: sessionSecret,
  DAOYUAN_ENVIRONMENT: 'development',
});
const sessionUrl = 'http://127.0.0.1:3001/workshop/api/auth/session';

describe('Workshop session introspection handler', () => {
  it('returns the current authenticated envelope for a valid primary Cookie', async () => {
    const now = new Date('2026-08-13T00:00:00.000Z');
    const created = await createDiscordSessionToken({
      id: '123456789',
      username: 'developer',
      displayName: 'Developer',
      avatarHash: 'abcdef',
    }, {
      environment: 'development',
      sessionSecret: Buffer.alloc(32, 7),
      primaryCookieName: 'daoyuan-session-development',
      embedCookieName: 'daoyuan-embed-session-development',
      oauthCookiePrefix: 'daoyuan-oauth-development-',
      secureCookies: false,
    }, DAOYUAN_WIKI_LEGAL_VERSION, now);
    const handler = createWorkshopSessionHandler({ environment, now: () => now });

    const response = await handler(new Request(sessionUrl, {
      headers: {
        Cookie: `daoyuan-session-development=${created.token}`,
      },
    }));
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(body).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: {
        authenticated: true,
        profile: {
          username: 'developer',
          displayName: 'Developer',
          avatarUrl: null,
        },
        sessionKey: created.session.sessionKey,
        expiresAt: new Date(created.session.expiresAt * 1000).toISOString(),
      },
    });
    expect(decodeAuthSessionResponse(body)?.authenticated).toBe(true);
  });

  it.each([
    ['missing', undefined, 'cookie-missing'],
    ['invalid', 'daoyuan-session-development=invalid', 'session-invalid'],
  ] as const)('reports an %s Cookie', async (_label, cookie, reason) => {
    const handler = createWorkshopSessionHandler({ environment });
    const response = await handler(new Request(sessionUrl, {
      ...(cookie ? { headers: { Cookie: cookie } } : {}),
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { authenticated: false, reason },
    });
  });

  it('fails closed when session runtime configuration is invalid', async () => {
    const handler = createWorkshopSessionHandler({
      environment: { DAOYUAN_ENVIRONMENT: 'preview' },
    });
    const response = await handler(new Request(sessionUrl));

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('content-length')).toBe('0');
  });

  it('does not expose the direct-origin session endpoint in Production', async () => {
    const handler = createWorkshopSessionHandler({
      environment: {
        DAOYUAN_AUTH_SESSION_SECRET: sessionSecret,
        DAOYUAN_ENVIRONMENT: 'production',
      },
    });
    const response = await handler(new Request(sessionUrl));

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('content-length')).toBe('0');
  });
});
