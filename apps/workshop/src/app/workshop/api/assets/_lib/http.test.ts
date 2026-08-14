import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';
import { WorkshopImageError } from '@/modules/assets/domain';
import { WorkshopBlobProtocolError } from '@/platform/blob/server/errors';

import {
  WORKSHOP_ASSET_JSON_MAX_BYTES,
  mapWorkshopAssetError,
  parseWorkshopAssetJson,
  projectWorkshopAssetError,
  workshopAssetHttpErrorSchemaV1,
} from './http';

describe('Workshop asset HTTP compatibility', () => {
  it('keeps the existing asset parser contract on the shared bounded JSON utility', async () => {
    expect(WORKSHOP_ASSET_JSON_MAX_BYTES).toBe(WORKSHOP_API_JSON_MAX_BYTES);
    const request = new Request('https://daoyuan.example/workshop/api/assets/upload-intents', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{}',
    });

    await expect(parseWorkshopAssetJson(
      request,
      z.strictObject({ schemaVersion: z.literal(1) }),
    )).resolves.toEqual({
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
  });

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
    const response = mapWorkshopAssetError(new WorkshopImageError(
      'NORMALIZATION_CAPACITY_EXCEEDED',
      'internal slot detail',
    ));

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
