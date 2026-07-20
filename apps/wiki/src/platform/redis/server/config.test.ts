import { describe, expect, it } from 'vitest';
import { readRedisRestConfig, RedisRestConfigError } from './config';

describe('Redis REST config', () => {
  it('reads the Vercel KV REST environment contract', () => {
    expect(readRedisRestConfig({
      KV_REST_API_URL: 'https://example.upstash.io/',
      KV_REST_API_TOKEN: 'token',
    })).toEqual({
      url: 'https://example.upstash.io',
      token: 'token',
    });
  });

  it.each([
    {},
    { KV_REST_API_URL: '', KV_REST_API_TOKEN: 'token' },
    { KV_REST_API_URL: 'http://example.test', KV_REST_API_TOKEN: 'token' },
    { KV_REST_API_URL: 'https://example.test?query=1', KV_REST_API_TOKEN: 'token' },
    { KV_REST_API_URL: 'https://example.test', KV_REST_API_TOKEN: '' },
    { KV_REST_API_URL: ' https://example.test', KV_REST_API_TOKEN: 'token' },
    { KV_REST_API_URL: 'https://example.test', KV_REST_API_TOKEN: ' token ' },
  ])('fails closed for invalid KV REST config %#', (env) => {
    expect(() => readRedisRestConfig(env)).toThrow(RedisRestConfigError);
  });

  it('does not accept the legacy Upstash variable names', () => {
    expect(() => readRedisRestConfig({
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    })).toThrow(RedisRestConfigError);
  });
});
