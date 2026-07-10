import { getBeijingPeriods } from '../../applause/periods';
import {
  APPLAUSE_APPLY_SCRIPT,
  ApplauseStorageError,
  UpstashApplauseCountStore,
  getApplauseCountKeys,
} from './store';

describe('UpstashApplauseCountStore', () => {
  const periods = getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z'));

  it('reads bulk totals with missing fields as zero', async () => {
    const hmget = jest.fn(async () => ({ '1': 12, '3': '7' }));
    const store = new UpstashApplauseCountStore({ hmget } as never, 'preview');
    await expect(store.readTotals([1, 2, 3])).resolves.toEqual(new Map([[1, 12], [2, 0], [3, 7]]));
    expect(hmget).toHaveBeenCalledWith('applause:v1:preview:total', '1', '2', '3');
  });

  it('uses a single read MULTI for all five buckets', async () => {
    const hget = jest.fn().mockReturnThis();
    const exec = jest.fn(async () => [1, 2, 3, 4, 5]);
    const multi = jest.fn(() => ({ hget, exec }));
    const store = new UpstashApplauseCountStore({ multi } as never, 'development');
    await expect(store.readCharacter(62, periods)).resolves.toEqual({
      day: 1, week: 2, month: 3, year: 4, total: 5,
    });
    expect(multi).toHaveBeenCalledTimes(1);
    expect(hget.mock.calls).toEqual(getApplauseCountKeys('development', periods).map((key) => [key, '62']));
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('calls one EVAL and maps results in request order', async () => {
    const evalCommand = jest.fn(async () => [1, 1, 2, 3, 4, 5, 11, 12, 13, 14, 15]);
    const store = new UpstashApplauseCountStore({ eval: evalCommand } as never, 'production');
    await expect(store.apply([
      { characterId: 7, delta: 2 },
      { characterId: 3, delta: 1 },
    ], periods)).resolves.toEqual([
      { characterId: 7, delta: 2, counts: { day: 1, week: 2, month: 3, year: 4, total: 5 } },
      { characterId: 3, delta: 1, counts: { day: 11, week: 12, month: 13, year: 14, total: 15 } },
    ]);
    expect(evalCommand).toHaveBeenCalledWith(
      APPLAUSE_APPLY_SCRIPT,
      getApplauseCountKeys('production', periods),
      ['7', '2', '3', '1'],
    );
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('logs the underlying EVAL failure without request data', async () => {
    const cause = new Error('upstream response rejected');
    const error = new Error('write command failed', { cause });
    const evalCommand = jest.fn(async () => { throw error; });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new UpstashApplauseCountStore({ eval: evalCommand } as never, 'development');

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods))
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

  it('logs a safe summary when EVAL returns a precheck failure', async () => {
    const evalCommand = jest.fn(async () => [0]);
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new UpstashApplauseCountStore({ eval: evalCommand } as never, 'development');

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods))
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
    expect(log.mock.calls[0]?.[0]).not.toContain('62');
    expect(log.mock.calls[0]?.[0]).not.toContain('7');
    log.mockRestore();
  });

  it('rejects the observed SDK decoding of a legacy OK marker after the write', async () => {
    const evalCommand = jest.fn(async () => [8, 1, 2, 3, 4, 5]);
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new UpstashApplauseCountStore({ eval: evalCommand } as never, 'development');

    await expect(store.apply([{ characterId: 62, delta: 7 }], periods))
      .rejects.toBeInstanceOf(ApplauseStorageError);

    expect(log).toHaveBeenCalledWith(JSON.stringify({
      event: 'applause_store_failure',
      operation: 'apply',
      errorName: 'ApplauseStorageError',
      errorMessage: 'Applause storage operation failed',
      resultType: 'array',
      resultLength: 6,
      resultMarker: 'number',
      resultValueTypes: ['number'],
    }));
    log.mockRestore();
  });

  it.each([[-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], ['01'], ['bad']])(
    'fails closed for invalid stored count %p',
    async (stored) => {
      const store = new UpstashApplauseCountStore({ hmget: async () => ({ '1': stored }) } as never, 'preview');
      await expect(store.readTotals([1])).rejects.toBeInstanceOf(ApplauseStorageError);
    },
  );

  it('contains a preflight before any HINCRBY and never uses EVALSHA', () => {
    expect(APPLAUSE_APPLY_SCRIPT.indexOf('for pair_index = 1, pair_count do')).toBeLessThan(
      APPLAUSE_APPLY_SCRIPT.indexOf('HINCRBY'),
    );
    expect(APPLAUSE_APPLY_SCRIPT).toContain('9007199254740991');
    expect(APPLAUSE_APPLY_SCRIPT).toContain('local SUCCESS = 1');
    expect(APPLAUSE_APPLY_SCRIPT).toContain('local FAILURE = 0');
    expect(APPLAUSE_APPLY_SCRIPT).not.toContain('{ "OK" }');
    expect(APPLAUSE_APPLY_SCRIPT).not.toContain('EVALSHA');
  });
});
