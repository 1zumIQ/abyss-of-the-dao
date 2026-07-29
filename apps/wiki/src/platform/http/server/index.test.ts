import { describe, expect, it } from 'vitest';
import {
  getRequestHeadersOrigin,
  getRequestOrigin,
} from './index';

function headerReader(values: Record<string, string | undefined>) {
  return {
    get(name: string) {
      return values[name] ?? null;
    },
  };
}

describe('HTTP request origin', () => {
  it('prefers the first forwarded request values', () => {
    expect(getRequestHeadersOrigin(headerReader({
      'x-forwarded-proto': 'http, https',
      'x-forwarded-host': 'preview.example.test, internal.example.test',
      host: 'ignored.example.test',
    }), {
      fallbackUrl: 'https://localhost:3000',
      env: {},
    })).toBe('http://preview.example.test');
  });

  it('maps Vercel proxy hosts to the environment-specific deployment URL', () => {
    expect(getRequestHeadersOrigin(headerReader({ host: 'vercel.com' }), {
      fallbackUrl: 'https://localhost:3000',
      env: {
        VERCEL_ENV: 'preview',
        VERCEL_BRANCH_URL: 'feature.example.vercel.app',
        VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      },
    })).toBe('https://feature.example.vercel.app');
  });

  it('does not activate the Vercel host adapter in the Cloudflare runtime', () => {
    expect(getRequestHeadersOrigin(headerReader({ host: 'vercel.com' }), {
      fallbackUrl: 'https://fallback.example',
      env: {
        DAOYUAN_ENVIRONMENT: 'preview',
        VERCEL_BRANCH_URL: 'feature.example.vercel.app',
      },
    })).toBe('https://vercel.com');
  });

  it('keeps Request-based consumers on the same shared origin policy', () => {
    expect(getRequestOrigin(new Request('http://localhost:3000/path', {
      headers: {
        'x-forwarded-host': 'preview.example.test',
        'x-forwarded-proto': 'https',
      },
    }))).toBe('https://preview.example.test');
  });
});
