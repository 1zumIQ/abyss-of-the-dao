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
  const namespace = randomUUID().replace(/-/gu, '');
  const digest = 'd'.repeat(64);
  const claimDigest = 'c'.repeat(64);
  const usedKeys: string[] = [];
  let redis: Redis;
  let repository: RedisExternalEmbedAttemptRepository;

  /** A fresh attempt's keys, registered for cleanup. */
  function attemptKeys() {
    const attemptId = randomBytes(24).toString('base64url');
    const key = `daoyuan:auth:${environment}:external-embed-attempt:v2:${attemptId}`;
    const claimKey = `daoyuan:auth:${environment}:external-embed-attempt-claim:v1:${attemptId}`;
    usedKeys.push(key, claimKey);
    return { attemptId, key, claimKey };
  }

  /** Both remaining lifetimes, read in one transaction so they compare exactly. */
  async function lifetimes(key: string, claimKey: string) {
    const [attempt, claim] = await redis.multi().pttl(key).pttl(claimKey).exec<[number, number]>();
    return { attempt, claim };
  }

  beforeAll(() => {
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
    repository = new RedisExternalEmbedAttemptRepository(
      createUpstashRedisStoreFromClient(redis, { failurePhasePrefix: 'auth.external-embed.provider-test.redis' }),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, usedKeys, `external Auth namespace ${namespace}`);
  });

  it('preserves TTL across CAS transitions, binds the claim and consumes the first result with GETDEL', async () => {
    const { attemptId, key } = attemptKeys();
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

  it('refuses the bound claim once the attempt completed and once it was consumed', async () => {
    const { attemptId } = attemptKeys();
    await repository.create(attemptId, digest, DAOYUAN_WIKI_LEGAL_VERSION, 300);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(repository.complete(attemptId, { ok: false, error: 'cancelled' })).resolves.toBe(true);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
    await expect(repository.consume(attemptId)).resolves.toMatchObject({ status: 'completed' });
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
  });

  it('keeps the binding within the attempt lifetime across a repeated claim', async () => {
    const { attemptId, key, claimKey } = attemptKeys();
    await repository.create(attemptId, digest, DAOYUAN_WIKI_LEGAL_VERSION, 300);
    await repository.claim(attemptId, claimDigest);
    const claimed = await lifetimes(key, claimKey);
    expect(claimed.claim).toBeGreaterThan(0);
    expect(claimed.claim).toBeLessThanOrEqual(claimed.attempt);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    const repeated = await lifetimes(key, claimKey);
    expect(repeated.claim).toBeLessThanOrEqual(repeated.attempt);
    expect(repeated.claim).toBeLessThanOrEqual(claimed.claim);
  });

  it('expires the binding with the attempt', async () => {
    const { attemptId, key, claimKey } = attemptKeys();
    await repository.create(attemptId, digest, DAOYUAN_WIKI_LEGAL_VERSION, 1);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);

    await expect.poll(() => redis.exists(key, claimKey), { timeout: 5_000, interval: 250 }).toBe(0);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
  });
});
