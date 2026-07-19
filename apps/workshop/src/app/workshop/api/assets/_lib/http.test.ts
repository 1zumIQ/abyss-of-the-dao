import { describe, expect, it } from '@jest/globals';
import { z } from 'zod';

import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import {
  WORKSHOP_ASSET_JSON_MAX_BYTES,
  parseWorkshopAssetJson,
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
});
