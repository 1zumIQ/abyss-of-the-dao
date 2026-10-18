/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { Redis } from '@upstash/redis';
import {
  createUpstashRedisStoreFromClient,
  readRedisRestConfig,
} from '@/platform/redis/server';
import { RedisExternalEmbedAttemptRepository } from './redis-external-attempt-repository';

const providerEnabled = process.env.DAOYUAN_TEST_AUTH_EMBED_REDIS === '1';
const describeProvider = providerEnabled ? describe : describe.skip;

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describeProvider('Upstash external embed Auth attempt provider contract', () => {
  const environment = 'development' as const;
  const attemptId = randomBytes(24).toString('base64url');
  const namespace = randomUUID().replace(/-/gu, '');
  const key = `daoyuan:auth:${environment}:external-embed-attempt:v1:${attemptId}`;
  const digest = 'd'.repeat(64);
  let redis: Redis;
  let repository: RedisExternalEmbedAttemptRepository;

  beforeAll(() => {
    redis = new Redis({
      ...readRedisRestConfig(process.env),
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
    repository = new RedisExternalEmbedAttemptRepository(
      createUpstashRedisStoreFromClient(redis),
      { environment },
    );
  });

  afterAll(async () => {
    if (!redis) return;
    try {
      await redis.del(key);
      if (await redis.exists(key)) throw new Error('Provider key remains');
    } catch {
      throw new Error(`Redis provider cleanup failed for external Auth namespace ${namespace}`);
    }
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
