import { describe, expect, it } from 'vitest';
import {
  evaluateBrowserWriteAttestation,
  getBrowserWriteAllowedOrigins,
} from './index';

const WRITE_URL = 'https://example.test/api/write';

function writeRequest(headers: HeadersInit = {}): Request {
  return new Request(WRITE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: '{}',
  });
}

describe('getBrowserWriteAllowedOrigins', () => {
  it('includes shared deployment origins and explicitly scoped additions', () => {
    const origins = getBrowserWriteAllowedOrigins(writeRequest(), {
      env: {
        NEXT_PUBLIC_SITE_URL: 'https://daoyuan.mayuworld.com',
        NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://daoyuan.mayuworld.com',
        NEXT_PUBLIC_LEGACY_ORIGINS: 'https://daoyuan.vercel.app',
      },
      additionalAllowedOrigins: [
        'https://extra.example',
        'https://also.example/path',
      ],
    });
    expect(origins.has('https://example.test')).toBe(true);
    expect(origins.has('https://daoyuan.mayuworld.com')).toBe(true);
    expect(origins.has('https://daoyuan.vercel.app')).toBe(true);
    expect(origins.has('https://extra.example')).toBe(true);
    expect(origins.has('https://also.example')).toBe(true);
  });

  it('does not let an Applause override widen shared Auth origins', () => {
    const env = {
      APPLAUSE_ALLOWED_ORIGINS: 'https://applause-migration.example',
    };
    const origins = getBrowserWriteAllowedOrigins(writeRequest(), { env });

    expect(origins.has('https://applause-migration.example')).toBe(false);
    expect(evaluateBrowserWriteAttestation(writeRequest({
      Origin: 'https://applause-migration.example',
    }), { env })).toEqual({ ok: false, reason: 'origin-not-allowed' });
  });

  it('never imports Vercel deployment origins in the Cloudflare provider runtime', () => {
    const origins = getBrowserWriteAllowedOrigins(writeRequest(), {
      env: {
        VERCEL_URL: 'deploy-abc.vercel.app',
        VERCEL_BRANCH_URL: 'feature.example.vercel.app',
        VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      },
    });

    expect(origins.has('https://deploy-abc.vercel.app')).toBe(false);
    expect(origins.has('https://feature.example.vercel.app')).toBe(false);
    expect(origins.has('https://production.example.com')).toBe(false);
  });
});

describe('evaluateBrowserWriteAttestation', () => {
  it('allows same-origin browser-shaped writes with or without Sec-Fetch-Site', () => {
    expect(evaluateBrowserWriteAttestation(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
    })).ok).toBe(true);

    expect(evaluateBrowserWriteAttestation(writeRequest({
      Origin: 'https://example.test',
    })).ok).toBe(true);
  });

  it('allows configured extra origins for dual-host deployments', () => {
    const request = writeRequest({ Origin: 'https://daoyuan.mayuworld.com' });
    expect(evaluateBrowserWriteAttestation(request, {
      env: {
        NEXT_PUBLIC_SITE_URL: 'https://daoyuan.mayuworld.com',
      },
    })).toEqual({ ok: true });
  });

});
