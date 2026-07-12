import { createHmac } from 'node:crypto';
import {
  ApplauseConfigError,
  getApplauseFingerprintIdentifier,
  getApplauseSourceIdentifier,
  normalizeTrustedVercelJa4,
  normalizeTrustedVercelIp,
  readApplauseRuntimeConfig,
} from './config';

const SECRET = Buffer.alloc(32, 7).toString('base64');

describe('applause runtime config and source identity', () => {
  it.each(['production', 'preview', 'development'] as const)('accepts explicit %s environment', (environment) => {
    expect(readApplauseRuntimeConfig({
      VERCEL_ENV: environment,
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
    expect(normalizeTrustedVercelIp(' 2001:db8::1 ')).toBe('2001:db8:0:0:0:0:0:1');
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

  it('derives a domain-separated fingerprint from canonical IP and opaque JA4', () => {
    const secret = Buffer.alloc(32, 5);
    const message = 'applause-browser-fingerprint:v1\u000020:2001:db8:0:0:0:0:0:1\u000021:t13d1516h2_8daaf61527';
    const expected = createHmac('sha256', secret).update(message, 'ascii').digest('hex');
    expect(getApplauseFingerprintIdentifier(
      '2001:0db8::1',
      't13d1516h2_8daaf61527',
      secret,
    )).toEqual({ identifier: expected, unknown: false });
    expect(expected).not.toBe(getApplauseSourceIdentifier('2001:db8::1', secret).identifier);
  });

  it.each([
    [null, null],
    ['', null],
    [' value ', null],
    ['UPPERCASE', null],
    ['a,b', null],
    ['valid_ja4', 'valid_ja4'],
  ])('normalizes JA4 %p to %p', (raw, expected) => {
    expect(normalizeTrustedVercelJa4(raw)).toBe(expected);
  });

  it('shares one unknown-ja4 bucket per canonical IP and ignores JA4 when IP is invalid', () => {
    const secret = Buffer.alloc(32, 9);
    expect(getApplauseFingerprintIdentifier('203.0.113.7', null, secret)).toEqual(
      getApplauseFingerprintIdentifier('203.0.113.7', 'INVALID', secret),
    );
    expect(getApplauseFingerprintIdentifier(null, 'valid_ja4', secret)).toEqual({
      identifier: 'unknown',
      unknown: true,
    });
  });
});
