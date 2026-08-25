import { describe, expect, it } from 'vitest';
import { WorkshopImageError } from '@/modules/assets/domain';
import { WorkshopBlobProtocolError } from '@/platform/blob/server/errors';

import {
  projectWorkshopAssetError,
  workshopAssetHttpErrorSchemaV1,
} from './http';

describe('Workshop asset HTTP compatibility', () => {
  it('strips additive error fields and rejects future schema versions', () => {
    expect(workshopAssetHttpErrorSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        internalPathname: '/private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    });
    expect(workshopAssetHttpErrorSchemaV1.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });

  it('returns retryable HTTP capacity semantics without exposing permit details', async () => {
    const response = projectWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_CAPACITY_EXCEEDED',
      'internal slot detail',
    )).response;

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('1');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NORMALIZATION_CAPACITY_EXCEEDED',
        message: 'Image normalization is busy; retry shortly',
      },
    });
  });

  it('returns the generic 503 outcome for prototype-spoofing errors', async () => {
    const hostileErrors = [
      new Proxy({ boundary: 'request' }, {
        getPrototypeOf: () => WorkshopBlobProtocolError.prototype,
      }),
      new Proxy({}, {
        getPrototypeOf: () => {
          throw new Error('private prototype detail');
        },
      }),
    ];

    for (const hostile of hostileErrors) {
      const outcome = projectWorkshopAssetError(hostile);
      expect(outcome.status).toBe(503);
      expect(outcome.errorProjection).toEqual({ kind: 'UnknownFailure' });
      await expect(outcome.response.json()).resolves.toMatchObject({
        data: { code: 'SERVICE_UNAVAILABLE' },
      });
    }
  });
});
