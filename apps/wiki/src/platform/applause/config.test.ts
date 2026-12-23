import { describe, expect, it } from 'vitest';
import {
  ApplauseConfigError,
  readApplauseRankingEnvironment,
  readApplauseRuntimeConfig,
} from './config';
import { AuthConfigError } from '@/platform/auth/server/config';

describe('applause runtime config', () => {
  it.each(['production', 'preview', 'development'] as const)('accepts explicit %s environment', (environment) => {
    expect(readApplauseRankingEnvironment({
      DAOYUAN_ENVIRONMENT: environment,
    })).toBe(environment);
  });

  it.each([undefined, '', 'test', 'Production'])('fails closed for environment %s', (environment) => {
    expect(() => readApplauseRankingEnvironment({
      DAOYUAN_ENVIRONMENT: environment,
      NODE_ENV: 'production',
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
      DAOYUAN_ENVIRONMENT: 'development',
      CONSUMER_SUBJECT_HMAC_SECRET: secret,
    })).toThrow(AuthConfigError);
  });
});
