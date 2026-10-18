import { describe, expect, it } from 'vitest';
import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';
import {
  applauseQuotaResultSchema,
  applauseWriteCommandSchema,
  applauseWriteResultSchema,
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
      limits: { write10s: 24, delta10s: 300, delta10m: 3_000, delta24h: 20_000 },
      periods: getBeijingPeriods(new Date(now)),
      increments: [{ characterId: 7, delta: 2 }],
    });

    expect(applauseWriteCommandSchema.parse(JSON.parse(encoded))).toMatchObject({
      schemaVersion: 1,
      data: { increments: [{ characterId: 7, delta: 2 }] },
    });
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

  it('rejects positional output as a current result', () => {
    expect(applauseWriteResultSchema.safeParse([1, 2, now, resetAt]).success).toBe(false);
  });

  it('normalizes legacy positional quota and write results through the Zod union decoder', () => {
    expect(decodeApplauseQuotaResult([1, 2, now, resetAt, 1], [7])).toEqual({
      kind: 'ok',
      quota: {
        appliedDelta: 2,
        characters: [{ characterId: 7, appliedDelta: 1 }],
        redisNowMs: now,
        resetAtMs: resetAt,
      },
    });

    expect(decodeApplauseWriteResult([
      1,
      2,
      now,
      resetAt,
      2,
      3,
      4,
      5,
      6,
      7,
    ], [7])).toEqual({
      kind: 'applied',
      quota: {
        appliedDelta: 2,
        characters: [{ characterId: 7, appliedDelta: 2 }],
        redisNowMs: now,
        resetAtMs: resetAt,
      },
      applied: [{
        characterId: 7,
        counts: { day: 3, week: 4, month: 5, year: 6, total: 7 },
      }],
    });
  });

  it('rejects future and command-mismatched result envelopes', () => {
    expect(() => decodeApplauseQuotaResult({
      schemaVersion: 2,
      data: { kind: 'failure' },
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
