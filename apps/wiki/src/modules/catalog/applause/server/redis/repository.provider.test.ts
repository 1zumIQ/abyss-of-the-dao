/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Redis } from '@upstash/redis';
import {
  APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
  getApplauseLegacyGlobalLimiterKey,
  retireApplauseLegacyGlobalLimiter,
} from '@/modules/catalog/applause/application';
import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';
import {
  createUpstashRedisStoreFromClient,
  readRedisRestConfig,
} from '@/platform/redis/server';
import { LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT } from './scripts/__fixtures__/legacy-three-key-write';
import {
  APPLAUSE_GLOBAL_LIMIT_FIELDS,
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplauseWriteKeysFor,
  type ApplauseStorageKeyspace,
} from './storage-keys';
import { ApplauseStorageError, RedisApplauseRepository } from './repository';
import { createAccountDayState } from './account-day-state';
import { APPLAUSE_QUOTA_SCRIPT } from './scripts/quota';
import { APPLAUSE_WRITE_SCRIPT } from './scripts/write';
import { APPLAUSE_GLOBAL_LIMIT_RETIREMENT_SENTINEL } from './scripts/contracts';
import {
  applauseWriteResultSchema,
  encodeApplauseWriteCommand,
} from './scripts/script-protocol';
import {
  globalLimiterStateCodec,
  sourceLimiterStateCodec,
} from './scripts/state-codecs';

const providerEnabled = process.env.DAOYUAN_TEST_APPLAUSE_REDIS === '1';

const describeProvider = providerEnabled ? describe : describe.skip;

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describeProvider('Upstash applause repository provider contract', () => {
  const periods = getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z'));
  const sourceIdentifiers = [
    'concurrent-a',
    'concurrent-b',
    'rate-source',
    'corrupt-source',
    'cache-source',
    'sliding-source',
    'global-limit-source',
    'global-corrupt-source',
    'global-expired-source',
    'legacy-global-source',
    'retired-writer-source',
    'global-delta-source',
    'peer-delta-source',
    'corrupt-limiter-source',
    'peer-later-deny-source',
    'soft-210-source',
    'batch-too-large-source',
    'quota-read-source',
    'account-corrupt-source',
    'account-wrongtype-source',
    'source-wrongtype-source',
    'quota-cache-source',
    'expired-account-source',
    'concurrent-threshold-source-a',
    'concurrent-threshold-source-b',
    'concurrent-threshold-account',
    'soft-299-source',
    'character-migration-source',
    'character-soft-source',
    'character-mixed-source',
    'character-wrongtype-source',
  ];
  let redis: Redis;
  let keyspace: ApplauseStorageKeyspace;
  let providerRoot: string;
  let legacyGlobalLimitKey: string;

  beforeAll(() => {
    const config = readRedisRestConfig(process.env);
    redis = new Redis({
      ...config,
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
    providerRoot = `applause:provider-test:${randomUUID()}`;
    keyspace = createApplauseStorageKeyspace('development', providerRoot);
    legacyGlobalLimitKey = getApplauseLegacyGlobalLimiterKey('development', providerRoot);
  });

  afterAll(async () => {
    if (!redis || !keyspace) return;
    const keys = [
      keyspace.counts,
      legacyGlobalLimitKey,
      ...sourceIdentifiers.map((source) => keyspace.sourceLimit(source)),
      ...sourceIdentifiers.map((source) => keyspace.accountDayLimit(source)),
    ];
    try {
      await redis.del(...keys);
      const remaining = await redis.exists(...keys);
      if (remaining !== 0) throw new Error('Provider test keys remain');
    } catch {
      throw new Error(`Redis provider cleanup failed for namespace ${providerRoot}`);
    }
  });

  function repository(
    script = APPLAUSE_WRITE_SCRIPT,
    quotaScript = APPLAUSE_QUOTA_SCRIPT,
  ): RedisApplauseRepository {
    return new RedisApplauseRepository(createUpstashRedisStoreFromClient(redis), {
      keyspace,
      writeScript: script,
      quotaScript,
    });
  }

  async function redisTimeMs(): Promise<number> {
    const [seconds, microseconds] = await redis.time();
    return seconds * 1_000 + Math.floor(microseconds / 1_000);
  }

  async function redisTimeWithWindowMargin(
    windowMs: number,
    minimumRemainingMs: number,
  ): Promise<number> {
    let nowMs = await redisTimeMs();
    const remainingMs = windowMs - (nowMs % windowMs);
    if (remainingMs <= minimumRemainingMs) {
      await new Promise<void>((resolveDelay) => {
        setTimeout(resolveDelay, remainingMs + 50);
      });
      nowMs = await redisTimeMs();
    }
    return nowMs;
  }

  async function currentGlobalBucket(): Promise<number> {
    const nowMs = await redisTimeWithWindowMargin(60_000, 5_000);
    return Math.floor(nowMs / 60_000);
  }

  async function currentAccountDay(): Promise<{
    bucket: number;
    nowMs: number;
    resetAtMs: number;
    ttlMs: number;
  }> {
    const nowMs = await redisTimeMs();
    const bucket = Math.floor((nowMs + 28_800_000) / 86_400_000);
    const resetAtMs = (bucket + 1) * 86_400_000 - 28_800_000;
    return { bucket, nowMs, resetAtMs, ttlMs: resetAtMs - nowMs + 1_000 };
  }

  async function clearGlobalFields(): Promise<void> {
    await redis.hdel(keyspace.counts, ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS));
  }

  async function readGlobalState(): Promise<{
    bucket: number;
    writes: number;
    deltas: number;
  } | null> {
    const global = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    );
    const raw = global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.state];
    if (raw === null || raw === undefined) return null;
    return globalLimiterStateCodec.decode(raw).data;
  }

  it('atomically combines concurrent increments through the real Lua runtime', async () => {
    const store = repository();
    const characterId = 9_000_001;
    const results = await Promise.all([
      store.apply([{ characterId, delta: 3 }], periods, {
        sourceIdentifier: sourceIdentifiers[0],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[0],
      }),
      store.apply([{ characterId, delta: 4 }], periods, {
        sourceIdentifier: sourceIdentifiers[1],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[1],
      }),
    ]);

    expect(results.every((result) => result.kind === 'applied')).toBe(true);
    await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
      [characterId, {
        day: 7,
        week: 7,
        month: 7,
        year: 7,
        total: 7,
      }],
    ]));
  });

  it('reads missing and current quota state without creating or extending the key', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[17];
    const accountKey = keyspace.accountDayLimit(identifier);
    const before = await redisTimeMs();
    const missing = await store.readQuota(identifier);
    const after = await redisTimeMs();
    expect(missing).toEqual({
      appliedDelta: 0,
      characters: [],
      redisNowMs: expect.any(Number),
      resetAtMs: expect.any(Number),
    });
    expect(missing.redisNowMs).toBeGreaterThanOrEqual(before);
    expect(missing.redisNowMs).toBeLessThanOrEqual(after);
    expect(await redis.exists(accountKey)).toBe(0);

    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 27], { px: day.ttlMs });
    const ttlBefore = await redis.pttl(accountKey);
    await expect(store.readQuota(identifier)).resolves.toEqual({
      appliedDelta: 27,
      characters: [],
      redisNowMs: expect.any(Number),
      resetAtMs: day.resetAtMs,
    });
    const ttlAfter = await redis.pttl(accountKey);
    expect(ttlAfter).toBeGreaterThan(0);
    expect(ttlAfter).toBeLessThanOrEqual(ttlBefore);
  });

  it('reads legacy v1 without writes and lazily migrates it after an admitted write', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[27];
    const characterId = 9_000_027;
    const accountKey = keyspace.accountDayLimit(identifier);
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 50], { px: day.ttlMs });

    await expect(store.readQuota(identifier, characterId)).resolves.toEqual({
      appliedDelta: 50,
      characters: [{ characterId, appliedDelta: 0 }],
      redisNowMs: expect.any(Number),
      resetAtMs: day.resetAtMs,
    });
    await expect(redis.get(accountKey)).resolves.toEqual([1, day.bucket, 50]);

    await expect(store.apply([{ characterId, delta: 30 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'applied',
      quota: expect.objectContaining({
        appliedDelta: 80,
        characters: [{ characterId, appliedDelta: 30 }],
      }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      80,
      { [characterId]: 30 },
    ));
    const migratedTtl = await redis.pttl(accountKey);
    await expect(store.readQuota(identifier, characterId)).resolves.toEqual({
      appliedDelta: 80,
      characters: [{ characterId, appliedDelta: 30 }],
      redisNowMs: expect.any(Number),
      resetAtMs: day.resetAtMs,
    });
    expect(await redis.pttl(accountKey)).toBeLessThanOrEqual(migratedTtl);
  });

  it('admits 79 + 100 for one character, then rejects the next batch', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[28];
    const characterId = 9_000_028;
    const accountKey = keyspace.accountDayLimit(identifier);
    const day = await currentAccountDay();
    await redis.set(accountKey, createAccountDayState(day.bucket, 79, {
      [characterId]: 79,
    }), { px: day.ttlMs });

    await expect(store.apply([{ characterId, delta: 100 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'applied',
      quota: expect.objectContaining({
        appliedDelta: 179,
        characters: [{ characterId, appliedDelta: 179 }],
      }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      179,
      { [characterId]: 179 },
    ));

    await expect(store.apply([{ characterId, delta: 1 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'quota-rate-limited',
      quota: expect.objectContaining({
        appliedDelta: 179,
        characters: [{ characterId, appliedDelta: 179 }],
      }),
    }));
  });

  it('rejects a mixed batch before any limiter or count mutation when one character is exhausted', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[29];
    const exhaustedCharacterId = 9_000_029;
    const availableCharacterId = 9_000_030;
    const accountKey = keyspace.accountDayLimit(identifier);
    const sourceKey = keyspace.sourceLimit(identifier);
    const day = await currentAccountDay();
    await redis.set(
      accountKey,
      createAccountDayState(day.bucket, 80, { [exhaustedCharacterId]: 80 }),
      { px: day.ttlMs },
    );
    const globalBefore = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    );

    await expect(store.apply([
      { characterId: exhaustedCharacterId, delta: 1 },
      { characterId: availableCharacterId, delta: 5 },
    ], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'quota-rate-limited',
      quota: expect.objectContaining({
        appliedDelta: 80,
        characters: [
          { characterId: exhaustedCharacterId, appliedDelta: 80 },
          { characterId: availableCharacterId, appliedDelta: 0 },
        ],
      }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      80,
      { [exhaustedCharacterId]: 80 },
    ));
    await expect(redis.get(sourceKey)).resolves.toBeNull();
    await expect(redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    )).resolves.toEqual(globalBefore);
    await expect(store.readRankings([
      exhaustedCharacterId,
      availableCharacterId,
    ], periods)).resolves.toEqual(new Map([
      [exhaustedCharacterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      [availableCharacterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
    ]));
  });

  it('admits a whole 190 + 20 batch, then rejects the next batch without writes', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[15];
    const accountKey = keyspace.accountDayLimit(identifier);
    const characterId = 9_000_015;
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 190], { px: day.ttlMs });

    const applied = await store.apply([{ characterId, delta: 20 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    });
    expect(applied).toEqual(expect.objectContaining({
      kind: 'applied',
      quota: expect.objectContaining({ appliedDelta: 210, resetAtMs: day.resetAtMs }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      210,
      { [characterId]: 20 },
    ));
    const sourceBefore = await redis.get(keyspace.sourceLimit(identifier));
    const globalBefore = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    );

    await expect(store.apply([{ characterId, delta: 1 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'quota-rate-limited',
      quota: expect.objectContaining({ appliedDelta: 210, resetAtMs: day.resetAtMs }),
    }));
    await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
      [characterId, { day: 20, week: 20, month: 20, year: 20, total: 20 }],
    ]));
    await expect(redis.get(keyspace.sourceLimit(identifier))).resolves.toEqual(sourceBefore);
    await expect(redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    )).resolves.toEqual(globalBefore);
  });

  it('allows the current writer maximum 199 + 100 terminal state of 299', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[26];
    const accountKey = keyspace.accountDayLimit(identifier);
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 199], { px: day.ttlMs });
    const increments = [{ characterId: 9_000_026, delta: 100 }];

    await expect(store.apply(increments, periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'applied',
      quota: expect.objectContaining({ appliedDelta: 299 }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      299,
      { [increments[0].characterId]: 100 },
    ));
  });

  it('rejects an internal batch above the current 100-delta contract', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[16];
    const accountKey = keyspace.accountDayLimit(identifier);
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 199], { px: day.ttlMs });
    const increments = [
      { characterId: 9_000_016, delta: 100 },
      { characterId: 9_000_017, delta: 100 },
    ];

    await expect(store.apply(increments, periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(redis.get(accountKey)).resolves.toEqual([1, day.bucket, 199]);
    const pttl = await redis.pttl(accountKey);
    expect(pttl).toBeGreaterThan(0);
    expect(pttl).toBeLessThanOrEqual(day.ttlMs);
  });

  it('serializes concurrent batches at the account threshold', async () => {
    const store = repository();
    const accountIdentifier = sourceIdentifiers[25];
    const accountKey = keyspace.accountDayLimit(accountIdentifier);
    const characterId = 9_000_021;
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket, 199], { px: day.ttlMs });

    const results = await Promise.all([
      store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[23],
        sourceUnknown: false,
        accountIdentifier,
      }),
      store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[24],
        sourceUnknown: false,
        accountIdentifier,
      }),
    ]);
    expect(results.map(({ kind }) => kind).sort()).toEqual([
      'applied',
      'quota-rate-limited',
    ]);
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      200,
      { [characterId]: 1 },
    ));
    await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
      [characterId, { day: 1, week: 1, month: 1, year: 1, total: 1 }],
    ]));
  });

  it('treats an expired account bucket as zero even when its old delta is corrupt', async () => {
    const store = repository();
    const identifier = sourceIdentifiers[22];
    const accountKey = keyspace.accountDayLimit(identifier);
    const characterId = 9_000_022;
    const day = await currentAccountDay();
    await redis.set(accountKey, [1, day.bucket - 1, 'corrupt-old-delta'], { px: day.ttlMs });

    await expect(store.readQuota(identifier)).resolves.toEqual(expect.objectContaining({
      appliedDelta: 0,
      resetAtMs: day.resetAtMs,
    }));
    await expect(redis.get(accountKey)).resolves.toEqual([
      1, day.bucket - 1, 'corrupt-old-delta',
    ]);
    await expect(store.apply([{ characterId, delta: 2 }], periods, {
      sourceIdentifier: identifier,
      sourceUnknown: false,
      accountIdentifier: identifier,
    })).resolves.toEqual(expect.objectContaining({
      kind: 'applied',
      quota: expect.objectContaining({ appliedDelta: 2 }),
    }));
    await expect(redis.get(accountKey)).resolves.toEqual(createAccountDayState(
      day.bucket,
      2,
      { [characterId]: 2 },
    ));
  });

  it('fails closed for corrupt account envelopes or WRONGTYPE account/source state', async () => {
    const store = repository();
    const corruptIdentifier = sourceIdentifiers[18];
    const accountWrongType = sourceIdentifiers[19];
    const sourceWrongType = sourceIdentifiers[20];
    const characterWrongType = sourceIdentifiers[30];
    const characterIds = [9_000_018, 9_000_019, 9_000_020, 9_000_031];
    const day = await currentAccountDay();

    await redis.set(
      keyspace.accountDayLimit(corruptIdentifier),
      [1, day.bucket, 400],
      { px: day.ttlMs },
    );
    await expect(store.readQuota(corruptIdentifier)).rejects.toBeInstanceOf(ApplauseStorageError);
    await expect(store.apply([{ characterId: characterIds[0], delta: 1 }], periods, {
      sourceIdentifier: corruptIdentifier,
      sourceUnknown: false,
      accountIdentifier: corruptIdentifier,
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    const accountKey = keyspace.accountDayLimit(accountWrongType);
    await redis.hset(accountKey, { wrong: 'type' });
    await expect(store.apply([{ characterId: characterIds[1], delta: 1 }], periods, {
      sourceIdentifier: accountWrongType,
      sourceUnknown: false,
      accountIdentifier: accountWrongType,
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    await redis.set(keyspace.accountDayLimit(characterWrongType), {
      schemaVersion: 2,
      data: {
        dayBucket: day.bucket,
        accountAppliedDelta: 1,
        characterAppliedDeltas: 'wrong-type',
      },
    }, { px: day.ttlMs });
    await expect(store.apply([{ characterId: characterIds[3], delta: 1 }], periods, {
      sourceIdentifier: characterWrongType,
      sourceUnknown: false,
      accountIdentifier: characterWrongType,
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    const sourceKey = keyspace.sourceLimit(sourceWrongType);
    await redis.set(
      keyspace.accountDayLimit(sourceWrongType),
      [1, day.bucket, 0],
      { px: day.ttlMs },
    );
    await redis.hset(sourceKey, { wrong: 'type' });
    await expect(store.apply([{ characterId: characterIds[2], delta: 1 }], periods, {
      sourceIdentifier: sourceWrongType,
      sourceUnknown: false,
      accountIdentifier: sourceWrongType,
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    await expect(store.readRankings(characterIds, periods)).resolves.toEqual(new Map(
      characterIds.map((characterId) => [
        characterId,
        { day: 0, week: 0, month: 0, year: 0, total: 0 },
      ]),
    ));
  });

  it('enforces the source request limit using Redis execution time', async () => {
    const store = repository();
    const characterId = 9_000_002;
    const sourceIdentifier = sourceIdentifiers[2];
    const nowMs = await redisTimeWithWindowMargin(10_000, 2_000);
    const bucket10s = Math.floor(nowMs / 10_000);
    const bucket10m = Math.floor(nowMs / 600_000);
    const bucket24h = Math.floor(nowMs / 86_400_000);
    await redis.set(keyspace.sourceLimit(sourceIdentifier), [
      1,
      bucket10s, 24, bucket10s - 1, 0,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10m, 0, bucket10m - 1, 0,
      bucket24h, 0, bucket24h - 1, 0,
    ], { px: 172_801_000 });

    await expect(store.apply(
      [{ characterId, delta: 1 }],
      periods,
      { sourceIdentifier, sourceUnknown: false, accountIdentifier: sourceIdentifier },
    )).resolves.toEqual(expect.objectContaining({
      kind: 'source-rate-limited',
      retryAfterMs: expect.any(Number),
    }));
  });

  it('does not partially update counts when one stored field is corrupt', async () => {
    const store = repository();
    const characterId = 9_000_003;
    const fields = getApplauseCountFields(characterId, periods);
    await redis.hset(keyspace.counts, {
      [fields[0]]: '-1',
      [fields[4]]: '8',
    });

    await expect(store.apply([{ characterId, delta: 2 }], periods, {
      sourceIdentifier: sourceIdentifiers[3],
      sourceUnknown: false,
      accountIdentifier: sourceIdentifiers[3],
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    const stored = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      fields[0],
      fields[4],
    );
    expect(String(stored?.[fields[0]])).toBe('-1');
    expect(String(stored?.[fields[4]])).toBe('8');
  });

  it('does not burn source or global limiters when a character count field is corrupt', async () => {
    const store = repository();
    const characterId = 9_000_013;
    const sourceIdentifier = sourceIdentifiers[13];
    const sourceKey = keyspace.sourceLimit(sourceIdentifier);
    const fields = getApplauseCountFields(characterId, periods);
    const nowMs = await redisTimeWithWindowMargin(10_000, 2_000);
    const bucket10s = Math.floor(nowMs / 10_000);
    const bucket10m = Math.floor(nowMs / 600_000);
    const bucket24h = Math.floor(nowMs / 86_400_000);
    const sourceState = [
      1,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10m, 0, bucket10m - 1, 0,
      bucket24h, 0, bucket24h - 1, 0,
    ];
    await redis.set(sourceKey, sourceState, { px: 172_801_000 });
    await redis.hset(keyspace.counts, {
      [fields[0]]: '-1',
      [fields[4]]: '3',
    });
    await clearGlobalFields();

    await expect(store.apply([{ characterId, delta: 1 }], periods, {
      sourceIdentifier,
      sourceUnknown: false,
      accountIdentifier: sourceIdentifier,
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    await expect(redis.get(sourceKey)).resolves.toEqual(sourceState);
    const global = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
    );
    expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket] ?? null).toBeNull();
    expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.writes] ?? null).toBeNull();
    expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas] ?? null).toBeNull();
  });

  it('does not charge longer peer delta windows when the 10s delta window denies', async () => {
    const store = repository();
    const characterId = 9_000_012;
    const sourceIdentifier = sourceIdentifiers[12];
    const sourceKey = keyspace.sourceLimit(sourceIdentifier);
    const nowMs = await redisTimeWithWindowMargin(10_000, 2_000);
    const bucket10s = Math.floor(nowMs / 10_000);
    const bucket10m = Math.floor(nowMs / 600_000);
    const bucket24h = Math.floor(nowMs / 86_400_000);
    // Source write empty; 10s delta exhausted; 10m/24h empty.
    const sourceState = [
      1,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10s, 300, bucket10s - 1, 0,
      bucket10m, 0, bucket10m - 1, 0,
      bucket24h, 0, bucket24h - 1, 0,
    ];
    await redis.set(sourceKey, sourceState, { px: 172_801_000 });
    await clearGlobalFields();

    await expect(store.apply(
      [{ characterId, delta: 1 }],
      periods,
      { sourceIdentifier, sourceUnknown: false, accountIdentifier: sourceIdentifier },
    )).resolves.toEqual(expect.objectContaining({
      kind: 'source-rate-limited',
      retryAfterMs: expect.any(Number),
    }));

    const stored = sourceLimiterStateCodec.decode(await redis.get(sourceKey)).data;
    expect(stored.write10s.currentValue).toBe(1); // prior-stage source write charged
    expect(stored.delta10s.currentValue).toBe(300); // denying peer unchanged
    expect(stored.delta10m.currentValue).toBe(0); // longer peer uncharged
    expect(stored.delta24h.currentValue).toBe(0);
    const global = await readGlobalState();
    // Global write stage ran and was charged before source-delta denial.
    expect(global?.writes).toBe(1);
  });

  it('does not charge an earlier peer when a later peer delta window denies', async () => {
    // Critical historical bug: sequential consume charged 10s (allow) then 10m denied
    // still persisted the 10s charge. prepare-all must leave 10s uncharged.
    const store = repository();
    const characterId = 9_000_014;
    const sourceIdentifier = sourceIdentifiers[14];
    const sourceKey = keyspace.sourceLimit(sourceIdentifier);
    const nowMs = await redisTimeWithWindowMargin(10_000, 2_000);
    const bucket10s = Math.floor(nowMs / 10_000);
    const bucket10m = Math.floor(nowMs / 600_000);
    const bucket24h = Math.floor(nowMs / 86_400_000);
    // 10s empty (would allow); 10m full (denies); 24h empty.
    const sourceState = [
      1,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10m, 3_000, bucket10m - 1, 0,
      bucket24h, 0, bucket24h - 1, 0,
    ];
    await redis.set(sourceKey, sourceState, { px: 172_801_000 });
    await clearGlobalFields();

    await expect(store.apply(
      [{ characterId, delta: 1 }],
      periods,
      { sourceIdentifier, sourceUnknown: false, accountIdentifier: sourceIdentifier },
    )).resolves.toEqual(expect.objectContaining({
      kind: 'source-rate-limited',
      retryAfterMs: expect.any(Number),
    }));

    const stored = sourceLimiterStateCodec.decode(await redis.get(sourceKey)).data;
    expect(stored.write10s.currentValue).toBe(1); // source write prior stage charged
    expect(stored.delta10s.currentValue).toBe(0); // earlier peer stays uncharged
    expect(stored.delta10m.currentValue).toBe(3_000); // denying window unchanged
    expect(stored.delta24h.currentValue).toBe(0);
  });

  it('stores global fixed windows in reserved count fields and rejects at the request limit', async () => {
    const store = repository();
    const characterId = 9_000_007;
    const bucket = await currentGlobalBucket();
    try {
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: bucket,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.writes]: 2_000,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 0,
      });

      await expect(store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[6],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[6],
      })).resolves.toEqual(expect.objectContaining({
        kind: 'global-rate-limited',
        retryAfterMs: expect.any(Number),
      }));

      const global = await redis.hmget<Record<string, unknown>>(
        keyspace.counts,
        ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
      );
      expect(globalLimiterStateCodec.decode(
        global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.state],
      ).data).toEqual({ bucket, writes: 2_001, deltas: 0 });
      expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]).toBe(
        APPLAUSE_GLOBAL_LIMIT_RETIREMENT_SENTINEL,
      );
      expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.writes] ?? null).toBeNull();
      expect(global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas] ?? null).toBeNull();
      await expect(repository().readRankings([characterId], periods)).resolves.toEqual(new Map([
        [characterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      ]));
    } finally {
      await clearGlobalFields();
    }
  });

  it('fails closed for corrupt, partial, or future global metadata without changing counts', async () => {
    const store = repository();
    const characterId = 9_000_008;
    const bucket = await currentGlobalBucket();
    try {
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: bucket,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.writes]: 'invalid',
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 0,
      });

      await expect(store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[7],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[7],
      })).rejects.toBeInstanceOf(ApplauseStorageError);
      await expect(repository().readRankings([characterId], periods)).resolves.toEqual(new Map([
        [characterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      ]));

      await clearGlobalFields();
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: bucket,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 0,
      });
      await expect(store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[7],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[7],
      })).rejects.toBeInstanceOf(ApplauseStorageError);

      await clearGlobalFields();
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: bucket + 1,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.writes]: 0,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 0,
      });
      await expect(store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[7],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[7],
      })).rejects.toBeInstanceOf(ApplauseStorageError);
      await expect(repository().readRankings([characterId], periods)).resolves.toEqual(new Map([
        [characterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      ]));
    } finally {
      await clearGlobalFields();
    }
  });

  it('persists conservative global accounting when the delta limit rejects a batch', async () => {
    const store = repository();
    const characterId = 9_000_011;
    const bucket = await currentGlobalBucket();
    try {
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: bucket,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.writes]: 0,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 100_000,
      });

      await expect(store.apply([{ characterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[11],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[11],
      })).resolves.toEqual(expect.objectContaining({
        kind: 'global-rate-limited',
        retryAfterMs: expect.any(Number),
      }));

      const global = await redis.hmget<Record<string, unknown>>(
        keyspace.counts,
        ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
      );
      expect(globalLimiterStateCodec.decode(
        global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.state],
      ).data).toEqual({ bucket, writes: 1, deltas: 100_001 });
      await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
        [characterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      ]));
    } finally {
      await clearGlobalFields();
    }
  });

  it('resets expired global metadata before validating stale counters', async () => {
    const store = repository();
    const characterId = 9_000_009;
    const currentBucket = await currentGlobalBucket();
    try {
      await redis.hset(keyspace.counts, {
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.bucket]: currentBucket - 1,
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.writes]: 'invalid',
        [APPLAUSE_GLOBAL_LIMIT_FIELDS.deltas]: 'invalid',
      });

      await expect(store.apply([{ characterId, delta: 2 }], periods, {
        sourceIdentifier: sourceIdentifiers[8],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[8],
      })).resolves.toEqual(expect.objectContaining({ kind: 'applied' }));

      const global = await redis.hmget<Record<string, unknown>>(
        keyspace.counts,
        ...Object.values(APPLAUSE_GLOBAL_LIMIT_FIELDS),
      );
      expect(globalLimiterStateCodec.decode(
        global?.[APPLAUSE_GLOBAL_LIMIT_FIELDS.state],
      ).data).toEqual({ bucket: currentBucket, writes: 1, deltas: 2 });
    } finally {
      await clearGlobalFields();
    }
  });

  it('retirement fence lets the new writer proceed and permanently fails the old writer closed', async () => {
    const store = repository();
    const currentCharacterId = 9_000_010;
    const legacyCharacterId = 9_000_012;
    const legacySourceIdentifier = sourceIdentifiers[10];
    const legacySourceKey = keyspace.sourceLimit(legacySourceIdentifier);
    try {
      await expect(retireApplauseLegacyGlobalLimiter(
        redis,
        'development',
        providerRoot,
      )).resolves.toEqual({
        key: legacyGlobalLimitKey,
        value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
        pttl: -1,
      });
      await expect(redis.get(legacyGlobalLimitKey))
        .resolves.toBe(APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL);
      await expect(redis.pttl(legacyGlobalLimitKey)).resolves.toBe(-1);

      await expect(store.apply([{ characterId: currentCharacterId, delta: 1 }], periods, {
        sourceIdentifier: sourceIdentifiers[9],
        sourceUnknown: false,
        accountIdentifier: sourceIdentifiers[9],
      })).resolves.toEqual(expect.objectContaining({ kind: 'applied' }));
      await expect(redis.get(legacyGlobalLimitKey))
        .resolves.toBe(APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL);
      await expect(redis.pttl(legacyGlobalLimitKey)).resolves.toBe(-1);

      const nowMs = await redisTimeMs();
      const bucket10s = Math.floor(nowMs / 10_000);
      const bucket10m = Math.floor(nowMs / 600_000);
      const bucket24h = Math.floor(nowMs / 86_400_000);
      const legacySourceState = [
        1,
        bucket10s, 0, bucket10s - 1, 0,
        bucket10s, 0, bucket10s - 1, 0,
        bucket10m, 0, bucket10m - 1, 0,
        bucket24h, 0, bucket24h - 1, 0,
      ];
      await redis.set(legacySourceKey, legacySourceState, { px: 172_801_000 });

      const legacyResult = await createUpstashRedisStoreFromClient(redis)
        .createScript(LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT).execute(
        [keyspace.counts, legacySourceKey, legacyGlobalLimitKey],
        [
          '24', '300', '3000', '20000',
          periods.day, periods.week, periods.month, periods.year,
          String(legacyCharacterId), '1',
        ],
      );

      expect(legacyResult).toEqual([-1]);
      await expect(store.readRankings([legacyCharacterId], periods)).resolves.toEqual(new Map([
        [legacyCharacterId, { day: 0, week: 0, month: 0, year: 0, total: 0 }],
      ]));
      await expect(redis.get(legacySourceKey)).resolves.toEqual(legacySourceState);
      await expect(redis.get(legacyGlobalLimitKey))
        .resolves.toBe(APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL);
      await expect(redis.pttl(legacyGlobalLimitKey)).resolves.toBe(-1);
    } finally {
      await redis.del(legacyGlobalLimitKey);
      await clearGlobalFields();
    }
    await expect(redis.exists(legacyGlobalLimitKey)).resolves.toBe(0);
  });

  it('falls back once for a unique script cache miss and uses EVALSHA afterward', async () => {
    const uniqueScript = `${APPLAUSE_WRITE_SCRIPT}\n-- provider-cache-${randomUUID()}`;
    const evalsha = vi.spyOn(redis, 'evalsha');
    const evalCommand = vi.spyOn(redis, 'eval');
    try {
      const store = repository(uniqueScript);
      const characterId = 9_000_004;
      const context = { sourceIdentifier: sourceIdentifiers[4], sourceUnknown: false, accountIdentifier: sourceIdentifiers[4] };

      await expect(store.apply([{ characterId, delta: 1 }], periods, context))
        .resolves.toEqual(expect.objectContaining({ kind: 'applied' }));
      await expect(store.apply([{ characterId, delta: 1 }], periods, context))
        .resolves.toEqual(expect.objectContaining({ kind: 'applied' }));

      expect(evalsha).toHaveBeenCalledTimes(2);
      expect(evalCommand).toHaveBeenCalledTimes(1);
      await expect(store.readRankings([characterId], periods)).resolves.toEqual(new Map([
        [characterId, {
          day: 2,
          week: 2,
          month: 2,
          year: 2,
          total: 2,
        }],
      ]));
    } finally {
      evalsha.mockRestore();
      evalCommand.mockRestore();
    }
  });

  it('uses an independent quota script SHA with one cold fallback and warm EVALSHA reads', async () => {
    const uniqueQuotaScript = `${APPLAUSE_QUOTA_SCRIPT}\n-- provider-quota-cache-${randomUUID()}`;
    const evalsha = vi.spyOn(redis, 'evalsha');
    const evalCommand = vi.spyOn(redis, 'eval');
    try {
      const store = repository(APPLAUSE_WRITE_SCRIPT, uniqueQuotaScript);
      const identifier = sourceIdentifiers[21];
      await expect(store.readQuota(identifier)).resolves.toEqual(expect.objectContaining({
        appliedDelta: 0,
      }));
      await expect(store.readQuota(identifier)).resolves.toEqual(expect.objectContaining({
        appliedDelta: 0,
      }));
      expect(evalsha).toHaveBeenCalledTimes(2);
      expect(evalCommand).toHaveBeenCalledTimes(1);
      expect(await redis.exists(keyspace.accountDayLimit(identifier))).toBe(0);
    } finally {
      evalsha.mockRestore();
      evalCommand.mockRestore();
    }
  });

  it('returns the exact two-bucket 24h retry from Redis execution time', async () => {
    const sourceIdentifier = sourceIdentifiers[5];
    const sourceKey = keyspace.sourceLimit(sourceIdentifier);
    const window24h = 86_400_000;
    const increment = 100;
    const sourceLimit = 5_000;
    const [seconds, microseconds] = await redis.time();
    const beforeMs = seconds * 1_000 + Math.floor(microseconds / 1_000);
    const bucket10s = Math.floor(beforeMs / 10_000);
    const bucket10m = Math.floor(beforeMs / 600_000);
    const bucket24h = Math.floor(beforeMs / window24h);
    const sourceState = [
      1,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10s, 0, bucket10s - 1, 0,
      bucket10m, 0, bucket10m - 1, 0,
      bucket24h, 5_000, bucket24h - 1, 0,
    ];
    await redis.set(sourceKey, sourceState, { px: 172_801_000 });
    await expect(redis.get(sourceKey)).resolves.toEqual(sourceState);

    const result = await createUpstashRedisStoreFromClient(redis)
      .createScript(APPLAUSE_WRITE_SCRIPT).execute(
      getApplauseWriteKeysFor(keyspace, sourceIdentifier, sourceIdentifier),
      [encodeApplauseWriteCommand({
        limits: {
          write10s: 12,
          delta10s: 200,
          delta10m: 1_000,
          delta24h: sourceLimit,
        },
        periods,
        increments: [{ characterId: 9_000_005, delta: increment }],
      })],
    );
    const [afterSeconds, afterMicroseconds] = await redis.time();
    const afterMs = afterSeconds * 1_000 + Math.floor(afterMicroseconds / 1_000);

    const decoded = applauseWriteResultSchema.parse(result).data;
    expect(decoded).toEqual({ kind: 'source-rate-limited', retryAfterMs: expect.any(Number) });
    if (decoded.kind !== 'source-rate-limited') {
      throw new Error('Expected source rate limit');
    }
    const expectedRetryOffset = Math.ceil((increment / sourceLimit) * window24h);
    const expectedRetryAt = (bucket24h + 1) * window24h + expectedRetryOffset;
    const scriptNow = expectedRetryAt - decoded.retryAfterMs;
    expect(scriptNow).toBeGreaterThanOrEqual(beforeMs);
    expect(scriptNow).toBeLessThanOrEqual(afterMs);
  });
});
