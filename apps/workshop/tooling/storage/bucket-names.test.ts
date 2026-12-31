import { describe, expect, it } from 'vitest';

import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';

import { WORKSHOP_BUCKET_NAMES } from './bucket-names';

describe('Workshop bucket names', () => {
  it.each(['preview', 'production'] as const)('sets %s bucket policies on the buckets the runtime signs and reads', (target) => {
    const runtime = resolveWorkshopR2RuntimeConfig({
      DAOYUAN_ENVIRONMENT: target,
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://objects.example',
      DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'test-access-key-id',
      DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'test-secret-access-key',
    });
    expect(WORKSHOP_BUCKET_NAMES.public[target]).toBe(runtime.publicBucketName);
    expect(WORKSHOP_BUCKET_NAMES.private[target]).toBe(runtime.privateBucketName);
  });
});
