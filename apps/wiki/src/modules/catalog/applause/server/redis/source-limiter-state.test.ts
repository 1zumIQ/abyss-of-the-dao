import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
  sourceLimiterStateCodec,
} from './scripts/state-codecs';

describe('source limiter persistence schema', () => {
  const legacy = [
    1,
    10, 1, 9, 2,
    10, 3, 9, 4,
    20, 5, 19, 6,
    30, 7, 29, 8,
  ];

  it('normalizes the positional v1 state into the named current envelope', () => {
    expect(sourceLimiterStateCodec.decode(legacy)).toEqual({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        write10s: { currentBucket: 10, currentValue: 1, previousBucket: 9, previousValue: 2 },
        delta10s: { currentBucket: 10, currentValue: 3, previousBucket: 9, previousValue: 4 },
        delta10m: { currentBucket: 20, currentValue: 5, previousBucket: 19, previousValue: 6 },
        delta24h: { currentBucket: 30, currentValue: 7, previousBucket: 29, previousValue: 8 },
      },
    });
  });

  it('strips future additive fields from the canonical current state', () => {
    const current = sourceLimiterStateCodec.decode({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        ...sourceLimiterStateCodec.decode(legacy).data,
        futureWindow: {},
      },
      futureEnvelopeField: true,
    });
    expect(current).toEqual(sourceLimiterStateCodec.decode(legacy));
  });

  it('rejects malformed legacy and unknown future versions', () => {
    expect(sourceLimiterStateCodec.safeDecode([...legacy.slice(0, -1)]).success).toBe(false);
    expect(sourceLimiterStateCodec.safeDecode({
      schemaVersion: 3,
      data: sourceLimiterStateCodec.decode(legacy).data,
    }).success).toBe(false);
  });
});
