import { describe, expect, it } from 'vitest';
import { WorkshopImageError, WorkshopWebpProfileError } from '@daoyuan/domain/assets';
import { WorkshopBlobProtocolError } from '@daoyuan/blob/workshop/server/errors';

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
        message: expect.any(String),
      },
    });
  });

  it('projects only a validated normalization phase into structured logs', async () => {
    const response = projectWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'private provider detail',
      {
        cause: new Error('private provider cause'),
        phase: 'main_transform',
      },
    ));

    expect(response.status).toBe(422);
    expect(response.errorProjection).toEqual({
      kind: 'WorkshopImageError',
      code: 'NORMALIZATION_FAILED',
      phase: 'main_transform',
    });
    await expect(response.response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NORMALIZATION_FAILED',
        message: expect.any(String),
      },
    });

    const invalidPhase = projectWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'private provider detail',
      {
        phase: 'private/provider/path',
        reason: 'private/provider/reason',
      } as never,
    ));
    expect(invalidPhase.errorProjection).toEqual({
      kind: 'WorkshopImageError',
      code: 'NORMALIZATION_FAILED',
    });
  });

  it('projects the broken WebP invariant and its chunk inventory into structured logs', () => {
    const outcome = projectWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_FAILED',
      'private provider detail',
      {
        cause: new WorkshopWebpProfileError('metadata', ['VP8X', 'ICCP', 'VP8L']),
        phase: 'main_output_validation',
      },
    ));

    expect(outcome.status).toBe(422);
    expect(outcome.errorProjection).toEqual({
      kind: 'WorkshopImageError',
      code: 'NORMALIZATION_FAILED',
      phase: 'main_output_validation',
      cause: {
        kind: 'WorkshopWebpProfileError',
        reason: 'metadata',
        counters: { VP8X: 1, ICCP: 1, VP8L: 1 },
      },
    });
  });

  it('returns provider unavailability as a committed upload failure', async () => {
    const outcome = projectWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_PROVIDER_UNAVAILABLE',
      'private provider detail',
      {
        cause: new Error('private provider cause'),
        phase: 'main_transform',
        reason: 'provider_usage_limit',
      },
    ));

    expect(outcome.status).toBe(503);
    expect(outcome.errorProjection).toEqual({
      kind: 'WorkshopImageError',
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      phase: 'main_transform',
      reason: 'provider_usage_limit',
    });
    await expect(outcome.response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
        message: expect.any(String),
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
