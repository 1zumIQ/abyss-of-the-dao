import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_MAX_BATCH_CHARACTERS,
  APPLAUSE_MAX_BATCH_DELTA,
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import {
  applauseQuotaResultSchema,
  applauseWriteCommandSchema,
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

    expect(applauseWriteCommandSchema.parse(JSON.parse(encoded))).toMatchObject({
      schemaVersion: 1,
      data: { increments: [{ characterId: 7, delta: 2 }] },
    });
  });

  it('bounds the write command by the domain batch caps', () => {
    const periods = getBeijingPeriods(new Date(now));
    const increments = (count: number, delta: number) => Array.from(
      { length: count },
      (_, index) => ({ characterId: index + 1, delta }),
    );

    expect(() => encodeApplauseWriteCommand({ periods, increments: increments(APPLAUSE_MAX_BATCH_CHARACTERS, 1) }))
      .not.toThrow();
    expect(() => encodeApplauseWriteCommand({ periods, increments: increments(APPLAUSE_MAX_BATCH_CHARACTERS + 1, 1) }))
      .toThrow();
    expect(() => encodeApplauseWriteCommand({ periods, increments: increments(1, APPLAUSE_MAX_BATCH_DELTA) }))
      .not.toThrow();
    expect(() => encodeApplauseWriteCommand({ periods, increments: increments(1, APPLAUSE_MAX_BATCH_DELTA + 1) }))
      .toThrow();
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
