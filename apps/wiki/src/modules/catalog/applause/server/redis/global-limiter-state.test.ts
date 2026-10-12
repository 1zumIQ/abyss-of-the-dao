import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
  globalLimiterStateCodec,
} from './scripts/state-codecs';

describe('global limiter persistence schema', () => {
  it('normalizes the legacy field triple into the current envelope', () => {
    expect(globalLimiterStateCodec.decode([10, 20, 30])).toEqual({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 10, writes: 20, deltas: 30 },
    });
  });

  it('strips future additive fields and rejects unknown versions', () => {
    expect(globalLimiterStateCodec.decode({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 10, writes: 20, deltas: 30, future: true },
      future: true,
    })).toEqual({
      schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
      data: { bucket: 10, writes: 20, deltas: 30 },
    });
    expect(globalLimiterStateCodec.safeDecode({
      schemaVersion: 3,
      data: { bucket: 10, writes: 20, deltas: 30 },
    }).success).toBe(false);
  });
});
