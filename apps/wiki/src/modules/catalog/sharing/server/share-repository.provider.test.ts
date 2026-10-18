/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Redis } from '@upstash/redis';
import {
  createUpstashRedisStoreFromClient,
  readRedisRestConfig,
} from '@/platform/redis/server';
import {
  SHARE_TTL_SECONDS,
  createRedisShareStore,
} from './share-repository';

const providerEnabled = process.env.DAOYUAN_TEST_SHARING_REDIS === '1';
const describeProvider = providerEnabled ? describe : describe.skip;

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describeProvider('Upstash sharing repository provider contract', () => {
  const namespace = randomUUID().replace(/-/g, '');
  const ids = [`provider_${namespace}_valid`, `provider_${namespace}_invalid`];
  const keys = ids.map((id) => `share:${id}`);
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis({
      ...readRedisRestConfig(process.env),
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
  });

  afterAll(async () => {
    if (!redis) return;
    try {
      await Promise.all(keys.map((key) => redis.del(key)));
      const remaining = await redis.exists(...keys);
      if (remaining !== 0) throw new Error('Provider test keys remain');
    } catch {
      throw new Error(`Redis provider cleanup failed for Sharing namespace ${namespace}`);
    }
  });

  it('preserves SET NX EX, the share keyspace, and stored payload parsing', async () => {
    const store = createRedisShareStore(createUpstashRedisStoreFromClient(redis));
    const first = {
      schemaVersion: 1 as const,
      name: '林若悠',
      version: 'v51' as const,
      rev: 2 as const,
      fragment: '功法/能力：空明幻体',
      createdAt: '2026-07-15T00:00:00.000Z',
    };
    const replacement = { ...first, name: '乔梦玉' };

    await expect(store.create(ids[0], first, SHARE_TTL_SECONDS)).resolves.toBe(true);
    const ttlBeforeCollision = await redis.ttl(keys[0]);
    await expect(store.create(ids[0], replacement, SHARE_TTL_SECONDS)).resolves.toBe(false);
    await expect(store.get(ids[0])).resolves.toEqual(first);

    const ttlAfterCollision = await redis.ttl(keys[0]);
    expect(ttlAfterCollision).toBeGreaterThan(SHARE_TTL_SECONDS - 60);
    expect(ttlAfterCollision).toBeLessThanOrEqual(ttlBeforeCollision);
  });

  it('keeps incompatible stored schemas unreadable', async () => {
    const store = createRedisShareStore(createUpstashRedisStoreFromClient(redis));
    await redis.set(keys[1], {
      schemaVersion: 2,
      name: '林若悠',
      createdAt: '2026-07-15T00:00:00.000Z',
    }, { ex: SHARE_TTL_SECONDS });

    await expect(store.get(ids[1])).resolves.toBeNull();
  });
});
