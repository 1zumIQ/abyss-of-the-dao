/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import type { Redis } from '@upstash/redis';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@daoyuan/redis/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStoreFromClient } from '@daoyuan/redis/server';
import { RedisExternalEmbedAttemptRepository } from './attempt-repository';

describeRedisProvider('DAOYUAN_TEST_AUTH_EMBED_REDIS', 'Upstash external embed Auth attempt provider contract', () => {
  const environment = 'development' as const;
  const attemptId = randomBytes(24).toString('base64url');
  const namespace = randomUUID().replace(/-/gu, '');
  const key = `daoyuan:auth:${environment}:external-embed-attempt:v2:${attemptId}`;
  const claimKey = `daoyuan:auth:${environment}:external-embed-attempt-claim:v1:${attemptId}`;
  const digest = 'd'.repeat(64);
  const claimDigest = 'c'.repeat(64);
  let redis: Redis;
  let repository: RedisExternalEmbedAttemptRepository;

  beforeAll(() => {
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
    repository = new RedisExternalEmbedAttemptRepository(
      createUpstashRedisStoreFromClient(redis, { failurePhasePrefix: 'auth.external-embed.provider-test.redis' }),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, [key, claimKey], `external Auth namespace ${namespace}`);
  });

  it('preserves TTL across CAS transitions, binds the claim and consumes the first result with GETDEL', async () => {
    await expect(repository.create(
      attemptId,
      digest,
      DAOYUAN_WIKI_LEGAL_VERSION,
      300,
    )).resolves.toBe(true);
    const createdTtl = await redis.ttl(key);
    expect(createdTtl).toBeGreaterThan(240);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(repository.claim(attemptId, 'e'.repeat(64))).resolves.toBeNull();
    const startedTtl = await redis.ttl(key);
    expect(startedTtl).toBeGreaterThan(240);
    expect(startedTtl).toBeLessThanOrEqual(createdTtl);
    const claimTtl = await redis.ttl(claimKey);
    expect(claimTtl).toBeGreaterThan(240);
    expect(claimTtl).toBeLessThanOrEqual(createdTtl);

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
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      result: { ok: true, sessionToken: 'provider-session-token' },
    });
    await expect(repository.consume(attemptId)).resolves.toBeNull();
    await expect(redis.exists(key)).resolves.toBe(0);
  });
});
