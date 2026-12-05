/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import type { Redis } from '@upstash/redis';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@daoyuan/redis/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStoreFromClient } from '@daoyuan/redis/server';
import { RedisDpopAttemptRepository } from './attempt-repository';

describeRedisProvider('DAOYUAN_TEST_AUTH_EMBED_REDIS', 'Upstash DPoP attempt provider contract', () => {
  const environment = 'development' as const;
  const namespace = randomUUID().replace(/-/gu, '');
  const digest = 'd'.repeat(64);
  const claimDigest = 'c'.repeat(64);
  const grant = 'grant.payload.signature';
  const usedKeys: string[] = [];
  let redis: Redis;
  let repository: RedisDpopAttemptRepository;

  /** A fresh bound attempt and its keys, registered for cleanup. */
  function boundAttempt() {
    const attempt = encodeBoundDpopAttempt({
      attemptId: randomBytes(24).toString('base64url'),
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      jkt: 'j'.repeat(43),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const { attemptId } = attempt.data;
    const key = `daoyuan:auth:${environment}:dpop-attempt:v2:${attemptId}`;
    const claimKey = `daoyuan:auth:${environment}:dpop-attempt-claim:v1:${attemptId}`;
    usedKeys.push(key, claimKey);
    return { attempt, attemptId, key, claimKey };
  }

  /** Both remaining lifetimes, read in one transaction so they compare exactly. */
  async function lifetimes(key: string, claimKey: string) {
    const [attempt, claim] = await redis.multi().pttl(key).pttl(claimKey).exec<[number, number]>();
    return { attempt, claim };
  }

  beforeAll(() => {
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
    repository = new RedisDpopAttemptRepository(
      createUpstashRedisStoreFromClient(redis, { failurePhasePrefix: 'auth.dpop-attempt.provider-test.redis' }),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    await assertRedisKeysCleaned(redis, usedKeys, `DPoP attempt namespace ${namespace}`);
  });

  it('preserves TTL across CAS transitions, binds the claim and consumes the first result with GETDEL', async () => {
    const { attempt, attemptId, key } = boundAttempt();
    await expect(repository.create(attempt, digest, 300)).resolves.toBe(true);
    await expect(repository.create(attempt, digest, 300)).resolves.toBe(false);
    const createdTtl = await redis.ttl(key);
    expect(createdTtl).toBeGreaterThan(240);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toEqual(attempt);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toEqual(attempt);
    await expect(repository.claim(attemptId, 'e'.repeat(64))).resolves.toBeNull();
    const startedTtl = await redis.ttl(key);
    expect(startedTtl).toBeGreaterThan(240);
    expect(startedTtl).toBeLessThanOrEqual(createdTtl);

    await expect(repository.complete(attempt, { ok: true, grant })).resolves.toBe(true);
    await expect(repository.complete(attempt, { ok: false, error: 'failed' })).resolves.toBe(false);
    const completedTtl = await redis.ttl(key);
    expect(completedTtl).toBeGreaterThan(240);
    expect(completedTtl).toBeLessThanOrEqual(startedTtl);

    await expect(repository.consume(attemptId)).resolves.toEqual({
      status: 'completed',
      attempt,
      secretDigest: digest,
      result: { ok: true, grant },
    });
    await expect(repository.consume(attemptId)).resolves.toBeNull();
    await expect(redis.exists(key)).resolves.toBe(0);
  });

  it('refuses a claim under another attempt ID or after the attempt completed and was consumed', async () => {
    const { attempt, attemptId } = boundAttempt();
    const other = boundAttempt();
    await repository.create(attempt, digest, 300);
    await expect(repository.claim(other.attemptId, claimDigest)).resolves.toBeNull();
    await expect(repository.claim(attemptId, claimDigest)).resolves.toEqual(attempt);
    await expect(repository.complete(attempt, { ok: false, error: 'cancelled' })).resolves.toBe(true);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
    await expect(repository.consume(attemptId)).resolves.toMatchObject({ status: 'completed' });
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
  });

  it('keeps the binding within the attempt lifetime across a repeated claim', async () => {
    const { attempt, attemptId, key, claimKey } = boundAttempt();
    await repository.create(attempt, digest, 300);
    await repository.claim(attemptId, claimDigest);
    const claimed = await lifetimes(key, claimKey);
    expect(claimed.claim).toBeGreaterThan(0);
    expect(claimed.claim).toBeLessThanOrEqual(claimed.attempt);

    await expect(repository.claim(attemptId, claimDigest)).resolves.toEqual(attempt);
    const repeated = await lifetimes(key, claimKey);
    expect(repeated.claim).toBeLessThanOrEqual(repeated.attempt);
    expect(repeated.claim).toBeLessThanOrEqual(claimed.claim);
  });

  it('expires the binding with the attempt', async () => {
    const { attempt, attemptId, key, claimKey } = boundAttempt();
    await repository.create(attempt, digest, 1);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toEqual(attempt);

    await expect.poll(() => redis.exists(key, claimKey), { timeout: 5_000, interval: 250 }).toBe(0);
    await expect(repository.claim(attemptId, claimDigest)).resolves.toBeNull();
  });
});
