/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Redis } from '@upstash/redis';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@daoyuan/redis/testing';
import { randomUUID } from 'node:crypto';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStoreFromClient } from '@daoyuan/redis/server';
import { EMBED_GRANT_TTL_SECONDS, redeemEmbedGrant } from '../embed-grant';
import { RedisEmbedGrantRepository } from './grant-repository';
import { runPromise } from '@daoyuan/effect-kit/run';

describeRedisProvider('DAOYUAN_TEST_AUTH_EMBED_REDIS', 'Upstash Auth embed grant repository provider contract', () => {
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
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
    repository = new RedisEmbedGrantRepository(
      createUpstashRedisStoreFromClient(redis, { failurePhasePrefix: 'auth.embed-grant.provider-test.redis' }),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, keys, `Auth embed namespace ${namespace}`);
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

    await expect(runPromise(redeemEmbedGrant(grants.oneShot, repository)))
      .resolves.toBe('provider-session-token');
    await expect(runPromise(redeemEmbedGrant(grants.oneShot, repository))).resolves.toBeNull();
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
    await expect(runPromise(redeemEmbedGrant(grants.collision, repository)))
      .resolves.toBe('original-session-token');
  });
});
