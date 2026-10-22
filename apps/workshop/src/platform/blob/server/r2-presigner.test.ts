import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkshopR2Presigner } from './r2-presigner';
import { resolveWorkshopR2RuntimeConfig } from './r2-runtime-config';

const accountId = 'c'.repeat(32);
const secretAccessKey = 'presigner-test-secret-key';
const pathname =
  'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.3/artifact.dymod';
const now = Date.parse('2026-07-24T12:00:00.000Z');
// Fake credentials only: AWS SigV4 query signing runs locally, without network I/O.
const config = resolveWorkshopR2RuntimeConfig({
  DAOYUAN_ENVIRONMENT: 'production',
  DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example',
  DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: accountId,
  DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'presigner-test-access-key',
  DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: secretAccessKey,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('R2 GET presigner', () => {
  it('signs one GET for the exact private object with the requested expiry', async () => {
    const request = await createWorkshopR2Presigner(config).signGet(pathname, now + 300_000);
    const url = new URL(request.url);

    expect(request.method).toBe('GET');
    expect(url.origin).toBe(`https://${accountId}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe(`/daoyuan-workshop-private/${pathname}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/u);
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/\/auto\/s3\/aws4_request$/u);
    expect(request.url).not.toContain(secretAccessKey);
  });

  it.each([
    ['the current time', now],
    ['a past time', now - 1],
    ['more than one hour ahead', now + 3_600_001],
    ['a non-integer time', now + 0.5],
  ])('rejects an expiry at %s', async (_label, validUntilMs) => {
    await expect(createWorkshopR2Presigner(config).signGet(pathname, validUntilMs))
      .rejects.toThrow('R2 capability expiry is invalid');
  });
});
