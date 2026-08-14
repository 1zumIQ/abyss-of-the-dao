import { describe, expect, it } from 'vitest';

import {
  resolveWorkshopR2RuntimeConfig,
  WorkshopR2ConfigurationError,
} from './r2-runtime-config';

const baseEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN:
    'https://workshop-objects.daoyuan.example',
  DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
  DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'r2-access-key-id',
  DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'r2-secret-access-key',
  DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY: 'h'.repeat(32),
});

describe('Workshop R2 runtime configuration', () => {
  it.each([
    ['development', 'daoyuan-workshop-preview'],
    ['preview', 'daoyuan-workshop-preview'],
    ['production', 'daoyuan-workshop'],
  ] as const)('maps %s to isolated R2 buckets', (environment, prefix) => {
    expect(resolveWorkshopR2RuntimeConfig({
      ...baseEnvironment,
      DAOYUAN_ENVIRONMENT: environment,
    })).toMatchObject({
      environment: environment === 'production' ? 'production' : 'preview',
      publicBucketName: `${prefix}-public`,
      privateBucketName: `${prefix}-private`,
    });
  });

  it('reads only the Cloudflare deployment identity', () => {
    expect(resolveWorkshopR2RuntimeConfig({
      ...baseEnvironment,
      DAOYUAN_ENVIRONMENT: 'production',
      VERCEL_ENV: 'preview',
    }).environment).toBe('production');
  });

  it('fails closed on an invalid Cloudflare deployment identity', () => {
    expect(() => resolveWorkshopR2RuntimeConfig({
      ...baseEnvironment,
      DAOYUAN_ENVIRONMENT: 'staging',
    })).toThrow(expect.objectContaining({
      variableName: 'DAOYUAN_ENVIRONMENT',
    }));
    expect(() => resolveWorkshopR2RuntimeConfig({
      ...baseEnvironment,
      DAOYUAN_ENVIRONMENT: 'staging',
    })).toThrow(WorkshopR2ConfigurationError);
  });

  it('classifies a malformed public origin without leaking URL parser errors', () => {
    const resolve = () => resolveWorkshopR2RuntimeConfig({
      ...baseEnvironment,
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'invalid',
    });

    expect(resolve).toThrow(WorkshopR2ConfigurationError);
    expect(resolve).toThrow(expect.objectContaining({
      variableName: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
    }));
  });
});
