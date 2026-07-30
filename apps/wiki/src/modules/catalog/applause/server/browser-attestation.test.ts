import { describe, expect, it } from 'vitest';
import {
  evaluateApplauseWriteBrowserAttestation,
  getApplauseWriteAllowedOrigins,
  parseApplauseOriginHeader,
} from './browser-attestation';

const WRITE_URL = 'https://example.test/api/v1/characters/applause';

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

describe('parseApplauseOriginHeader', () => {
  it('accepts bare browser origins', () => {
    expect(parseApplauseOriginHeader('https://example.test')).toBe('https://example.test');
    expect(parseApplauseOriginHeader('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
  });

  it('rejects missing, opaque, pathful, and invalid values', () => {
    expect(parseApplauseOriginHeader(null)).toBeNull();
    expect(parseApplauseOriginHeader('')).toBeNull();
    expect(parseApplauseOriginHeader('null')).toBeNull();
    expect(parseApplauseOriginHeader('https://example.test/path')).toBeNull();
    expect(parseApplauseOriginHeader('https://example.test?x=1')).toBeNull();
    expect(parseApplauseOriginHeader('not-a-url')).toBeNull();
  });
});

describe('getApplauseWriteAllowedOrigins', () => {
  it('includes the request self-origin and configured extras', () => {
    const request = writeRequest();
    const origins = getApplauseWriteAllowedOrigins(request, {
      NEXT_PUBLIC_SITE_URL: 'https://daoyuan.mayuworld.com',
      NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://daoyuan.mayuworld.com',
      NEXT_PUBLIC_LEGACY_ORIGINS: 'https://daoyuan.vercel.app',
      APPLAUSE_ALLOWED_ORIGINS: 'https://extra.example, https://also.example/path',
    });
    expect(origins.has('https://example.test')).toBe(true);
    expect(origins.has('https://daoyuan.mayuworld.com')).toBe(true);
    expect(origins.has('https://daoyuan.vercel.app')).toBe(true);
    expect(origins.has('https://extra.example')).toBe(true);
    expect(origins.has('https://also.example')).toBe(true);
  });

  it('never imports Vercel deployment origins in the Cloudflare provider runtime', () => {
    const origins = getApplauseWriteAllowedOrigins(writeRequest(), {
      VERCEL_URL: 'deploy-abc.vercel.app',
      VERCEL_BRANCH_URL: 'feature.example.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
    });

    expect(origins.has('https://deploy-abc.vercel.app')).toBe(false);
    expect(origins.has('https://feature.example.vercel.app')).toBe(false);
    expect(origins.has('https://production.example.com')).toBe(false);
  });
});

describe('evaluateApplauseWriteBrowserAttestation', () => {
  it('allows same-origin browser-shaped writes with or without Sec-Fetch-Site', () => {
    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
    })).ok).toBe(true);

    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://example.test',
    })).ok).toBe(true);
  });

  it('allows configured extra origins for dual-host deployments', () => {
    const request = writeRequest({ Origin: 'https://daoyuan.mayuworld.com' });
    expect(evaluateApplauseWriteBrowserAttestation(request, {
      NEXT_PUBLIC_SITE_URL: 'https://daoyuan.mayuworld.com',
    })).toEqual({ ok: true });
  });

  it('rejects missing Origin before Redis work would run', () => {
    expect(evaluateApplauseWriteBrowserAttestation(writeRequest())).toEqual({
      ok: false,
      reason: 'missing-origin',
    });
  });

  it('rejects foreign Origin and opaque null', () => {
    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://evil.example',
    }))).toEqual({ ok: false, reason: 'origin-not-allowed' });

    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'null',
    }))).toEqual({ ok: false, reason: 'invalid-origin' });
  });

  it('rejects non same-origin Sec-Fetch-Site while ignoring Referer', () => {
    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'cross-site',
      Referer: 'https://example.test/embed/v52/characters/x',
    }))).toEqual({ ok: false, reason: 'sec-fetch-site' });

    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-site',
    }))).toEqual({ ok: false, reason: 'sec-fetch-site' });

    // Embed no-referrer: missing Referer must not fail a valid Origin.
    expect(evaluateApplauseWriteBrowserAttestation(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
    })).ok).toBe(true);
  });
});
