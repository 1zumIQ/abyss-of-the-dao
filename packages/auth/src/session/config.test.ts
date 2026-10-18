import { describe, expect, it } from 'vitest';

import {
  parseAuthOriginRuntimeConfigSchema,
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

  it.each([
    ['production', 'https://daoyuan.example'],
    ['preview', 'https://preview.daoyuan.example'],
    ['development', 'http://127.0.0.1:3000'],
    ['development', 'http://localhost:3000'],
  ] as const)('accepts the canonical %s Auth origin %s', (environment, authOrigin) => {
    expect(parseAuthOriginRuntimeConfigSchema({
      VERCEL_ENV: environment,
      DAOYUAN_AUTH_ORIGIN: authOrigin,
    })).toEqual({
      config: { authOrigin },
      invalidVariables: [],
    });
  });

  it.each([
    ['production', 'http://daoyuan.example'],
    ['preview', 'http://127.0.0.1:3000'],
    ['development', 'http://192.0.2.1:3000'],
    ['development', 'https://daoyuan.example/'],
    ['development', ' https://daoyuan.example'],
  ] as const)('rejects the non-canonical %s Auth origin %s', (environment, authOrigin) => {
    expect(parseAuthOriginRuntimeConfigSchema({
      VERCEL_ENV: environment,
      DAOYUAN_AUTH_ORIGIN: authOrigin,
    })).toEqual({
      config: null,
      invalidVariables: ['DAOYUAN_AUTH_ORIGIN'],
    });
  });
});
