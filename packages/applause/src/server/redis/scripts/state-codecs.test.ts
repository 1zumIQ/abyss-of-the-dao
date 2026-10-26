import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes, safeDecodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
  APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
  globalLimiterStateCodec,
  sourceLimiterStateCodec,
} from './state-codecs';

describe('applause limiter state codecs', () => {
  it('decodes the shipped legacy positional bytes and the current envelopes as frozen literals', () => {
    // Frozen bytes of the pre-envelope Redis writers and the v2 envelope writers.
    const frozenGlobalLimiterTupleV1Bytes = '[100,2,5]';
    const frozenGlobalLimiterEnvelopeV2Json =
      '{"schemaVersion":2,"data":{"bucket":100,"writes":2,"deltas":5}}';
    const frozenSourceLimiterArrayV1Bytes =
      '[1,100,1,90,0,100,2,80,0,100,3,70,0,100,4,60,0]';
    const frozenSourceLimiterEnvelopeV2Json =
      '{"schemaVersion":2,"data":{"write10s":{"currentBucket":100,"currentValue":1,"previousBucket":90,"previousValue":0},"delta10s":{"currentBucket":100,"currentValue":2,"previousBucket":80,"previousValue":0},"delta10m":{"currentBucket":100,"currentValue":3,"previousBucket":70,"previousValue":0},"delta24h":{"currentBucket":100,"currentValue":4,"previousBucket":60,"previousValue":0}}}';

    expect(decodeFrozenBytes(globalLimiterStateCodec, frozenGlobalLimiterTupleV1Bytes)).toEqual({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 100, writes: 2, deltas: 5 },
    });
    expect(decodeFrozenBytes(globalLimiterStateCodec, frozenGlobalLimiterEnvelopeV2Json)).toEqual({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 100, writes: 2, deltas: 5 },
    });

    expect(decodeFrozenBytes(sourceLimiterStateCodec, frozenSourceLimiterArrayV1Bytes)).toEqual({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        write10s: { currentBucket: 100, currentValue: 1, previousBucket: 90, previousValue: 0 },
        delta10s: { currentBucket: 100, currentValue: 2, previousBucket: 80, previousValue: 0 },
        delta10m: { currentBucket: 100, currentValue: 3, previousBucket: 70, previousValue: 0 },
        delta24h: { currentBucket: 100, currentValue: 4, previousBucket: 60, previousValue: 0 },
      },
    });
    expect(decodeFrozenBytes(sourceLimiterStateCodec, frozenSourceLimiterEnvelopeV2Json)).toEqual({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        write10s: { currentBucket: 100, currentValue: 1, previousBucket: 90, previousValue: 0 },
        delta10s: { currentBucket: 100, currentValue: 2, previousBucket: 80, previousValue: 0 },
        delta10m: { currentBucket: 100, currentValue: 3, previousBucket: 70, previousValue: 0 },
        delta24h: { currentBucket: 100, currentValue: 4, previousBucket: 60, previousValue: 0 },
      },
    });
  });

  it('preserves nonzero previous values in every legacy source window', () => {
    expect(decodeFrozenBytes(
      sourceLimiterStateCodec,
      '[1,10,1,9,2,10,3,9,4,20,5,19,6,30,7,29,8]',
    )).toEqual({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        write10s: { currentBucket: 10, currentValue: 1, previousBucket: 9, previousValue: 2 },
        delta10s: { currentBucket: 10, currentValue: 3, previousBucket: 9, previousValue: 4 },
        delta10m: { currentBucket: 20, currentValue: 5, previousBucket: 19, previousValue: 6 },
        delta24h: { currentBucket: 30, currentValue: 7, previousBucket: 29, previousValue: 8 },
      },
    });
  });

  it('strips additive fields from current envelopes', () => {
    expect(decodeFrozenBytes(
      globalLimiterStateCodec,
      '{"schemaVersion":2,"data":{"bucket":100,"writes":2,"deltas":5,"future":true},"future":true}',
    )).toEqual({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 100, writes: 2, deltas: 5 },
    });
    expect(decodeFrozenBytes(
      sourceLimiterStateCodec,
      '{"schemaVersion":2,"data":{"write10s":{"currentBucket":100,"currentValue":1,"previousBucket":90,"previousValue":0},"delta10s":{"currentBucket":100,"currentValue":2,"previousBucket":80,"previousValue":0},"delta10m":{"currentBucket":100,"currentValue":3,"previousBucket":70,"previousValue":0},"delta24h":{"currentBucket":100,"currentValue":4,"previousBucket":60,"previousValue":0},"futureWindow":{}},"future":true}',
    )).toEqual({
      schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
      data: {
        write10s: { currentBucket: 100, currentValue: 1, previousBucket: 90, previousValue: 0 },
        delta10s: { currentBucket: 100, currentValue: 2, previousBucket: 80, previousValue: 0 },
        delta10m: { currentBucket: 100, currentValue: 3, previousBucket: 70, previousValue: 0 },
        delta24h: { currentBucket: 100, currentValue: 4, previousBucket: 60, previousValue: 0 },
      },
    });
  });

  it('rejects unsupported future envelopes and malformed legacy shapes', () => {
    expect(safeDecodeFrozenBytes(
      globalLimiterStateCodec,
      '{"schemaVersion":3,"data":{"bucket":100,"writes":2,"deltas":5}}',
    ).success).toBe(false);
    expect(safeDecodeFrozenBytes(globalLimiterStateCodec, '[100,2]').success).toBe(false);
    expect(safeDecodeFrozenBytes(
      sourceLimiterStateCodec,
      '{"schemaVersion":3,"data":{"write10s":{"currentBucket":100,"currentValue":1,"previousBucket":90,"previousValue":0},"delta10s":{"currentBucket":100,"currentValue":2,"previousBucket":80,"previousValue":0},"delta10m":{"currentBucket":100,"currentValue":3,"previousBucket":70,"previousValue":0},"delta24h":{"currentBucket":100,"currentValue":4,"previousBucket":60,"previousValue":0}}}',
    ).success).toBe(false);
    expect(
      safeDecodeFrozenBytes(sourceLimiterStateCodec, '[1,10,1,9,2,10,3,9,4,20,5,19,6,30,7,29]').success,
    ).toBe(false);
    expect(
      safeDecodeFrozenBytes(sourceLimiterStateCodec, '[2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]').success,
    ).toBe(false);
  });
});
