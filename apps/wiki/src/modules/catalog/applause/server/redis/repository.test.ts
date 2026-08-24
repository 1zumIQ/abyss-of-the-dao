import { describe, expect, it, vi } from 'vitest';
import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';
import {
  ApplauseStorageError,
  RedisApplauseRepository,
} from './repository';
import {
  APPLAUSE_GLOBAL_LIMIT_FIELDS,
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplauseWeekField,
  getApplauseWriteKeysFor,
} from './storage-keys';
import {
  slidingAllowsAt as modelSlidingAllowsAt,
  slidingRetryAtMs as modelSlidingRetryAtMs,
} from './scripts/write-admission-model';
import { APPLAUSE_WRITE_SCRIPT } from './scripts/write';
import type {
  RedisHashStore,
  RedisScriptExecutor,
  RedisScriptRunner,
} from '@/platform/redis/server';
import { APPLAUSE_QUOTA_SCRIPT } from './scripts/quota';
import {
  encodeApplauseQuotaCommand,
  encodeApplauseWriteCommand,
} from './scripts/script-protocol';

/** Thin adapter over the single TS sliding oracle in write-admission-model. */
type SlidingWindowScenario = {
  current: number;
  previous: number;
  nowMs: number;
  windowMs: number;
  increment: number;
  limit: number;
};

function slidingRetryAtMs(scenario: SlidingWindowScenario): number {
  const retryAt = modelSlidingRetryAtMs({
    currentValue: scenario.current,
    previousValue: scenario.previous,
    nowMs: scenario.nowMs,
    windowMs: scenario.windowMs,
    increment: scenario.increment,
    limit: scenario.limit,
  });
  if (retryAt === undefined) throw new Error('Increment exceeds the sliding-window limit');
  return retryAt;
}

function slidingAllowsAt(scenario: SlidingWindowScenario, atMs: number): boolean {
  return modelSlidingAllowsAt({
    currentValue: scenario.current,
    previousValue: scenario.previous,
    nowMs: scenario.nowMs,
    atMs,
    windowMs: scenario.windowMs,
    increment: scenario.increment,
    limit: scenario.limit,
  });
}

describe('RedisApplauseRepository', () => {
  const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
  const resetAtMs = Date.parse('2026-07-10T16:00:00.000Z');
  const periods = getBeijingPeriods(new Date(nowMs));
  const context = {
    sourceIdentifier: 'source-hmac',
    sourceUnknown: false,
    accountIdentifier: 'account-hmac',
  };

  function repository(
    redis: RedisHashStore,
    environment: 'production' | 'preview' | 'development' = 'development',
    monotonicNow: () => number = () => 0,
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
        return source === APPLAUSE_QUOTA_SCRIPT
          ? { execute: quotaExecute }
          : { execute };
      },
    };
    return new RedisApplauseRepository(redisStore, {
      keyspace: createApplauseStorageKeyspace(environment),
      monotonicNow,
    });
  }

  it('reads every bulk week count with one HMGET and fills missing fields with zero', async () => {
    const fields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const hmget = vi.fn(async () => ({ [fields[0]]: 12, [fields[2]]: '7' }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readWeeklyRankings([1, 2, 3], periods.week)).resolves.toEqual(new Map([
      [1, 12], [2, 0], [3, 7],
    ]));
    expect(hmget).toHaveBeenCalledWith('applause:v2:preview:counts', ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads current and previous week counters in one HMGET while preserving missing fields', async () => {
    const currentFields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const previousWeek = '2026-W27';
    const previousFields = [1, 2, 3].map((id) => getApplauseWeekField(id, previousWeek));
    const hmget = vi.fn(async () => ({
      [currentFields[0]]: 12,
      [currentFields[2]]: '7',
      [previousFields[0]]: 4,
      [previousFields[2]]: '6',
    }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readWeeklyRankingPair([1, 2, 3], periods.week, previousWeek)).resolves.toEqual({
      current: new Map([[1, 12], [2, 0], [3, 7]]),
      previous: new Map([[1, 4], [2, 0], [3, 6]]),
    });
    expect(hmget).toHaveBeenCalledWith(
      'applause:v2:preview:counts',
      ...currentFields,
      ...previousFields,
    );
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('keeps current rankings available when historical fields are corrupt', async () => {
    const currentField = getApplauseWeekField(1, periods.week);
    const previousWeek = '2026-W27';
    const previousField = getApplauseWeekField(1, previousWeek);
    const hmget = vi.fn(async () => ({
      [currentField]: 8,
      [previousField]: '-1',
    }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readWeeklyRankingPair([1], periods.week, previousWeek)).resolves.toEqual({
      current: new Map([[1, 8]]),
    });
  });

  it('fails the complete weekly read when the combined Redis command fails', async () => {
    const store = repository({
      hmget: async () => { throw new Error('redis unavailable'); },
    } as never, 'preview');

    await expect(store.readWeeklyRankingPair([1], periods.week, '2026-W27'))
      .rejects.toThrow('Applause storage operation failed');
  });

  it('reads all five counters for every ranked character atomically with one HMGET', async () => {
    const characterIds = [7, 62];
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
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
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
    const hmget = vi.fn(async () => ({
      [fields[1]]: '3',
      [fields[9]]: 4,
    }));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map([
      [7, { day: 0, week: 3, month: 0, year: 0, total: 0 }],
      [62, { day: 0, week: 0, month: 0, year: 0, total: 4 }],
    ]));
    expect(hmget).toHaveBeenCalledWith(
      createApplauseStorageKeyspace('development').counts,
      ...fields,
    );
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads quota with one independent script and no count access', async () => {
    const hmget = vi.fn();
    const quotaExecute = vi.fn(async () => [1, 27, nowMs, resetAtMs]);
    const store = repository(
      { hmget } as never,
      'preview',
      () => 0,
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

  it('uses one atomic script execution for write admission and the complete count batch', async () => {
    const execute = vi.fn(async () => [
      1, 3, nowMs, resetAtMs,
      2, 1,
      1, 2, 3, 4, 5,
      11, 12, 13, 14, 15,
    ]);
    const store = repository({} as never, 'production', () => 0, execute);
    const increments = [
      { characterId: 7, delta: 2 },
      { characterId: 3, delta: 1 },
    ];

    await expect(store.apply(increments, periods, context)).resolves.toEqual({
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
      getApplauseWriteKeysFor(
        createApplauseStorageKeyspace('production'),
        'source-hmac',
        'account-hmac',
      ),
      [encodeApplauseWriteCommand({
        limits: { write10s: 24, delta10s: 300, delta10m: 3_000, delta24h: 20_000 },
        periods,
        increments,
      })],
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('keeps account and character quota state in one account-day key', () => {
    expect(getApplauseWriteKeysFor(
      createApplauseStorageKeyspace('production'),
      'source-hmac',
      'account-hmac',
    )).toEqual([
      'applause:v2:production:counts',
      'applause:v2:production:rl:source:source-hmac',
      'applause:v2:production:rl:account-day:v1:account-hmac',
    ]);
    expect(Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS)).toEqual([
      '_:rl:global:v2:state',
      '_:rl:global:v1:bucket',
      '_:rl:global:v1:writes',
      '_:rl:global:v1:deltas',
    ]);
    expect(Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS).every((field) => field.startsWith('_:')))
      .toBe(true);
  });

  it('uses stricter source thresholds for the shared unknown bucket', async () => {
    const execute = vi.fn(async () => [1, 1, nowMs, resetAtMs, 1, 1, 2, 3, 4, 5]);
    const store = repository({} as never, 'preview', () => 0, execute);

    await store.apply([{ characterId: 62, delta: 1 }], periods, {
      sourceIdentifier: 'unknown', sourceUnknown: true, accountIdentifier: 'unknown',
    });

    const call = execute.mock.calls[0] as unknown[] | undefined;
    const command = JSON.parse(((call?.[1] as string[] | undefined)?.[0] ?? 'null')) as {
      data?: { limits?: unknown };
    };
    expect(command.data?.limits).toEqual({
      write10s: 12, delta10s: 200, delta10m: 1_000, delta24h: 5_000,
    });
  });

  it('maps source and global denials without touching the public response layer', async () => {
    const retryAfterMs = 10_000;
    const execute = vi.fn()
      .mockResolvedValueOnce([0, retryAfterMs])
      .mockResolvedValueOnce([2, retryAfterMs]);
    const store = repository({} as never, 'development', () => 0, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'source-rate-limited', retryAfterMs,
    });
    await expect(store.apply(increments, periods, {
      ...context,
      sourceIdentifier: 'another-source',
    })).resolves.toEqual({
      kind: 'global-rate-limited', retryAfterMs,
    });
  });

  it('rejects a recently denied source from the bounded instance cache without Redis', async () => {
    let nowMono = 0;
    const retryAfterMs = 10_000;
    const execute = vi.fn(async () => [0, retryAfterMs]);
    const store = repository({} as never, 'development', () => nowMono, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    nowMono = 1;
    await expect(store.apply(increments, periods, context))
      .resolves.toEqual({ kind: 'source-rate-limited', retryAfterMs: 9_999 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('returns complete requested character quota on every quota denial', async () => {
    let nowMono = 100;
    const execute = vi.fn(async () => [3, 210, nowMs, resetAtMs, 80]);
    const store = repository({} as never, 'development', () => nowMono, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'quota-rate-limited',
      quota: {
        appliedDelta: 210,
        characters: [{ characterId: 62, appliedDelta: 80 }],
        redisNowMs: nowMs,
        resetAtMs,
      },
    });
    nowMono = 2_100;
    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'quota-rate-limited',
      quota: {
        appliedDelta: 210,
        characters: [{ characterId: 62, appliedDelta: 80 }],
        redisNowMs: nowMs,
        resetAtMs,
      },
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a quota denial below both admission thresholds', [3, 199, nowMs, resetAtMs, 79]],
    ['a successful batch whose quota total is smaller than the batch', [
      1, 0, nowMs, resetAtMs, 1, 1, 1, 1, 1, 1,
    ]],
  ])('fails closed for %s', async (_caseName, result) => {
    const store = repository(
      {} as never,
      'development',
      () => 0,
      async () => result,
    );

    await expect(store.apply([{ characterId: 62, delta: 1 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
  });

  it('rejects a tripped global fuse from the instance cache without Redis', async () => {
    let nowMono = 0;
    const retryAfterMs = 10_000;
    const execute = vi.fn(async () => [2, retryAfterMs]);
    const store = repository({} as never, 'development', () => nowMono, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    nowMono = 1;
    await expect(store.apply(increments, periods, {
      ...context,
      sourceIdentifier: 'another-source',
    })).resolves.toEqual({ kind: 'global-rate-limited', retryAfterMs: 9_999 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('opens a failure circuit after repeated operational failures without logging raw upstream errors', async () => {
    let nowMono = 0;
    const error = new Error('secret upstream URL and response');
    const execute = vi.fn(async () => { throw error; });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = repository({} as never, 'development', () => nowMono, execute);

    // Default circuit opens after 3 failures in the rolling window.
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(execute).toHaveBeenCalledTimes(3);

    // Circuit is open: fail fast without another Redis call.
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(log).not.toHaveBeenCalled();

    nowMono = 30_000;
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(execute).toHaveBeenCalledTimes(4);
    log.mockRestore();
  });

  it('does not open the failure circuit for deterministic script FAILURE results', async () => {
    const execute = vi.fn(async () => [-1]);
    const store = repository({} as never, 'development', () => 0, execute);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(store.apply([{ characterId: 62, delta: 1 }], periods, context))
        .rejects.toMatchObject({ name: 'ApplauseStorageError', opensCircuit: false });
    }
    expect(execute).toHaveBeenCalledTimes(5);
  });

  it('does not open the failure circuit for deterministic corrupt ranking fields', async () => {
    const field = getApplauseWeekField(1, periods.week);
    const hmget = vi.fn(async () => ({ [field]: '-1' }));
    const store = repository({ hmget } as never, 'preview');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(store.readWeeklyRankings([1], periods.week))
        .rejects.toMatchObject({ name: 'ApplauseStorageError', opensCircuit: false });
    }
    // Circuit stays closed: every corrupt read still reaches Redis HMGET.
    expect(hmget).toHaveBeenCalledTimes(5);
  });

  it.each([[-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], ['01'], ['bad']])(
    'fails closed for invalid stored count %p',
    async (stored) => {
      const field = getApplauseWeekField(1, periods.week);
      const store = repository({
        hmget: async () => ({ [field]: stored }),
      } as never, 'preview');
      await expect(store.readWeeklyRankings([1], periods.week))
        .rejects.toBeInstanceOf(ApplauseStorageError);
    },
  );

  it('fails the complete rankings snapshot when any stored dimension is invalid', async () => {
    const characterIds = [1, 2];
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
    const hmget = vi.fn(async () => Object.fromEntries(
      fields.map((field, index) => [field, index === 7 ? '-1' : index]),
    ));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('packs counters into one hash and leaves no post-write fallible command', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toMatch(/^#!lua flags=allow-key-locking/u);
    expect(APPLAUSE_WRITE_SCRIPT).toContain('9007199254740991');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("TIME")');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('if #KEYS ~= 3');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.pcall("GET", KEYS[3])');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.pcall("GET", KEYS[2])');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("HMGET", KEYS[1], unpack(fields))');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("HSET", KEYS[1], unpack(writes))');
    for (const field of Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS)) {
      expect(APPLAUSE_WRITE_SCRIPT).toContain(JSON.stringify(field));
    }
    expect(APPLAUSE_WRITE_SCRIPT.indexOf('redis.call("HMGET"')).toBeLessThan(
      APPLAUSE_WRITE_SCRIPT.indexOf('redis.call("HSET"'),
    );
    expect(APPLAUSE_WRITE_SCRIPT.trimEnd().endsWith('return encode_result(result)')).toBe(true);
    expect(APPLAUSE_WRITE_SCRIPT.match(/redis\.pcall\("GET"/gu)).toHaveLength(2);
    expect(APPLAUSE_WRITE_SCRIPT.match(/redis\.call\("HMGET"/gu)).toHaveLength(1);
    expect(APPLAUSE_WRITE_SCRIPT.match(/redis\.call\("SET"/gu)).toHaveLength(2);
    expect(APPLAUSE_WRITE_SCRIPT).toContain('KEYS[3]');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('GLOBAL_TTL_MS');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('HINCRBY');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('EVALSHA');
  });
});

describe('applause sliding-window retry contract', () => {
  const cases: Array<[string, SlidingWindowScenario, number]> = [
    ['known 10s immediately after a full previous bucket', {
      current: 0, previous: 24, nowMs: 1, windowMs: 10_000, increment: 1, limit: 24,
    }, 417],
    ['known 10s immediately before a full current bucket rolls over', {
      current: 24, previous: 0, nowMs: 9_999, windowMs: 10_000, increment: 1, limit: 24,
    }, 10_417],
    ['known 10min delta window with a small batch', {
      current: 0, previous: 3_000, nowMs: 1, windowMs: 600_000, increment: 200, limit: 3_000,
    }, 40_000],
    ['shared-unknown 24h window with a one-point batch', {
      current: 0, previous: 5_000, nowMs: 1_000, windowMs: 86_400_000, increment: 1, limit: 5_000,
    }, 17_280],
    ['shared-unknown 10s window whose increment equals the limit', {
      current: 200, previous: 0, nowMs: 9_999, windowMs: 10_000, increment: 200, limit: 200,
    }, 20_000],
    ['shared-unknown 24h current bucket that requires a second-bucket decay', {
      current: 5_000, previous: 0, nowMs: 1, windowMs: 86_400_000, increment: 200, limit: 5_000,
    }, 89_856_000],
  ];

  it.each(cases)('%s returns the first admissible millisecond', (_label, scenario, expected) => {
    const retryAt = slidingRetryAtMs(scenario);
    expect(retryAt).toBe(expected);
    expect(slidingAllowsAt(scenario, retryAt - 1)).toBe(false);
    expect(slidingAllowsAt(scenario, retryAt)).toBe(true);
  });

  it('takes the longest next-admission time after conservative source accounting', () => {
    const retries = [
      slidingRetryAtMs({
        current: 24, previous: 0, nowMs: 9_500, windowMs: 10_000, increment: 1, limit: 24,
      }),
      slidingRetryAtMs({
        current: 300, previous: 0, nowMs: 9_500, windowMs: 10_000, increment: 100, limit: 300,
      }),
      slidingRetryAtMs({
        current: 3_000, previous: 0, nowMs: 9_500, windowMs: 600_000, increment: 100, limit: 3_000,
      }),
      slidingRetryAtMs({
        current: 20_000, previous: 0, nowMs: 9_500, windowMs: 86_400_000, increment: 100, limit: 20_000,
      }),
    ];

    expect(Math.max(...retries)).toBe(retries[3]);
    expect(APPLAUSE_WRITE_SCRIPT).toContain('source_write_retry');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('math.max(\n    source_write_retry, delta_10s_reset');
  });

  it('uses the exact sliding admission helper instead of the next bucket boundary', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toContain('local function first_allowed_sliding_offset');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('local function sliding_retry_at');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('return false, (bucket + 1) * window');
  });

  it('orders count precheck before post-HMGET limiter consumption in the production script', () => {
    // Executable corrupt-count → no-persist coverage: write-admission-model.test.ts
    // + repository.provider.test.ts. This is only a secondary Lua ordering guard.
    const hmgetAt = APPLAUSE_WRITE_SCRIPT.indexOf('redis.call("HMGET"');
    const countPrecheckAt = APPLAUSE_WRITE_SCRIPT.indexOf(
      'Validate all count fields before further limiter consumption',
    );
    const persistDefAt = APPLAUSE_WRITE_SCRIPT.indexOf('local function persist_limiter_state(');
    const globalWriteAt = APPLAUSE_WRITE_SCRIPT.indexOf('consume_global(\n  global, 2');
    const peerDeltaAt = APPLAUSE_WRITE_SCRIPT.indexOf('Same-stage peer delta windows');
    expect(countPrecheckAt).toBeGreaterThan(hmgetAt);
    expect(persistDefAt).toBeGreaterThan(countPrecheckAt);
    expect(globalWriteAt).toBeGreaterThan(persistDefAt);
    expect(peerDeltaAt).toBeGreaterThan(globalWriteAt);
  });
});
