import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorResponse,
} from './contracts';
import {
  applauseHttpResponseSchema,
  applausePostRequestCodec,
  encodeApplauseErrorResponse,
  encodeApplausePostRequest,
} from './wire-codecs';

describe('applause versioned wire codecs', () => {
  it('normalizes legacy flat requests and writes only the current envelope', () => {
    const increments = [{ characterId: 2, delta: 3 }];

    expect(applausePostRequestCodec.decode({
      schemaVersion: 1,
      increments: [{ ...increments[0], futureIncrementField: true }],
      futureLegacyField: true,
    })).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { increments },
    });
    expect(encodeApplausePostRequest({ increments })).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { increments },
    });
  });

  it('strips additive current fields and rejects unsupported versions', () => {
    expect(applausePostRequestCodec.decode({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        increments: [{ characterId: 2, delta: 3, futureIncrementField: true }],
        futureDataField: true,
      },
      futureEnvelopeField: true,
    })).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { increments: [{ characterId: 2, delta: 3 }] },
    });
    expect(applausePostRequestCodec.safeDecode({
      schemaVersion: 4,
      data: { increments: [] },
    }).success).toBe(false);
  });

  it('encodes error bodies behind the same envelope boundary', () => {
    const response: ApplauseErrorResponse = {
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      error: {
        code: 'RATE_LIMITED',
        message: '请求过于频繁',
        retryAfterSeconds: 10,
      },
    };

    expect(encodeApplauseErrorResponse(response)).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { error: response.error },
    });
    expect(applauseHttpResponseSchema.safeParse(encodeApplauseErrorResponse(response)).success).toBe(true);
    expect(applauseHttpResponseSchema.safeParse(response).success).toBe(false);
  });
});
