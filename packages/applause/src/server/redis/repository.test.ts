import { describe, expect, it, vi } from 'vitest';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import {
  RedisApplauseRepository,
} from './repository';
import {
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplausePeriodField,
} from './storage-keys';
import type { RedisHashStore, RedisScriptExecutor, RedisScriptRunner } from '@daoyuan/redis/server';
import { APPLAUSE_QUOTA_SCRIPT_SOURCE } from './scripts/generated/script-sources';
import {
  encodeApplauseQuotaCommand,
  encodeApplauseWriteCommand,
} from './scripts/script-protocol';

describe('RedisApplauseRepository', () => {
  const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
  const resetAtMs = Date.parse('2026-07-10T16:00:00.000Z');
  const periods = getBeijingPeriods(new Date(nowMs));
  const account = 'account-hmac';
  const quota = (appliedDelta: number, characters: Array<{ characterId: number; appliedDelta: number }> = []) => ({
    appliedDelta, characters, redisNowMs: nowMs, resetAtMs,
  });
  const result = (data: unknown) => ({ schemaVersion: 1, data });

  function repository(
    redis: RedisHashStore,
    environment: 'production' | 'preview' | 'development' = 'development',
    execute: RedisScriptExecutor['execute'] = async () => {
      throw new Error('Unexpected applause write in read-only test');
    },
    quotaExecute: RedisScriptExecutor['execute'] = async () => {
      throw new Error('Unexpected applause quota read');
    },
  ) {
    const redisStore: RedisHashStore & RedisScriptRunner = {
      ...redis,
      createScript(source) {
        return source === APPLAUSE_QUOTA_SCRIPT_SOURCE
          ? { execute: quotaExecute }
          : { execute };
      },
    };
    return new RedisApplauseRepository(redisStore, {
      keyspace: createApplauseStorageKeyspace(environment),
    });
  }

  it.each([
    ['week', '2026-W28', 'w'],
    ['month', '2026-07', 'm'],
    ['year', '2026', 'y'],
  ] as const)('reads only the %s fields and treats an absent field as zero', async (period, id, prefix) => {
    const fields = [1, 2, 3].map((characterId) => `${prefix}:${id}:${characterId}`);
    const hmget = vi.fn(async () => ({ [fields[0]]: 12, [fields[2]]: '7' }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readPeriodRankings([1, 2, 3], period, id)).resolves.toEqual(new Map([
      [1, 12], [2, 0], [3, 7],
    ]));
    expect(hmget).toHaveBeenCalledWith('applause:v2:preview:counts', ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it.each(['weekly', 'full', 'write'] as const)('keeps workload counts and the original cause when the %s batch fails', async (operation) => {
    const cause = new Error('redis unavailable');
    const fail = async () => { throw cause; };
    const store = repository({
      hmget: fail,
    } as never, 'preview', fail);

    const result = operation === 'weekly' ? store.readPeriodRankings([1, 2], 'week', periods.week)
      : operation === 'full' ? store.readRankings([1, 2], periods)
        : store.apply([{ characterId: 1, delta: 2 }, { characterId: 2, delta: 1 }], periods, account);
    await expect(result).rejects.toMatchObject({
      message: 'Applause storage operation failed', cause,
      workload: operation === 'write' ? { characterCount: 2 }
        : { characterCount: 2, fieldCount: operation === 'weekly' ? 2 : 10 },
    });
  });

  it('reads all five counters for every ranked character atomically with one HMGET', async () => {
    const characterIds = [7, 62];
    const fields = characterIds.flatMap((characterId) => Object.values(getApplauseCountFields(characterId, periods)));
    const hmget = vi.fn(async () => Object.fromEntries(fields.map((field, index) => [field, index + 1])));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map([
      [7, { day: 1, week: 2, month: 3, year: 4, total: 5 }],
      [62, { day: 6, week: 7, month: 8, year: 9, total: 10 }],
    ]));
    expect(hmget).toHaveBeenCalledWith(
      createApplauseStorageKeyspace('development').counts,
      ...fields,
    );
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('fills every missing full-ranking field with zero in the same HMGET snapshot', async () => {
    const characterIds = [7, 62];
    const fields = characterIds.flatMap((characterId) => Object.values(getApplauseCountFields(characterId, periods)));
    const hmget = vi.fn(async () => ({
      [fields[1]]: '3',
      [fields[9]]: 4,
    }));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map([
      [7, { day: 0, week: 3, month: 0, year: 0, total: 0 }],
      [62, { day: 0, week: 0, month: 0, year: 0, total: 4 }],
    ]));
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads quota with one independent script and no count access', async () => {
    const hmget = vi.fn();
    const quotaExecute = vi.fn(async () => result({ kind: 'ok', quota: quota(27) }));
    const store = repository(
      { hmget } as never,
      'preview',
      undefined,
      quotaExecute,
    );

    await expect(store.readQuota('account-hmac')).resolves.toEqual({
      appliedDelta: 27,
      characters: [],
      redisNowMs: nowMs,
      resetAtMs,
    });
    expect(quotaExecute).toHaveBeenCalledWith([
      'applause:v2:preview:rl:account-day:v1:account-hmac',
    ], [encodeApplauseQuotaCommand()]);
    expect(hmget).not.toHaveBeenCalled();
  });

  it.each([
    { failure: 'transport', characterId: undefined, characterCount: 0 },
    { failure: 'decode', characterId: 7, characterCount: 1 },
  ] as const)('keeps quota request scale after a $failure failure', async ({ failure, characterId, characterCount }) => {
    const cause = new Error('quota read unavailable');
    const store = repository({} as never, 'preview', undefined, async () => {
      if (failure === 'transport') throw cause;
      return { invalid: true };
    });
    await expect(store.readQuota('account-hmac', characterId)).rejects.toMatchObject({
      workload: { characterCount },
      cause: failure === 'transport' ? cause : expect.any(Error),
    });
  });

  it('uses one atomic script execution for write admission and the complete count batch', async () => {
    const counts = [
      { day: 1, week: 2, month: 3, year: 4, total: 5 },
      { day: 11, week: 12, month: 13, year: 14, total: 15 },
    ];
    const execute = vi.fn(async () => result({
      kind: 'applied',
      quota: quota(3, [{ characterId: 7, appliedDelta: 2 }, { characterId: 3, appliedDelta: 1 }]),
      applied: [{ characterId: 7, counts: counts[0] }, { characterId: 3, counts: counts[1] }],
    }));
    const store = repository({} as never, 'production', execute);
    const increments = [
      { characterId: 7, delta: 2 },
      { characterId: 3, delta: 1 },
    ];

    await expect(store.apply(increments, periods, account)).resolves.toEqual({
      kind: 'applied',
      applied: [
        { characterId: 7, delta: 2, counts: { day: 1, week: 2, month: 3, year: 4, total: 5 } },
        { characterId: 3, delta: 1, counts: { day: 11, week: 12, month: 13, year: 14, total: 15 } },
      ],
      quota: {
        appliedDelta: 3,
        characters: [
          { characterId: 7, appliedDelta: 2 },
          { characterId: 3, appliedDelta: 1 },
        ],
        redisNowMs: nowMs,
        resetAtMs,
      },
    });
    expect(execute).toHaveBeenCalledWith(
      ['applause:v2:production:counts', 'applause:v2:production:rl:account-day:v1:account-hmac'],
      [encodeApplauseWriteCommand({ periods, increments })],
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('rechecks the budget in Redis on each request after a global denial', async () => {
    const denial = { kind: 'global-rate-limited', retryAfterMs: 10_000 };
    const execute = vi.fn(async () => result(denial));
    const store = repository({} as never, 'development', execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await expect(store.apply(increments, periods, account)).resolves.toEqual(denial);
    await expect(store.apply(increments, periods, 'other-account')).resolves.toEqual(denial);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('does not retry an uncertain write or block subsequent requests', async () => {
    const cause = new DOMException('deadline', 'TimeoutError');
    const execute = vi.fn().mockRejectedValueOnce(cause).mockResolvedValue(result({
      kind: 'quota-rate-limited', quota: quota(220, [{ characterId: 62, appliedDelta: 83 }]),
    }));
    const store = repository({} as never, 'development', execute);
    const increments = [{ characterId: 62, delta: 1 }];
    await expect(store.apply(increments, periods, account)).rejects.toMatchObject({
      reason: 'timeout', cause, workload: { characterCount: 1 },
    });
    expect(execute).toHaveBeenCalledOnce();
    await expect(store.apply(increments, periods, account)).resolves.toMatchObject({ kind: 'quota-rate-limited' });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each([
    [result({ kind: 'failure', reason: 'account-state-invalid' }), 'account-state-invalid'],
    [result({ kind: 'failure' }), 'reply-invalid'],
    ['OK', 'reply-invalid'],
  ])('names why the script did not answer: %s', async (reply, reason) => {
    const store = repository({} as never, 'development', vi.fn().mockResolvedValue(reply));
    await expect(store.apply([{ characterId: 62, delta: 1 }], periods, account)).rejects.toMatchObject({ reason });
  });

  it.each([[-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], ['01'], ['bad']])(
    'fails closed for invalid stored count %p',
    async (stored) => {
      const field = getApplausePeriodField(1, 'week', periods.week);
      const store = repository({
        hmget: async () => ({ [field]: stored }),
      } as never, 'preview');
      await expect(store.readPeriodRankings([1], 'week', periods.week))
        .rejects.toMatchObject({ reason: 'stored-count-invalid', cause: expect.any(Error) });
    },
  );

  it('fails the complete rankings snapshot when any stored dimension is invalid', async () => {
    const characterIds = [1, 2];
    const fields = characterIds.flatMap((characterId) => Object.values(getApplauseCountFields(characterId, periods)));
    const hmget = vi.fn(async () => Object.fromEntries(
      fields.map((field, index) => [field, index === 7 ? '-1' : index]),
    ));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods))
      .rejects.toMatchObject({ reason: 'stored-count-invalid', cause: expect.any(Error) });
    expect(hmget).toHaveBeenCalledTimes(1);
  });
});
