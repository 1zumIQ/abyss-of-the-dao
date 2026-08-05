/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Redis } from '@upstash/redis';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@/tooling/testing/redis-provider-harness';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  createUpstashRedisStoreFromClient,
  readRedisRestConfig,
} from '@/platform/redis/server';
import { RedisExternalEmbedAttemptRepository } from './redis-external-attempt-repository';

describeRedisProvider('DAOYUAN_TEST_AUTH_EMBED_REDIS', 'Upstash external embed Auth attempt provider contract', () => {
  const environment = 'development' as const;
  const attemptId = randomBytes(24).toString('base64url');
  const namespace = randomUUID().replace(/-/gu, '');
  const key = `daoyuan:auth:${environment}:external-embed-attempt:v1:${attemptId}`;
  const digest = 'd'.repeat(64);
  let redis: Redis;
  let repository: RedisExternalEmbedAttemptRepository;

  beforeAll(() => {
    redis = createRedisProviderClient(readRedisRestConfig(process.env));
    repository = new RedisExternalEmbedAttemptRepository(
      createUpstashRedisStoreFromClient(redis),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, [key], `external Auth namespace ${namespace}`);
  });

  it('preserves TTL across CAS transitions and consumes the first result with GETDEL', async () => {
    await expect(repository.create(attemptId, digest, 300)).resolves.toBe(true);
    const createdTtl = await redis.ttl(key);
    expect(createdTtl).toBeGreaterThan(240);

    await expect(repository.claim(attemptId)).resolves.toBe(true);
    await expect(repository.claim(attemptId)).resolves.toBe(false);
    const startedTtl = await redis.ttl(key);
    expect(startedTtl).toBeGreaterThan(240);
    expect(startedTtl).toBeLessThanOrEqual(createdTtl);

    await expect(repository.complete(attemptId, {
      ok: true,
      sessionToken: 'provider-session-token',
    })).resolves.toBe(true);
    await expect(repository.complete(attemptId, {
      ok: false,
      error: 'failed',
    })).resolves.toBe(false);
    const completedTtl = await redis.ttl(key);
    expect(completedTtl).toBeGreaterThan(240);
    expect(completedTtl).toBeLessThanOrEqual(startedTtl);

    await expect(repository.consume(attemptId)).resolves.toEqual({
      status: 'completed',
      secretDigest: digest,
      result: { ok: true, sessionToken: 'provider-session-token' },
    });
    await expect(repository.consume(attemptId)).resolves.toBeNull();
    await expect(redis.exists(key)).resolves.toBe(0);
  });
});
