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
  type ApplauseStorageKeyspace,
} from './storage-keys';
import { ApplauseStorageError, UpstashApplauseRepository } from './store';

const providerEnabled = process.env.DAOYUAN_TEST_APPLAUSE_REDIS === '1';

const describeProvider = providerEnabled ? describe : describe.skip;

describeProvider('Upstash applause repository provider contract', () => {
  const periods = getBeijingPeriods(new Date('2026-07-10T12:00:00.000Z'));
  const sourceIdentifiers = ['concurrent-a', 'concurrent-b', 'rate-source', 'corrupt-source'];
  let redis: Redis;
  let keyspace: ApplauseStorageKeyspace;

  beforeAll(() => {
    const fileEnv = parseEnv(readFileSync(resolve(process.cwd(), '.env.local'), 'utf8'));
    const config = readRedisRestConfig({ ...fileEnv, ...process.env });
    redis = new Redis({
      ...config,
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(5_000),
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
  });

  function repository(): UpstashApplauseRepository {
    return new UpstashApplauseRepository(redis, { keyspace });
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
    await expect(store.readCharacter(characterId, periods)).resolves.toEqual({
      day: 7,
      week: 7,
      month: 7,
      year: 7,
      total: 7,
    });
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
});
