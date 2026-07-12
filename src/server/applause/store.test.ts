import { getBeijingPeriods } from '../../applause/periods';
import {
  ApplauseStorageError,
  UpstashApplauseRepository,
} from './store';
import {
  APPLAUSE_GLOBAL_LIMIT_FIELDS,
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplauseCountsKey,
  getApplauseWeekField,
  getApplauseWriteKeys,
} from './storage-keys';
import {
  slidingAllowsAt as modelSlidingAllowsAt,
  slidingRetryAtMs as modelSlidingRetryAtMs,
} from './write-admission-model';
import { APPLAUSE_WRITE_SCRIPT } from './write-script';
import type { ApplauseScriptExecutor, ApplauseWriteExecutor } from './write-script-executor';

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

describe('UpstashApplauseRepository', () => {
  const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
  const resetAtMs = Date.parse('2026-07-10T16:00:00.000Z');
  const periods = getBeijingPeriods(new Date(nowMs));
  const context = {
    sourceIdentifier: 'source-hmac',
    sourceUnknown: false,
    fingerprintIdentifier: 'fingerprint-hmac',
  };

  function repository(
    redis: ConstructorParameters<typeof UpstashApplauseRepository>[0],
    environment: 'production' | 'preview' | 'development' = 'development',
    monotonicNow: () => number = () => 0,
    execute: ApplauseWriteExecutor['execute'] = async () => {
      throw new Error('Unexpected applause write in read-only test');
    },
    quotaExecute: ApplauseScriptExecutor['execute'] = async () => {
      throw new Error('Unexpected applause quota read');
    },
  ) {
    return new UpstashApplauseRepository(redis, {
      keyspace: createApplauseStorageKeyspace(environment),
      monotonicNow,
      writeExecutor: { execute },
      quotaExecutor: { execute: quotaExecute },
    });
  }

  it('reads every bulk week count with one HMGET and fills missing fields with zero', async () => {
    const fields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const hmget = jest.fn(async () => ({ [fields[0]]: 12, [fields[2]]: '7' }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readWeeklyRankings([1, 2, 3], periods.week)).resolves.toEqual(new Map([
      [1, 12], [2, 0], [3, 7],
    ]));
    expect(hmget).toHaveBeenCalledWith('applause:v2:preview:counts', ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads current and previous week counters in one Redis pipeline while preserving missing fields', async () => {
    const currentFields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const previousWeek = '2026-W27';
    const previousFields = [1, 2, 3].map((id) => getApplauseWeekField(id, previousWeek));
    const hmget = jest.fn();
    type TestPipeline = {
      hmget: (...args: unknown[]) => TestPipeline;
      exec: (options: { keepErrors: true }) => Promise<unknown[]>;
    };
    const pipeline: TestPipeline = {
      hmget: (...args) => {
        hmget(...args);
        return pipeline;
      },
      exec: jest.fn(async () => [
        { result: { [currentFields[0]]: 12, [currentFields[2]]: '7' } },
        { result: { [previousFields[0]]: 4, [previousFields[2]]: '6' } },
      ]),
    };
    const pipelineFactory = jest.fn(() => pipeline);
    const store = repository({ pipeline: pipelineFactory } as never, 'preview');

    await expect(store.readWeeklyRankingPair([1, 2, 3], periods.week, previousWeek)).resolves.toEqual({
      current: new Map([[1, 12], [2, 0], [3, 7]]),
      previous: new Map([[1, 4], [2, 0], [3, 6]]),
    });
    expect(pipelineFactory).toHaveBeenCalledTimes(1);
    expect(hmget).toHaveBeenNthCalledWith(
      1,
      'applause:v2:preview:counts',
      ...currentFields,
    );
    expect(hmget).toHaveBeenNthCalledWith(
      2,
      'applause:v2:preview:counts',
      ...previousFields,
    );
    expect(pipeline.exec).toHaveBeenCalledWith({ keepErrors: true });
  });

  it('keeps current rankings available when the historical pipeline command errors or is corrupt', async () => {
    const currentField = getApplauseWeekField(1, periods.week);
    const previousWeek = '2026-W27';
    const previousField = getApplauseWeekField(1, previousWeek);
    const responses = [
      [{ result: { [currentField]: 8 } }, { result: null, error: 'ERR historical' }],
      [{ result: { [currentField]: 8 } }, { result: { [previousField]: '-1' } }],
    ];
    let responseIndex = 0;
    type TestPipeline = {
      hmget: (...args: unknown[]) => TestPipeline;
      exec: (options: { keepErrors: true }) => Promise<unknown[]>;
    };
    const pipeline: TestPipeline = {
      hmget: () => pipeline,
      exec: async () => responses[responseIndex++],
    };
    const store = repository({ pipeline: () => pipeline } as never, 'preview');

    await expect(store.readWeeklyRankingPair([1], periods.week, previousWeek)).resolves.toEqual({
      current: new Map([[1, 8]]),
    });
    await expect(store.readWeeklyRankingPair([1], periods.week, previousWeek)).resolves.toEqual({
      current: new Map([[1, 8]]),
    });
  });

  it('reads all five counters for every ranked character atomically with one HMGET', async () => {
    const characterIds = [7, 62];
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
    const hmget = jest.fn(async () => Object.fromEntries(fields.map((field, index) => [field, index + 1])));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map([
      [7, { day: 1, week: 2, month: 3, year: 4, total: 5 }],
      [62, { day: 6, week: 7, month: 8, year: 9, total: 10 }],
    ]));
    expect(hmget).toHaveBeenCalledWith(getApplauseCountsKey('development'), ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('uses the dedicated ranking-read runner without widening quota or write deadlines', async () => {
    const characterIds = [7];
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
    const hmget = jest.fn(async () => Object.fromEntries(fields.map((field, index) => [field, index + 1])));
    let defaultOperations = 0;
    let rankingReadOperations = 0;
    const runRedisOperation = async <T>(operation: () => Promise<T>): Promise<T> => {
      defaultOperations += 1;
      return operation();
    };
    const runRankingReadOperation = async <T>(operation: () => Promise<T>): Promise<T> => {
      rankingReadOperations += 1;
      return operation();
    };
    const store = new UpstashApplauseRepository({ hmget } as never, {
      keyspace: createApplauseStorageKeyspace('development'),
      monotonicNow: () => 0,
      writeExecutor: { execute: async () => { throw new Error('Unexpected write'); } },
      quotaExecutor: { execute: async () => { throw new Error('Unexpected quota read'); } },
      runRedisOperation,
      runRankingReadOperation,
    });

    await store.readRankings(characterIds, periods);

    expect(rankingReadOperations).toBe(1);
    expect(defaultOperations).toBe(0);
  });

  it('fills every missing full-ranking field with zero in the same HMGET snapshot', async () => {
    const characterIds = [7, 62];
    const fields = characterIds.flatMap((characterId) => getApplauseCountFields(characterId, periods));
    const hmget = jest.fn(async () => ({
      [fields[1]]: '3',
      [fields[9]]: 4,
    }));
    const store = repository({ hmget } as never);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map([
      [7, { day: 0, week: 3, month: 0, year: 0, total: 0 }],
      [62, { day: 0, week: 0, month: 0, year: 0, total: 4 }],
    ]));
    expect(hmget).toHaveBeenCalledWith(getApplauseCountsKey('development'), ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads quota with one independent script and no count access', async () => {
    const hmget = jest.fn();
    const quotaExecute = jest.fn(async () => [1, 27, nowMs, resetAtMs]);
    const store = repository(
      { hmget } as never,
      'preview',
      () => 0,
      undefined,
      quotaExecute,
    );

    await expect(store.readQuota('fingerprint-hmac')).resolves.toEqual({
      appliedDelta: 27,
      redisNowMs: nowMs,
      resetAtMs,
    });
    expect(quotaExecute).toHaveBeenCalledWith([
      'applause:v2:preview:rl:fingerprint-day:v1:fingerprint-hmac',
    ], []);
    expect(hmget).not.toHaveBeenCalled();
  });

  it('uses one atomic script execution for write admission and the complete count batch', async () => {
    const execute = jest.fn(async () => [
      1, 3, nowMs, resetAtMs,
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
      quota: { appliedDelta: 3, redisNowMs: nowMs, resetAtMs },
    });
    expect(execute).toHaveBeenCalledWith(
      getApplauseWriteKeys('production', 'source-hmac', 'fingerprint-hmac'),
      [
        '24', '300', '3000', '20000',
        periods.day, periods.week, periods.month, periods.year,
        '7', '2', '3', '1',
      ],
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('uses three purpose-separated write keys and a non-colliding global limiter namespace', () => {
    expect(getApplauseWriteKeys('production', 'source-hmac', 'fingerprint-hmac')).toEqual([
      'applause:v2:production:counts',
      'applause:v2:production:rl:source:source-hmac',
      'applause:v2:production:rl:fingerprint-day:v1:fingerprint-hmac',
    ]);
    expect(Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS)).toEqual([
      '_:rl:global:v1:bucket',
      '_:rl:global:v1:writes',
      '_:rl:global:v1:deltas',
    ]);
    expect(Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS).every((field) => field.startsWith('_:')))
      .toBe(true);
  });

  it('uses stricter source thresholds for the shared unknown bucket', async () => {
    const execute = jest.fn(async () => [1, 1, nowMs, resetAtMs, 1, 2, 3, 4, 5]);
    const store = repository({} as never, 'preview', () => 0, execute);

    await store.apply([{ characterId: 62, delta: 1 }], periods, {
      sourceIdentifier: 'unknown', sourceUnknown: true, fingerprintIdentifier: 'unknown',
    });

    const call = execute.mock.calls[0] as unknown[] | undefined;
    expect((call?.[1] as string[] | undefined)?.slice(0, 4)).toEqual([
      '12', '200', '1000', '5000',
    ]);
  });

  it('maps source and global denials without touching the public response layer', async () => {
    const retryAfterMs = 10_000;
    const execute = jest.fn()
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
    const execute = jest.fn(async () => [0, retryAfterMs]);
    const store = repository({} as never, 'development', () => nowMono, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    nowMono = 1;
    await expect(store.apply(increments, periods, context))
      .resolves.toEqual({ kind: 'source-rate-limited', retryAfterMs: 9_999 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('advances cached fingerprint denial metadata with monotonic time and no Redis call', async () => {
    let nowMono = 100;
    const execute = jest.fn(async () => [3, 210, nowMs, resetAtMs]);
    const store = repository({} as never, 'development', () => nowMono, execute);
    const increments = [{ characterId: 62, delta: 1 }];

    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'fingerprint-rate-limited',
      quota: { appliedDelta: 210, redisNowMs: nowMs, resetAtMs },
    });
    nowMono = 2_100;
    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'fingerprint-rate-limited',
      quota: { appliedDelta: 210, redisNowMs: nowMs + 2_000, resetAtMs },
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a fingerprint denial below the admission threshold', [3, 199, nowMs, resetAtMs]],
    ['a successful batch whose quota total is smaller than the batch', [
      1, 0, nowMs, resetAtMs, 1, 1, 1, 1, 1,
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
    const execute = jest.fn(async () => [2, retryAfterMs]);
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
    const execute = jest.fn(async () => { throw error; });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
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
    const execute = jest.fn(async () => [-1]);
    const store = repository({} as never, 'development', () => 0, execute);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(store.apply([{ characterId: 62, delta: 1 }], periods, context))
        .rejects.toMatchObject({ name: 'ApplauseStorageError', opensCircuit: false });
    }
    expect(execute).toHaveBeenCalledTimes(5);
  });

  it('does not open the failure circuit for deterministic corrupt ranking fields', async () => {
    const field = getApplauseWeekField(1, periods.week);
    const hmget = jest.fn(async () => ({ [field]: '-1' }));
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
    const hmget = jest.fn(async () => Object.fromEntries(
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
    expect(APPLAUSE_WRITE_SCRIPT.trimEnd().endsWith('return result')).toBe(true);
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
    // + store.provider.test.ts. This is only a secondary Lua ordering guard.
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
