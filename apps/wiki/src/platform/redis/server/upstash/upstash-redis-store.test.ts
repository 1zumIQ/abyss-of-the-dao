/**
 * @vitest-environment node
 */

import { describe, expect, it, vi, type MockedFunction } from 'vitest';
import { errors } from '@upstash/redis';
import {
  createUpstashRedisStoreFromClient,
  probeUpstashRedisReadinessFromClient,
} from './upstash-redis-store';

describe('createUpstashRedisStoreFromClient', () => {
  type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

  function harness() {
    const script = {
      evalsha: vi.fn<(keys: string[], args: string[]) => Promise<unknown>>(),
      eval: vi.fn<(keys: string[], args: string[]) => Promise<unknown>>(),
    };
    const redis = {
      get: vi.fn(),
      set: vi.fn(),
      getdel: vi.fn(),
      hmget: vi.fn(),
      createScript: vi.fn(() => script),
    };
    const runOperation = vi.fn(
      async (operation: () => Promise<unknown>) => operation(),
    ) as unknown as MockedFunction<RunRedisOperation>;
    const store = createUpstashRedisStoreFromClient(redis as never, runOperation);
    return { redis, runOperation, script, store };
  }

  it('maps string reads and atomic GETDEL through the operation boundary', async () => {
    const { redis, runOperation, store } = harness();
    redis.get.mockResolvedValueOnce({ schemaVersion: 1 });
    redis.getdel.mockResolvedValueOnce('grant-token');

    await expect(store.get('share:key')).resolves.toEqual({ schemaVersion: 1 });
    await expect(store.getAndDelete('grant:key')).resolves.toBe('grant-token');

    expect(redis.get).toHaveBeenCalledWith('share:key');
    expect(redis.getdel).toHaveBeenCalledWith('grant:key');
    expect(runOperation).toHaveBeenCalledTimes(2);
  });

  it('maps SET NX with second and millisecond expiries and reports collisions', async () => {
    const { redis, runOperation, store } = harness();
    redis.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);

    await expect(store.setIfAbsentWithExpiry('seconds', 'value', { seconds: 300 }))
      .resolves.toBe(true);
    await expect(store.setIfAbsentWithExpiry('milliseconds', 'value', { milliseconds: 1_500 }))
      .resolves.toBe(false);

    expect(redis.set).toHaveBeenNthCalledWith(1, 'seconds', 'value', { nx: true, ex: 300 });
    expect(redis.set).toHaveBeenNthCalledWith(2, 'milliseconds', 'value', { nx: true, px: 1_500 });
    expect(runOperation).toHaveBeenCalledTimes(2);
  });

  it('maps replaceable SET with an expiry through the operation boundary', async () => {
    const { redis, runOperation, store } = harness();
    redis.set.mockResolvedValueOnce('OK');

    await expect(store.setWithExpiry('ranking', { schemaVersion: 2 }, { seconds: 11 }))
      .resolves.toBeUndefined();

    expect(redis.set).toHaveBeenCalledWith(
      'ranking',
      { schemaVersion: 2 },
      { ex: 11 },
    );
    expect(runOperation).toHaveBeenCalledOnce();
  });

  it.each([
    { seconds: 0 },
    { milliseconds: -1 },
    { seconds: 1.5 },
    { seconds: 1, milliseconds: 1 },
    {},
  ])('rejects invalid expiry %# before issuing SET', async (expiry) => {
    const { redis, runOperation, store } = harness();

    await expect(store.setIfAbsentWithExpiry('key', 'value', expiry as never))
      .rejects.toThrow(TypeError);

    expect(redis.set).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();
  });

  it('keeps a multi-field hash snapshot to one HMGET operation', async () => {
    const { redis, runOperation, store } = harness();
    redis.hmget.mockResolvedValueOnce({ first: '7', second: '8' });

    await expect(store.hmget('counts', 'first', 'second')).resolves.toEqual({
      first: '7',
      second: '8',
    });

    expect(redis.hmget).toHaveBeenCalledTimes(1);
    expect(redis.hmget).toHaveBeenCalledWith('counts', 'first', 'second');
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

describe('probeUpstashRedisReadinessFromClient', () => {
  it('accepts only the provider PONG response through the operation boundary', async () => {
    type RunRedisReadinessOperation =
      <T>(operation: () => Promise<T>) => Promise<T>;
    const ping = vi.fn().mockResolvedValue('PONG');
    const runOperation = vi.fn(
      async (operation: () => Promise<unknown>) => operation(),
    ) as unknown as MockedFunction<RunRedisReadinessOperation>;

    await expect(probeUpstashRedisReadinessFromClient(
      { ping },
      runOperation,
    )).resolves.toBeUndefined();
    expect(ping).toHaveBeenCalledOnce();
    expect(runOperation).toHaveBeenCalledOnce();

    ping.mockResolvedValueOnce('unexpected');
    await expect(probeUpstashRedisReadinessFromClient(
      { ping },
    )).rejects.toThrow('Redis readiness response is invalid');
  });
});
