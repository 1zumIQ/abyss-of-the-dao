import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorResponse,
} from './contracts';
import {
  applauseErrorResponseCodec,
  applauseHttpResponseSchema,
  applausePostRequestCodec,
  applausePostResponseCodec,
  applauseRankingResponseCodec,
  applauseWeeklyResponseCodec,
  encodeApplauseErrorResponse,
  encodeApplausePostRequest,
} from './wire-codecs';

describe('applause versioned wire codecs', () => {
  it('rejects retired flat requests and writes only the current envelope', () => {
    const increments = [{ characterId: 2, delta: 3 }];

    expect(applausePostRequestCodec.safeDecode({ schemaVersion: 1, increments }).success)
      .toBe(false);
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

  it('reads current v3 response bytes and rejects the retired flat v1 and featured v2 bytes', () => {
    // Frozen bytes of the retired flat v1 and featured v2 writers; responses are
    // current-only, so each fails closed and the caller refetches.
    expect(applauseWeeklyResponseCodec.safeDecodeJson('{"schemaVersion":1,"asOf":"2026-09-17","timezone":"Asia/Shanghai","periods":{"week":"2026-W38"},"characters":[{"characterId":2,"week":7}]}').success).toBe(false);
    expect(applauseWeeklyResponseCodec.safeDecodeJson('{"schemaVersion":2,"data":{"asOf":"2026-09-17","timezone":"Asia/Shanghai","periods":{"week":"2026-W38"},"characters":[{"characterId":2,"week":7}],"featuredTopByVersion":{"5.3.0":[{"characterId":2,"week":7}]}}}').success).toBe(false);
    expect(applauseRankingResponseCodec.safeDecodeJson('{"schemaVersion":1,"asOf":"2026-09-17","timezone":"Asia/Shanghai","periods":{"day":"2026-09-17","week":"2026-W38","month":"2026-09","year":"2026"},"characters":[{"characterId":2,"counts":{"day":1,"week":2,"month":3,"year":4,"total":5}}]}').success).toBe(false);
    expect(applausePostResponseCodec.safeDecodeJson('{"schemaVersion":1,"appliedAt":"2026-09-17T00:00:00Z","timezone":"Asia/Shanghai","periods":{"day":"2026-09-17","week":"2026-W38","month":"2026-09","year":"2026"},"applied":[{"characterId":2,"delta":3,"counts":{"day":1,"week":2,"month":3,"year":4,"total":5}}]}').success).toBe(false);
    expect(applauseErrorResponseCodec.safeDecodeJson('{"schemaVersion":1,"error":{"code":"RATE_LIMITED","message":"请求过于频繁","retryAfterSeconds":10}}').success).toBe(false);

    expect(decodeFrozenBytes(applauseWeeklyResponseCodec, '{"schemaVersion":3,"data":{"asOf":"2026-09-17","timezone":"Asia/Shanghai","periods":{"week":"2026-W38"},"characters":[{"characterId":2,"week":7}]}}')).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { asOf: '2026-09-17', timezone: 'Asia/Shanghai', periods: { week: '2026-W38' }, characters: [{ characterId: 2, week: 7 }] },
    });
    expect(decodeFrozenBytes(applauseRankingResponseCodec, '{"schemaVersion":3,"data":{"asOf":"2026-09-17","timezone":"Asia/Shanghai","periods":{"day":"2026-09-17","week":"2026-W38","month":"2026-09","year":"2026"},"characters":[{"characterId":2,"counts":{"day":1,"week":2,"month":3,"year":4,"total":5}}]}}')).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { asOf: '2026-09-17', timezone: 'Asia/Shanghai', periods: { day: '2026-09-17', week: '2026-W38', month: '2026-09', year: '2026' }, characters: [{ characterId: 2, counts: { day: 1, week: 2, month: 3, year: 4, total: 5 } }] },
    });
    expect(decodeFrozenBytes(applausePostResponseCodec, '{"schemaVersion":3,"data":{"appliedAt":"2026-09-17T00:00:00Z","timezone":"Asia/Shanghai","periods":{"day":"2026-09-17","week":"2026-W38","month":"2026-09","year":"2026"},"applied":[{"characterId":2,"delta":3,"counts":{"day":1,"week":2,"month":3,"year":4,"total":5}}]}}')).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { appliedAt: '2026-09-17T00:00:00Z', timezone: 'Asia/Shanghai', periods: { day: '2026-09-17', week: '2026-W38', month: '2026-09', year: '2026' }, applied: [{ characterId: 2, delta: 3, counts: { day: 1, week: 2, month: 3, year: 4, total: 5 } }] },
    });
    expect(decodeFrozenBytes(applauseErrorResponseCodec, '{"schemaVersion":3,"data":{"error":{"code":"RATE_LIMITED","message":"请求过于频繁","retryAfterSeconds":10}}}')).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { error: { code: 'RATE_LIMITED', message: '请求过于频繁', retryAfterSeconds: 10 } },
    });
  });
});
