import { describe, expect, it } from '@jest/globals';

import {
  parseAuthSessionRuntimeConfigSchema,
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');

describe('shared Auth session configuration', () => {
  it.each([
    ['development', false, 'daoyuan-session-development'],
    ['preview', true, '__Host-daoyuan-session'],
    ['production', true, '__Host-daoyuan-session'],
  ] as const)('derives fixed cookie ownership for %s', (environment, secure, cookieName) => {
    expect(parseAuthSessionRuntimeConfigSchema({
      VERCEL_ENV: environment,
      DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
    }).config).toMatchObject({
      environment,
      secureCookies: secure,
      primaryCookieName: cookieName,
    });
  });

  it('rejects malformed config without exposing the secret', () => {
    const malformed = 'must-not-leak';
    const parsed = parseAuthSessionRuntimeConfigSchema({
      VERCEL_ENV: 'preview',
      DAOYUAN_AUTH_SESSION_SECRET: malformed,
    });
    expect(parsed).toEqual({
      config: null,
      invalidVariables: ['DAOYUAN_AUTH_SESSION_SECRET'],
    });
    expect(() => readAuthSessionRuntimeConfig({
      VERCEL_ENV: 'preview',
      DAOYUAN_AUTH_SESSION_SECRET: malformed,
    })).toThrow('Authentication session runtime is unavailable');
    try {
      readAuthSessionRuntimeConfig({
        VERCEL_ENV: 'preview',
        DAOYUAN_AUTH_SESSION_SECRET: malformed,
      });
    } catch (error) {
      expect(String(error)).not.toContain(malformed);
    }
  });
});
