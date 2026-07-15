/**
 * @jest-environment node
 */

import { errors } from '@upstash/redis';
import { createUpstashRedisStoreFromClient } from './upstash-store';

describe('createUpstashRedisStoreFromClient', () => {
  type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

  function harness() {
    const script = {
      evalsha: jest.fn<Promise<unknown>, [string[], string[]]>(),
      eval: jest.fn<Promise<unknown>, [string[], string[]]>(),
    };
    const redis = {
      hmget: jest.fn(),
      createScript: jest.fn(() => script),
    };
    const runOperation = jest.fn(
      async (operation: () => Promise<unknown>) => operation(),
    ) as unknown as jest.MockedFunction<RunRedisOperation>;
    const store = createUpstashRedisStoreFromClient(redis as never, runOperation);
    return { redis, runOperation, script, store };
  }

  it('runs hash reads through the shared operation boundary', async () => {
    const { redis, runOperation, store } = harness();
    redis.hmget.mockResolvedValueOnce({ field: '7' });

    await expect(store.hmget('counts', 'field')).resolves.toEqual({ field: '7' });

    expect(redis.hmget).toHaveBeenCalledWith('counts', 'field');
    expect(runOperation).toHaveBeenCalledTimes(1);
  });

  it('keeps EVALSHA and its NOSCRIPT fallback inside one operation boundary', async () => {
    const { redis, runOperation, script, store } = harness();
    script.evalsha.mockRejectedValueOnce(new errors.UpstashError('NOSCRIPT missing'));
    script.eval.mockResolvedValueOnce(['applied']);

    const executor = store.createScript('return 1');
    await expect(executor.execute(['counts'], ['1'])).resolves.toEqual(['applied']);

    expect(redis.createScript).toHaveBeenCalledWith('return 1');
    expect(script.evalsha).toHaveBeenCalledTimes(1);
    expect(script.eval).toHaveBeenCalledTimes(1);
    expect(runOperation).toHaveBeenCalledTimes(1);
  });
});
