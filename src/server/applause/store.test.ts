import { getBeijingPeriods } from '../../applause/periods';
import {
  ApplauseStorageError,
  UpstashApplauseRepository,
} from './store';
import {
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplauseCountsKey,
  getApplauseWeekField,
  getApplauseWriteKeys,
} from './storage-keys';
import { APPLAUSE_WRITE_SCRIPT } from './write-script';

describe('UpstashApplauseRepository', () => {
  const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
  const periods = getBeijingPeriods(new Date(nowMs));
  const context = { sourceIdentifier: 'source-hmac', sourceUnknown: false };

  function repository(
    redis: ConstructorParameters<typeof UpstashApplauseRepository>[0],
    environment: 'production' | 'preview' | 'development' = 'development',
    monotonicNow: () => number = () => 0,
  ) {
    return new UpstashApplauseRepository(redis, {
      keyspace: createApplauseStorageKeyspace(environment),
      monotonicNow,
    });
  }

  it('reads every bulk week count with one HMGET and fills missing fields with zero', async () => {
    const fields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const hmget = jest.fn(async () => ({ [fields[0]]: 12, [fields[2]]: '7' }));
    const store = repository({ hmget } as never, 'preview');

    await expect(store.readWeeks([1, 2, 3], periods.week)).resolves.toEqual(new Map([
      [1, 12], [2, 0], [3, 7],
    ]));
    expect(hmget).toHaveBeenCalledWith('applause:v2:preview:counts', ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads all five character counters atomically with one HMGET', async () => {
    const fields = getApplauseCountFields(62, periods);
    const hmget = jest.fn(async () => Object.fromEntries(fields.map((field, index) => [field, index + 1])));
    const store = repository({ hmget } as never);

    await expect(store.readCharacter(62, periods)).resolves.toEqual({
      day: 1, week: 2, month: 3, year: 4, total: 5,
    });
    expect(hmget).toHaveBeenCalledWith(getApplauseCountsKey('development'), ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('uses one EVAL for write admission and the complete count batch', async () => {
    const evalCommand = jest.fn(async () => [1, 1, 2, 3, 4, 5, 11, 12, 13, 14, 15]);
    const store = repository({ eval: evalCommand } as never, 'production');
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
    });
    expect(evalCommand).toHaveBeenCalledWith(
      APPLAUSE_WRITE_SCRIPT,
      getApplauseWriteKeys('production', 'source-hmac'),
      [
        '24', '300', '3000', '20000',
        periods.day, periods.week, periods.month, periods.year,
        '7', '2', '3', '1',
      ],
    );
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('uses stricter source thresholds for the shared unknown bucket', async () => {
    const evalCommand = jest.fn(async () => [1, 1, 2, 3, 4, 5]);
    const store = repository({ eval: evalCommand } as never, 'preview');

    await store.apply([{ characterId: 62, delta: 1 }], periods, {
      sourceIdentifier: 'unknown', sourceUnknown: true,
    });

    const call = evalCommand.mock.calls[0] as unknown[] | undefined;
    expect((call?.[2] as string[] | undefined)?.slice(0, 4)).toEqual([
      '12', '200', '1000', '5000',
    ]);
  });

  it('maps source and global denials without touching the public response layer', async () => {
    const retryAfterMs = 10_000;
    const evalCommand = jest.fn()
      .mockResolvedValueOnce([0, retryAfterMs])
      .mockResolvedValueOnce([2, retryAfterMs]);
    const store = repository({ eval: evalCommand } as never);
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
    const evalCommand = jest.fn(async () => [0, retryAfterMs]);
    const store = repository({ eval: evalCommand } as never, 'development', () => nowMono);
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    nowMono = 1;
    await expect(store.apply(increments, periods, context))
      .resolves.toEqual({ kind: 'source-rate-limited', retryAfterMs: 9_999 });
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('rejects a tripped global fuse from the instance cache without Redis', async () => {
    let nowMono = 0;
    const retryAfterMs = 10_000;
    const evalCommand = jest.fn(async () => [2, retryAfterMs]);
    const store = repository({ eval: evalCommand } as never, 'development', () => nowMono);
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    nowMono = 1;
    await expect(store.apply(increments, periods, {
      ...context,
      sourceIdentifier: 'another-source',
    })).resolves.toEqual({ kind: 'global-rate-limited', retryAfterMs: 9_999 });
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('opens a failure circuit without logging raw upstream errors', async () => {
    let nowMono = 0;
    const error = new Error('secret upstream URL and response');
    const evalCommand = jest.fn(async () => { throw error; });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = repository({ eval: evalCommand } as never, 'development', () => nowMono);

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(evalCommand).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();

    nowMono = 30_000;
    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    expect(evalCommand).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it.each([[-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], ['01'], ['bad']])(
    'fails closed for invalid stored count %p',
    async (stored) => {
      const field = getApplauseWeekField(1, periods.week);
      const store = repository({
        hmget: async () => ({ [field]: stored }),
      } as never, 'preview');
      await expect(store.readWeeks([1], periods.week)).rejects.toBeInstanceOf(ApplauseStorageError);
    },
  );

  it('packs counters into one hash and leaves no post-write fallible command', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toMatch(/^#!lua flags=allow-key-locking/u);
    expect(APPLAUSE_WRITE_SCRIPT).toContain('9007199254740991');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("TIME")');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("HMGET", KEYS[1], unpack(fields))');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('redis.call("HSET", KEYS[1], unpack(writes))');
    expect(APPLAUSE_WRITE_SCRIPT.indexOf('redis.call("HMGET"')).toBeLessThan(
      APPLAUSE_WRITE_SCRIPT.indexOf('redis.call("HSET"'),
    );
    expect(APPLAUSE_WRITE_SCRIPT.trimEnd().endsWith('return result')).toBe(true);
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('HINCRBY');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('EVALSHA');
  });
});
