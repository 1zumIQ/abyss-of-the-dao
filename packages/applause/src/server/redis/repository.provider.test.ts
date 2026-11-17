/** @vitest-environment node */

import { randomUUID } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStoreFromClient } from '@daoyuan/redis/server';
import {
  assertRedisKeysCleaned,
  createRedisProviderClient,
  describeRedisProvider,
} from '@daoyuan/redis/testing';
import { ApplauseStorageError, RedisApplauseRepository } from './repository';
import { APPLAUSE_WRITE_BUDGET_FIELDS as budget } from './scripts/contracts';
import { APPLAUSE_QUOTA_SCRIPT } from './scripts/quota';
import { APPLAUSE_WRITE_SCRIPT } from './scripts/write';
import { createApplauseStorageKeyspace } from './storage-keys';
import { createAccountDayState } from './testing/account-day-state';

describeRedisProvider('DAOYUAN_TEST_APPLAUSE_REDIS', 'Upstash applause repository provider contract', () => {
  let redis: Redis;
  let keyspace: ReturnType<typeof createApplauseStorageKeyspace>;
  let keys: Set<string>;
  const periods = getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z'));
  const characterId = 52;
  const secondId = 62;
  const totalField = 't:52';
  const increments = [{ characterId, delta: 2 }];

  beforeEach(() => {
    redis = createRedisProviderClient(requireRedisRestConfig(process.env));
    keyspace = createApplauseStorageKeyspace('development', `applause:provider-test:${randomUUID()}`);
    keys = new Set([keyspace.counts]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await assertRedisKeysCleaned(redis, [...keys], keyspace.counts);
  });

  function account(identifier: string): string {
    const key = keyspace.accountDayLimit(identifier);
    keys.add(key);
    return key;
  }

  function repository(overrides: { writeScript?: string; quotaScript?: string } = {}) {
    return new RedisApplauseRepository(
      createUpstashRedisStoreFromClient(redis, { failurePhasePrefix: 'applause.provider-test.redis' }),
      { keyspace, ...overrides },
    );
  }

  async function redisTimeMs(): Promise<number> {
    const [seconds, microseconds] = await redis.time();
    return seconds * 1_000 + Math.floor(microseconds / 1_000);
  }

  async function dayBucket(): Promise<number> {
    return Math.floor(((await redisTimeMs()) + 28_800_000) / 86_400_000);
  }

  async function currentMinute(): Promise<number> {
    const now = await redisTimeMs();
    const remaining = 60_000 - now % 60_000;
    // Avoid crossing the real Redis minute while seeding a current-budget case.
    if (remaining < 1_000) {
      await new Promise<void>((resolve) => setTimeout(resolve, remaining + 25));
      return Math.floor((await redisTimeMs()) / 60_000);
    }
    return Math.floor(now / 60_000);
  }

  it('serializes concurrent batches at the account threshold and updates all five counts once', async () => {
    const key = account('account');
    await redis.set(key, createAccountDayState(await dayBucket(), 199));
    await redis.hset(keyspace.counts, { [totalField]: 9 });
    const store = repository();
    const batch = [{ characterId, delta: 100 }];
    const results = await Promise.all([
      store.apply(batch, periods, 'account'),
      store.apply(batch, periods, 'account'),
    ]);

    expect(results.map(({ kind }) => kind).sort()).toEqual(['applied', 'quota-rate-limited']);
    expect(results.every((result) => 'quota' in result && result.quota.appliedDelta === 299)).toBe(true);
    await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
      [characterId, { day: 100, week: 100, month: 100, year: 100, total: 109 }],
    ]));
    await expect(redis.hmget(keyspace.counts, budget.batches, budget.delta))
      .resolves.toEqual({ [budget.batches]: 1, [budget.delta]: 100 });
  });

  it('admits a batch crossing the character threshold, then rejects a mixed batch without writes', async () => {
    const key = account('account');
    await redis.set(key, createAccountDayState(await dayBucket(), 79, { [characterId]: 79 }));
    const store = repository();
    await expect(store.apply([{ characterId, delta: 100 }], periods, 'account'))
      .resolves.toMatchObject({ kind: 'applied', quota: { characters: [{ characterId, appliedDelta: 179 }] } });

    const before = await redis.hgetall(keyspace.counts);
    const accountBefore = await redis.get(key);
    await expect(store.apply([{ characterId: secondId, delta: 1 }, { characterId, delta: 1 }], periods, 'account'))
      .resolves.toMatchObject({
        kind: 'quota-rate-limited',
        quota: { characters: [{ characterId: secondId, appliedDelta: 0 }, { characterId, appliedDelta: 179 }] },
      });
    await expect(redis.hgetall(keyspace.counts)).resolves.toEqual(before);
    await expect(redis.get(key)).resolves.toEqual(accountBefore);
  });

  it('reads v1 state without creating or rewriting keys and migrates it only on an admitted write', async () => {
    const key = account('account');
    const historicalKey = account('historical');
    const bucket = await dayBucket();
    await redis.set(key, [1, bucket, 197], { px: 30_000 });
    await redis.set(historicalKey, [1, bucket, 399], { px: 30_000 });
    const store = repository();

    await expect(store.readQuota('account', characterId)).resolves.toMatchObject({
      appliedDelta: 197, characters: [{ characterId, appliedDelta: 0 }],
    });
    await expect(store.readQuota('historical')).resolves.toMatchObject({ appliedDelta: 399, characters: [] });
    await expect(redis.get(key)).resolves.toEqual([1, bucket, 197]);
    expect(await redis.pttl(key)).toBeLessThanOrEqual(30_000);
    expect(await redis.exists(keyspace.counts)).toBe(0);

    await expect(store.apply(increments, periods, 'account')).resolves.toMatchObject({ kind: 'applied' });
    await expect(redis.get(key)).resolves.toEqual(createAccountDayState(bucket, 199, { [characterId]: 2 }));
  });

  it('resets a past Beijing day without refreshing it on quota reads', async () => {
    const key = account('account');
    const bucket = await dayBucket();
    await redis.set(key, [1, bucket - 1, 399], { px: 30_000 });
    const store = repository();
    await expect(store.readQuota('account')).resolves.toMatchObject({ appliedDelta: 0 });
    await expect(redis.get(key)).resolves.toEqual([1, bucket - 1, 399]);

    await expect(store.apply(increments, periods, 'account')).resolves.toMatchObject({
      kind: 'applied',
      quota: { appliedDelta: 2, resetAtMs: (bucket + 1) * 86_400_000 - 28_800_000 },
    });
    await expect(redis.get(key)).resolves.toEqual(createAccountDayState(bucket, 2, { [characterId]: 2 }));
  });

  it.each([
    { batches: 2_000, delta: 4_000 },
    { batches: 1_000, delta: 99_999 },
  ])('rejects a full applied budget without charging either key (%#)', async ({ batches, delta }) => {
    const key = account('account');
    const minute = await currentMinute();
    const fields = { [budget.minute]: minute, [budget.batches]: batches, [budget.delta]: delta, [totalField]: 8 };
    await redis.hset(keyspace.counts, fields);
    const result = await repository().apply(increments, periods, 'account');
    expect(result.kind).toBe('global-rate-limited');
    if (result.kind === 'global-rate-limited') {
      expect(result.retryAfterMs).toBeGreaterThan(0);
      expect(result.retryAfterMs).toBeLessThanOrEqual(60_000);
    }
    await expect(redis.hgetall(keyspace.counts)).resolves.toEqual(fields);
    await expect(redis.get(key)).resolves.toBeNull();
  });

  it('starts a fresh budget after minute rollover and preserves historical fields verbatim', async () => {
    const key = account('account');
    const minute = await currentMinute();
    const historical = {
      '_:rl:global:v2:state': 'opaque-history',
      '_:rl:global:v1:bucket': 'retired:global-limiter:v2',
      '_:rl:global:v1:writes': 9,
      '_:rl:global:v1:deltas': 12,
    };
    await redis.hset(keyspace.counts, {
      ...historical,
      [budget.minute]: minute - 1,
      [budget.batches]: 2_000,
      [budget.delta]: 100_000,
      [totalField]: 8,
    });
    await expect(repository().apply(increments, periods, 'account')).resolves.toMatchObject({ kind: 'applied' });
    await expect(redis.hgetall(keyspace.counts)).resolves.toMatchObject({
      ...historical, [budget.minute]: minute, [budget.batches]: 1, [budget.delta]: 2, [totalField]: 10,
    });
    await expect(redis.get(key)).resolves.toMatchObject({ schemaVersion: 2 });
  });

  it('does not change either key when a later character has a corrupt or overflowing count', async () => {
    const key = account('account');
    const before = { [totalField]: 8, 't:62': Number.MAX_SAFE_INTEGER };
    await redis.hset(keyspace.counts, before);
    await expect(repository().apply([...increments, { characterId: secondId, delta: 1 }], periods, 'account'))
      .rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(redis.hgetall(keyspace.counts)).resolves.toEqual(before);
    await expect(redis.get(key)).resolves.toBeNull();
  });

  it('fails closed on wrong-type account state or partial current budget metadata', async () => {
    const key = account('account');
    const before = { [budget.minute]: await currentMinute(), [totalField]: 8 };
    await redis.hset(keyspace.counts, before);
    await expect(repository().apply(increments, periods, 'account')).rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(redis.get(key)).resolves.toBeNull();

    await redis.hset(key, { wrong: 'type' });
    await expect(repository().readQuota('account')).rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(repository().apply(increments, periods, 'account')).rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(redis.hgetall(keyspace.counts)).resolves.toEqual(before);
  });

  it.each(['write', 'quota'] as const)('runs the bundled %s script on NOSCRIPT and uses the warmed SHA', async (kind) => {
    const key = account('account');
    const evalsha = vi.spyOn(redis, 'evalsha');
    const evalCommand = vi.spyOn(redis, 'eval');
    const suffix = `\n-- provider-cache-${randomUUID()}`;
    const store = repository(kind === 'write'
      ? { writeScript: APPLAUSE_WRITE_SCRIPT + suffix }
      : { quotaScript: APPLAUSE_QUOTA_SCRIPT + suffix });
    if (kind === 'write') {
      await expect(store.apply(increments, periods, 'account')).resolves.toMatchObject({ kind: 'applied' });
      await expect(store.apply(increments, periods, 'account')).resolves.toMatchObject({ kind: 'applied' });
    } else {
      await expect(store.readQuota('account')).resolves.toMatchObject({ appliedDelta: 0 });
      await expect(store.readQuota('account')).resolves.toMatchObject({ appliedDelta: 0 });
      await expect(redis.get(key)).resolves.toBeNull();
    }
    expect(evalsha).toHaveBeenCalledTimes(2);
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });
});
