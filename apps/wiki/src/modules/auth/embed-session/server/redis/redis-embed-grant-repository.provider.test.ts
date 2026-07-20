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
import { EMBED_GRANT_TTL_SECONDS, redeemEmbedGrant } from '../embed-grant';
import { RedisEmbedGrantRepository } from './redis-embed-grant-repository';

const providerEnabled = process.env.DAOYUAN_TEST_AUTH_EMBED_REDIS === '1';
const describeProvider = providerEnabled ? describe : describe.skip;

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describeProvider('Upstash Auth embed grant repository provider contract', () => {
  const environment = 'development' as const;
  const namespace = randomUUID().replace(/-/gu, '');
  const grants = {
    oneShot: `provider-test-${namespace}-one-shot`,
    collision: `provider-test-${namespace}-collision`,
  } as const;
  const grantKey = (grant: string) => (
    `daoyuan:auth:${environment}:embed-grant:v1:${grant}`
  );
  const keys = Object.values(grants).map(grantKey);
  let redis: Redis;
  let repository: RedisEmbedGrantRepository;

  beforeAll(() => {
    redis = new Redis({
      ...readRedisRestConfig(process.env),
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
    repository = new RedisEmbedGrantRepository(
      createUpstashRedisStoreFromClient(redis),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    try {
      await Promise.all(keys.map((key) => redis.del(key)));
      const remaining = await redis.exists(...keys);
      if (remaining !== 0) throw new Error('Provider test keys remain');
    } catch {
      throw new Error(`Redis provider cleanup failed for Auth embed namespace ${namespace}`);
    }
  });

  it('preserves SET NX EX, the Auth keyspace, and one-shot GETDEL redemption', async () => {
    await expect(repository.storeOneTimeGrant(
      grants.oneShot,
      'provider-session-token',
      EMBED_GRANT_TTL_SECONDS,
    )).resolves.toBe(true);

    const ttl = await redis.ttl(grantKey(grants.oneShot));
    expect(ttl).toBeGreaterThan(EMBED_GRANT_TTL_SECONDS - 60);
    expect(ttl).toBeLessThanOrEqual(EMBED_GRANT_TTL_SECONDS);

    await expect(redeemEmbedGrant(grants.oneShot, repository))
      .resolves.toBe('provider-session-token');
    await expect(redeemEmbedGrant(grants.oneShot, repository)).resolves.toBeNull();
    await expect(redis.exists(grantKey(grants.oneShot))).resolves.toBe(0);
  });

  it('keeps a colliding grant from replacing the original token or extending its TTL', async () => {
    await expect(repository.storeOneTimeGrant(
      grants.collision,
      'original-session-token',
      EMBED_GRANT_TTL_SECONDS,
    )).resolves.toBe(true);
    const ttlBeforeCollision = await redis.ttl(grantKey(grants.collision));

    await expect(repository.storeOneTimeGrant(
      grants.collision,
      'replacement-session-token',
      EMBED_GRANT_TTL_SECONDS,
    )).resolves.toBe(false);

    const ttlAfterCollision = await redis.ttl(grantKey(grants.collision));
    expect(ttlAfterCollision).toBeGreaterThan(EMBED_GRANT_TTL_SECONDS - 60);
    expect(ttlAfterCollision).toBeLessThanOrEqual(ttlBeforeCollision);
    await expect(redeemEmbedGrant(grants.collision, repository))
      .resolves.toBe('original-session-token');
  });
});
