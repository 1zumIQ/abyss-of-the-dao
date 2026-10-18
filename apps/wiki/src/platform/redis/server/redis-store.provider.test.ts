/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Redis } from '@upstash/redis';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStore,
} from '@/platform/redis/server';

const providerEnabled = process.env.DAOYUAN_TEST_PLATFORM_REDIS === '1';
const describeProvider = providerEnabled ? describe : describe.skip;

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describeProvider('Upstash Platform Redis provider contract', () => {
  const namespace = `platform:provider-test:${randomUUID()}`;
  const keys = {
    seconds: `${namespace}:string:seconds`,
    milliseconds: `${namespace}:string:milliseconds`,
    oneShot: `${namespace}:string:one-shot`,
    hash: `${namespace}:hash:snapshot`,
    script: `${namespace}:script:counter`,
  } as const;
  const exactKeys = Object.values(keys);
  let redis: Redis;
  let store: RedisStore;

  beforeAll(() => {
    const config = readRedisRestConfig(process.env);
    redis = new Redis({
      ...config,
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
    store = createUpstashRedisStore({
      ...config,
      operationDeadlineMs: 5_000,
      retry: { retries: 0 },
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
  });

  afterAll(async () => {
    if (!redis) return;
    try {
      await Promise.all(exactKeys.map((key) => redis.del(key)));
      const remaining = await redis.exists(...exactKeys);
      if (remaining !== 0) throw new Error('Provider test keys remain');
    } catch {
      throw new Error(`Redis provider cleanup failed for Platform namespace ${namespace}`);
    }
  });

  it('preserves GET and atomic SET NX EX without replacement or TTL renewal', async () => {
    const original = { source: 'seconds', namespace };
    const replacement = { source: 'replacement', namespace };

    await expect(store.get(keys.seconds)).resolves.toBeNull();
    await expect(store.setIfAbsentWithExpiry(
      keys.seconds,
      original,
      { seconds: 30 },
    )).resolves.toBe(true);
    const ttlBeforeCollision = await redis.pttl(keys.seconds);

    await expect(store.setIfAbsentWithExpiry(
      keys.seconds,
      replacement,
      { seconds: 300 },
    )).resolves.toBe(false);

    const ttlAfterCollision = await redis.pttl(keys.seconds);
    expect(ttlBeforeCollision).toBeGreaterThan(25_000);
    expect(ttlBeforeCollision).toBeLessThanOrEqual(30_000);
    expect(ttlAfterCollision).toBeGreaterThan(0);
    expect(ttlAfterCollision).toBeLessThanOrEqual(ttlBeforeCollision);
    await expect(store.get(keys.seconds)).resolves.toEqual(original);
  });

  it('preserves atomic SET NX PX without replacement or TTL renewal', async () => {
    const original = { source: 'milliseconds', namespace };
    const replacement = { source: 'replacement', namespace };

    await expect(store.setIfAbsentWithExpiry(
      keys.milliseconds,
      original,
      { milliseconds: 20_000 },
    )).resolves.toBe(true);
    const ttlBeforeCollision = await redis.pttl(keys.milliseconds);

    await expect(store.setIfAbsentWithExpiry(
      keys.milliseconds,
      replacement,
      { milliseconds: 200_000 },
    )).resolves.toBe(false);

    const ttlAfterCollision = await redis.pttl(keys.milliseconds);
    expect(ttlBeforeCollision).toBeGreaterThan(15_000);
    expect(ttlBeforeCollision).toBeLessThanOrEqual(20_000);
    expect(ttlAfterCollision).toBeGreaterThan(0);
    expect(ttlAfterCollision).toBeLessThanOrEqual(ttlBeforeCollision);
    await expect(store.get(keys.milliseconds)).resolves.toEqual(original);
  });

  it('keeps GETDEL one-shot when two consumers race', async () => {
    const token = `one-shot-${randomUUID()}`;
    await expect(store.setIfAbsentWithExpiry(
      keys.oneShot,
      token,
      { seconds: 30 },
    )).resolves.toBe(true);

    const results = await Promise.all([
      store.getAndDelete(keys.oneShot),
      store.getAndDelete(keys.oneShot),
    ]);

    expect(results.filter((result) => result === token)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(1);
    await expect(store.get(keys.oneShot)).resolves.toBeNull();
    await expect(redis.exists(keys.oneShot)).resolves.toBe(0);
  });

  it('reads requested hash fields as one HMGET snapshot', async () => {
    await redis.hset(keys.hash, {
      first: 'snapshot-first',
      second: 'snapshot-second',
    });

    await expect(store.hmget(keys.hash, 'first', 'second', 'missing')).resolves.toEqual({
      first: 'snapshot-first',
      second: 'snapshot-second',
      missing: null,
    });
  });

  it('executes a fresh script through NOSCRIPT fallback, then reuses its cached SHA', async () => {
    const source = [
      `-- ${namespace}`,
      'return redis.call("INCRBY", KEYS[1], ARGV[1])',
    ].join('\n');
    const script = store.createScript(source);

    await expect(script.execute([keys.script], ['2'])).resolves.toBe(2);
    await expect(script.execute([keys.script], ['3'])).resolves.toBe(5);
    await expect(store.get(keys.script)).resolves.toBe(5);
  });
});
