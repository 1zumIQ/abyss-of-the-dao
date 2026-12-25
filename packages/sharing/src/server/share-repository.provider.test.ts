/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Redis } from '@upstash/redis';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@daoyuan/redis/testing';
import { randomUUID } from 'node:crypto';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStoreFromClient } from '@daoyuan/redis/server';
import {
  SHARE_TTL_SECONDS,
  createRedisShareStore,
} from './share-repository';

const PROVIDER_STORE_OPTIONS = { failurePhasePrefix: 'sharing.provider-test.redis' } as const;

describeRedisProvider('DAOYUAN_TEST_SHARING_REDIS', 'Upstash sharing repository provider contract', () => {
  const namespace = randomUUID().replace(/-/g, '');
  const ids = [`provider_${namespace}_valid`, `provider_${namespace}_invalid`];
  const keys = ids.map((id) => `share:${id}`);
  let redis: Redis;

  beforeAll(() => {
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, keys, `Sharing namespace ${namespace}`);
  });

  it('preserves SET NX EX, the share keyspace, and stored payload parsing', async () => {
    const store = createRedisShareStore(createUpstashRedisStoreFromClient(redis, PROVIDER_STORE_OPTIONS), (error) => { throw error; });
    const first = {
      kind: 'character' as const,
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

  it('does not serve unsupported stored schema versions', async () => {
    const unreadable = vi.fn();
    const store = createRedisShareStore(createUpstashRedisStoreFromClient(redis, PROVIDER_STORE_OPTIONS), unreadable);
    await redis.set(keys[1], {
      schemaVersion: 99,
      data: {
        name: '林若悠',
        createdAt: '2026-07-15T00:00:00.000Z',
      },
    }, { ex: SHARE_TTL_SECONDS });

    await expect(store.get(ids[1])).resolves.toBeNull();
    expect(unreadable).toHaveBeenCalledOnce();
  });
});
