import { getBeijingPeriods } from '../../applause/periods';
import {
  ApplauseStorageError,
  UpstashApplauseRepository,
} from './store';
import {
  getApplauseCountFields,
  getApplauseCountsKey,
  getApplauseWeekField,
  getApplauseWriteKeys,
} from './storage-keys';
import { APPLAUSE_WRITE_SCRIPT } from './write-script';

describe('UpstashApplauseRepository', () => {
  const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
  const periods = getBeijingPeriods(new Date(nowMs));
  const context = { sourceIdentifier: 'source-hmac', sourceUnknown: false, nowMs };

  it('reads every bulk week count with one HMGET and fills missing fields with zero', async () => {
    const fields = [1, 2, 3].map((id) => getApplauseWeekField(id, periods.week));
    const hmget = jest.fn(async () => ({ [fields[0]]: 12, [fields[2]]: '7' }));
    const store = new UpstashApplauseRepository({ hmget } as never, 'preview');

    await expect(store.readWeeks([1, 2, 3], periods.week)).resolves.toEqual(new Map([
      [1, 12], [2, 0], [3, 7],
    ]));
    expect(hmget).toHaveBeenCalledWith('applause:v2:preview:counts', ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('reads all five character counters atomically with one HMGET', async () => {
    const fields = getApplauseCountFields(62, periods);
    const hmget = jest.fn(async () => Object.fromEntries(fields.map((field, index) => [field, index + 1])));
    const store = new UpstashApplauseRepository({ hmget } as never, 'development');

    await expect(store.readCharacter(62, periods)).resolves.toEqual({
      day: 1, week: 2, month: 3, year: 4, total: 5,
    });
    expect(hmget).toHaveBeenCalledWith(getApplauseCountsKey('development'), ...fields);
    expect(hmget).toHaveBeenCalledTimes(1);
  });

  it('uses one EVAL for write admission and the complete count batch', async () => {
    const evalCommand = jest.fn(async () => [1, 1, 2, 3, 4, 5, 11, 12, 13, 14, 15]);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'production');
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
        String(nowMs), '24', '300', '3000', '20000',
        periods.day, periods.week, periods.month, periods.year,
        '7', '2', '3', '1',
      ],
    );
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('uses stricter source thresholds for the shared unknown bucket', async () => {
    const evalCommand = jest.fn(async () => [1, 1, 2, 3, 4, 5]);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'preview');

    await store.apply([{ characterId: 62, delta: 1 }], periods, {
      sourceIdentifier: 'unknown', sourceUnknown: true, nowMs,
    });

    const call = evalCommand.mock.calls[0] as unknown[] | undefined;
    expect((call?.[2] as string[] | undefined)?.slice(0, 5)).toEqual([
      String(nowMs), '12', '200', '1000', '5000',
    ]);
  });

  it('maps source and global denials without touching the public response layer', async () => {
    const resetAt = nowMs + 10_000;
    const evalCommand = jest.fn()
      .mockResolvedValueOnce([0, resetAt])
      .mockResolvedValueOnce([2, resetAt]);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'development');
    const increments = [{ characterId: 62, delta: 1 }];

    await expect(store.apply(increments, periods, context)).resolves.toEqual({
      kind: 'source-rate-limited', resetAt,
    });
    await expect(store.apply(increments, periods, {
      ...context,
      sourceIdentifier: 'another-source',
    })).resolves.toEqual({
      kind: 'global-rate-limited',
    });
  });

  it('rejects a recently denied source from the bounded instance cache without Redis', async () => {
    const resetAt = nowMs + 10_000;
    const evalCommand = jest.fn(async () => [0, resetAt]);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'development');
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    await expect(store.apply(increments, periods, { ...context, nowMs: nowMs + 1 }))
      .resolves.toEqual({ kind: 'source-rate-limited', resetAt });
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('rejects a tripped global fuse from the instance cache without Redis', async () => {
    const resetAt = nowMs + 10_000;
    const evalCommand = jest.fn(async () => [2, resetAt]);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'development');
    const increments = [{ characterId: 62, delta: 1 }];

    await store.apply(increments, periods, context);
    await expect(store.apply(increments, periods, {
      ...context,
      sourceIdentifier: 'another-source',
      nowMs: nowMs + 1,
    })).resolves.toEqual({ kind: 'global-rate-limited' });
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('logs an underlying EVAL failure without request data', async () => {
    const cause = new Error('upstream response rejected');
    const error = new Error('write command failed', { cause });
    const evalCommand = jest.fn(async () => { throw error; });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'development');

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);

    expect(log).toHaveBeenCalledWith(JSON.stringify({
      event: 'applause_store_failure',
      operation: 'apply',
      errorName: 'Error',
      errorMessage: 'write command failed',
      causeName: 'Error',
      causeMessage: 'upstream response rejected',
      resultType: 'undefined',
    }));
    expect(log.mock.calls[0]?.[0]).not.toContain('62');
    expect(log.mock.calls[0]?.[0]).not.toContain('7');
    log.mockRestore();
  });

  it('logs a safe summary when the atomic script rejects its precheck', async () => {
    const evalCommand = jest.fn(async () => [-1]);
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new UpstashApplauseRepository({ eval: evalCommand } as never, 'development');

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods, context))
      .rejects.toBeInstanceOf(ApplauseStorageError);

    expect(log).toHaveBeenCalledWith(JSON.stringify({
      event: 'applause_store_failure',
      operation: 'apply',
      errorName: 'ApplauseStorageError',
      errorMessage: 'Applause storage operation failed',
      resultType: 'array',
      resultLength: 1,
      resultMarker: 'PRECHECK_FAILED',
      resultValueTypes: ['number'],
    }));
    log.mockRestore();
  });

  it.each([[-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], ['01'], ['bad']])(
    'fails closed for invalid stored count %p',
    async (stored) => {
      const field = getApplauseWeekField(1, periods.week);
      const store = new UpstashApplauseRepository({
        hmget: async () => ({ [field]: stored }),
      } as never, 'preview');
      await expect(store.readWeeks([1], periods.week)).rejects.toBeInstanceOf(ApplauseStorageError);
    },
  );

  it('packs counters into one hash and leaves no post-write fallible command', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toContain('9007199254740991');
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
