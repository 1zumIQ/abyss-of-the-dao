/**
 * @jest-environment node
 */

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { Redis } from '@upstash/redis';
import { getBeijingPeriods } from '../../applause/periods';
import { readRedisRestConfig } from '../redis-rest-config';
import {
  createApplauseStorageKeyspace,
  getApplauseCountFields,
  getApplauseWriteKeysFor,
  type ApplauseStorageKeyspace,
} from './storage-keys';
import { ApplauseStorageError, UpstashApplauseRepository } from './store';
import { APPLAUSE_WRITE_SCRIPT } from './write-script';
import { createApplauseWriteExecutor } from './write-script-executor';

const providerEnabled = process.env.DAOYUAN_TEST_APPLAUSE_REDIS === '1';

const describeProvider = providerEnabled ? describe : describe.skip;

describeProvider('Upstash applause repository provider contract', () => {
  const periods = getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z'));
  const sourceIdentifiers = [
    'concurrent-a',
    'concurrent-b',
    'rate-source',
    'corrupt-source',
    'cache-source',
    'sliding-source',
  ];
  let redis: Redis;
  let keyspace: ApplauseStorageKeyspace;

  beforeAll(() => {
    const fileEnv = parseEnv(readFileSync(resolve(process.cwd(), '.env.local'), 'utf8'));
    const config = readRedisRestConfig({ ...fileEnv, ...process.env });
    redis = new Redis({
      ...config,
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
      enableAutoPipelining: false,
      enableTelemetry: false,
    });
    keyspace = createApplauseStorageKeyspace(
      'development',
      `applause:provider-test:${randomUUID()}`,
    );
  });

  afterAll(async () => {
    if (!redis || !keyspace) return;
    const keys = [
      keyspace.counts,
      keyspace.globalLimit,
      ...sourceIdentifiers.map((source) => keyspace.sourceLimit(source)),
    ];
    await Promise.all(keys.map((key) => redis.del(key)));
    await expect(redis.exists(...keys)).resolves.toBe(0);
  });

  function repository(script = APPLAUSE_WRITE_SCRIPT): UpstashApplauseRepository {
    return new UpstashApplauseRepository(redis, {
      keyspace,
      writeExecutor: createApplauseWriteExecutor(redis, script),
    });
  }

  it('atomically combines concurrent increments through the real Lua runtime', async () => {
    const store = repository();
    const characterId = 9_000_001;
    const results = await Promise.all([
      store.apply([{ characterId, delta: 3 }], periods, {
        sourceIdentifier: sourceIdentifiers[0],
        sourceUnknown: false,
      }),
      store.apply([{ characterId, delta: 4 }], periods, {
        sourceIdentifier: sourceIdentifiers[1],
        sourceUnknown: false,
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

  it('enforces the source request limit using Redis execution time', async () => {
    const store = repository();
    const characterId = 9_000_002;
    const results = await Promise.all(Array.from({ length: 25 }, () => store.apply(
      [{ characterId, delta: 1 }],
      periods,
      { sourceIdentifier: sourceIdentifiers[2], sourceUnknown: false },
    )));

    expect(results.filter((result) => result.kind === 'applied')).toHaveLength(24);
    const denial = results.find((result) => result.kind === 'source-rate-limited');
    expect(denial).toEqual(expect.objectContaining({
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
    })).rejects.toBeInstanceOf(ApplauseStorageError);

    const stored = await redis.hmget<Record<string, unknown>>(
      keyspace.counts,
      fields[0],
      fields[4],
    );
    expect(String(stored?.[fields[0]])).toBe('-1');
    expect(String(stored?.[fields[4]])).toBe('8');
  });

  it('falls back once for a unique script cache miss and uses EVALSHA afterward', async () => {
    const uniqueScript = `${APPLAUSE_WRITE_SCRIPT}\n-- provider-cache-${randomUUID()}`;
    const evalsha = jest.spyOn(redis, 'evalsha');
    const evalCommand = jest.spyOn(redis, 'eval');
    try {
      const store = repository(uniqueScript);
      const characterId = 9_000_004;
      const context = { sourceIdentifier: sourceIdentifiers[4], sourceUnknown: false };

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

  it('returns the exact two-bucket 24h retry from Redis execution time', async () => {
    const sourceIdentifier = sourceIdentifiers[5];
    const sourceKey = keyspace.sourceLimit(sourceIdentifier);
    const window24h = 86_400_000;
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

    const result = await createApplauseWriteExecutor(redis).execute(
      getApplauseWriteKeysFor(keyspace, sourceIdentifier),
      [
        '12', '200', '1000', '5000',
        periods.day, periods.week, periods.month, periods.year,
        '9000005', '100', '9000006', '100',
      ],
    );
    const [afterSeconds, afterMicroseconds] = await redis.time();
    const afterMs = afterSeconds * 1_000 + Math.floor(afterMicroseconds / 1_000);

    expect(result).toEqual([0, expect.any(Number)]);
    if (!Array.isArray(result) || typeof result[1] !== 'number') {
      throw new Error('Expected source rate limit');
    }
    const expectedRetryAt = (bucket24h + 1) * window24h + 3_456_000;
    const scriptNow = expectedRetryAt - result[1];
    expect(scriptNow).toBeGreaterThanOrEqual(beforeMs);
    expect(scriptNow).toBeLessThanOrEqual(afterMs);
  });
});
