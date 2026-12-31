import { describe, expect, it } from 'vitest';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import {
  applauseQuotaResultSchema,
  decodeApplauseQuotaResult,
  decodeApplauseWriteResult,
  encodeApplauseQuotaCommand,
  encodeApplauseWriteCommand,
} from './scripts/script-protocol';

describe('applause Redis script protocol', () => {
  const now = Date.parse('2026-07-10T12:00:00.000Z');
  const resetAt = Date.parse('2026-07-10T16:00:00.000Z');

  it('encodes one named write-command envelope', () => {
    const encoded = encodeApplauseWriteCommand({
      periods: getBeijingPeriods(new Date(now)),
      increments: [{ characterId: 7, delta: 2 }],
    });

    expect(encoded).toBe('{"schemaVersion":1,"data":{'
      + '"periods":{"day":"2026-07-10","week":"2026-W28","month":"2026-07","year":"2026"},'
      + '"increments":[{"characterId":7,"delta":2}]}}');
  });

  it('encodes an empty quota command as an extensible envelope', () => {
    expect(JSON.parse(encodeApplauseQuotaCommand())).toEqual({
      schemaVersion: 1,
      data: {},
    });
  });

  it('strips additive fields from named script results', () => {
    const result = applauseQuotaResultSchema.parse({
      schemaVersion: 1,
      futureRoot: true,
      data: {
        kind: 'ok',
        futureData: true,
        quota: {
          appliedDelta: 1,
          characters: [],
          redisNowMs: now,
          resetAtMs: resetAt,
          futureQuota: true,
        },
      },
    });

    expect(result).toEqual({
      schemaVersion: 1,
      data: {
        kind: 'ok',
        quota: { appliedDelta: 1, characters: [], redisNowMs: now, resetAtMs: resetAt },
      },
    });
  });

  it('rejects positional results from either bundled script', () => {
    expect(() => decodeApplauseWriteResult([1, 2, now, resetAt], [])).toThrow();
    expect(() => decodeApplauseQuotaResult([1, 2, now, resetAt])).toThrow();
  });

  it('rejects future and command-mismatched result envelopes', () => {
    expect(() => decodeApplauseQuotaResult({
      schemaVersion: 2,
      data: { kind: 'failure', reason: 'command-invalid' },
    })).toThrow();
    expect(() => decodeApplauseQuotaResult({
      schemaVersion: 1,
      data: {
        kind: 'ok',
        quota: {
          appliedDelta: 1,
          characters: [{ characterId: 8, appliedDelta: 1 }],
          redisNowMs: now,
          resetAtMs: resetAt,
        },
      },
    }, [7])).toThrow('quota characterIds do not match the command');
  });
});
