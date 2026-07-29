import { describe, expect, it } from 'vitest';
import {
  ApplauseConfigError,
  getApplauseSourceIdentifier,
  normalizeTrustedClientIp,
  readTrustedClientIpHeader,
  readApplauseRuntimeConfig,
} from './config';

const SECRET = Buffer.alloc(32, 7).toString('base64');

describe('applause runtime config and source identity', () => {
  it.each(['production', 'preview', 'development'] as const)('accepts explicit %s environment', (environment) => {
    expect(readApplauseRuntimeConfig({
      DAOYUAN_ENVIRONMENT: environment,
      KV_REST_API_URL: 'https://example.upstash.io',
      KV_REST_API_TOKEN: 'token',
      APPLAUSE_IP_HMAC_SECRET: SECRET,
    }).environment).toBe(environment);
  });

  it.each([undefined, '', 'test', 'Production'])('fails closed for environment %s', (environment) => {
    expect(() => readApplauseRuntimeConfig({
      VERCEL_ENV: environment,
      NODE_ENV: 'production',
      KV_REST_API_URL: 'https://example.upstash.io',
      KV_REST_API_TOKEN: 'token',
      APPLAUSE_IP_HMAC_SECRET: SECRET,
    })).toThrow(ApplauseConfigError);
  });

  it.each([
    undefined,
    '',
    Buffer.alloc(31).toString('base64'),
    'not-base64',
    Buffer.alloc(32).toString('base64url'),
  ])('rejects missing or invalid HMAC secret', (secret) => {
    expect(() => readApplauseRuntimeConfig({
      VERCEL_ENV: 'development',
      KV_REST_API_URL: 'https://example.upstash.io',
      KV_REST_API_TOKEN: 'token',
      APPLAUSE_IP_HMAC_SECRET: secret,
    })).toThrow(ApplauseConfigError);
  });

  it('canonicalizes equivalent IPv6 forms before HMAC', () => {
    expect(normalizeTrustedClientIp(' 2001:db8::1 ')).toBe('2001:db8:0:0:0:0:0:1');
    const secret = Buffer.alloc(32, 3);
    expect(getApplauseSourceIdentifier('2001:db8::1', secret)).toEqual(
      getApplauseSourceIdentifier('2001:0db8:0:0:0:0:0:1', secret),
    );
  });

  it.each([
    null,
    '',
    '1.2.3.4, 5.6.7.8',
    '1.2.3.4:80',
    '[2001:db8::1]',
    'fe80::1%en0',
    '127.1',
    '192.168.001.001',
    'not-an-ip',
  ])('places invalid trusted header %s in the shared unknown bucket', (value) => {
    expect(getApplauseSourceIdentifier(value, Buffer.alloc(32))).toEqual({
      identifier: 'unknown',
      unknown: true,
    });
  });

  it('trusts only the provider-owned client IP header for each runtime', () => {
    const request = new Request('https://daoyuan.example', {
      headers: {
        'CF-Connecting-IP': '192.0.2.1',
        'X-Vercel-Forwarded-For': '198.51.100.1',
      },
    });

    expect(readTrustedClientIpHeader(request, {
      DAOYUAN_ENVIRONMENT: 'preview',
    })).toBe('192.0.2.1');
    expect(readTrustedClientIpHeader(request, {
      VERCEL_ENV: 'preview',
    })).toBe('198.51.100.1');
  });
});
