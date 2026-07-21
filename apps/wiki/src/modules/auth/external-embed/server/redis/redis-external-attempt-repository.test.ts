import { describe, expect, it, vi, type Mocked } from 'vitest';
import type { RedisStore } from '@/platform/redis/server';
import {
  CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
  COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
  RedisExternalEmbedAttemptRepository,
} from './redis-external-attempt-repository';

function redisStore(): Mocked<RedisStore> & { sources: string[] } {
  const sources: string[] = [];
  const store = {
    sources,
    get: vi.fn(async () => null),
    setIfAbsentWithExpiry: vi.fn(async () => true),
    getAndDelete: vi.fn(async () => null),
    hmget: vi.fn(async () => []),
    createScript: vi.fn((source: string) => {
      sources.push(source);
      return { execute: vi.fn(async () => 1) };
    }),
  };
  return store as unknown as Mocked<RedisStore> & { sources: string[] };
}

describe('Redis external embed Auth attempt repository', () => {
  it('uses an isolated key, SET NX expiry, KEEPTTL transitions, and GETDEL', async () => {
    const store = redisStore();
    const repository = new RedisExternalEmbedAttemptRepository(store, { environment: 'preview' });
    const attemptId = 'a'.repeat(32);
    const digest = 'b'.repeat(64);

    await expect(repository.create(attemptId, digest, 300)).resolves.toBe(true);
    expect(store.setIfAbsentWithExpiry).toHaveBeenCalledWith(
      `daoyuan:auth:preview:external-embed-attempt:v1:${attemptId}`,
      { schemaVersion: 1, data: { status: 'created', secretDigest: digest } },
      { seconds: 300 },
    );
    expect(store.sources).toEqual([
      CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
      COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
    ]);
    expect(store.sources.every((source) => source.includes("'KEEPTTL'"))).toBe(true);

    await expect(repository.claim(attemptId)).resolves.toBe(true);
    await expect(repository.complete(attemptId, {
      ok: true,
      sessionToken: 'encrypted-session',
    })).resolves.toBe(true);
    expect(store.createScript.mock.results[0]?.value.execute).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:external-embed-attempt:v1:${attemptId}`],
      [],
    );
    expect(store.createScript.mock.results[1]?.value.execute).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:external-embed-attempt:v1:${attemptId}`],
      [JSON.stringify({ ok: true, sessionToken: 'encrypted-session' })],
    );

    store.getAndDelete.mockResolvedValueOnce({
      schemaVersion: 1,
      data: {
        status: 'completed',
        secretDigest: digest,
        result: { ok: false, error: 'cancelled' },
      },
    });
    await expect(repository.consume(attemptId)).resolves.toEqual({
      status: 'completed',
      secretDigest: digest,
      result: { ok: false, error: 'cancelled' },
    });
    expect(store.getAndDelete).toHaveBeenCalledWith(
      `daoyuan:auth:preview:external-embed-attempt:v1:${attemptId}`,
    );
  });

  it('strips additions and rejects malformed or future persisted state', async () => {
    const store = redisStore();
    const repository = new RedisExternalEmbedAttemptRepository(store, { environment: 'production' });
    store.get
      .mockResolvedValueOnce({
        schemaVersion: 1,
        extra: true,
        data: { status: 'started', secretDigest: 'c'.repeat(64), extra: true },
      })
      .mockResolvedValueOnce({
        schemaVersion: 2,
        data: { status: 'started', secretDigest: 'c'.repeat(64) },
      });

    await expect(repository.read('a'.repeat(32))).resolves.toBeNull();
    await expect(repository.read('b'.repeat(32))).resolves.toBeNull();
  });
});
