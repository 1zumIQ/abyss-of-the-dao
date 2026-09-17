import { describe, expect, it, vi, type Mocked } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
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
      return {
        execute: vi.fn(async () => (
          source === CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT
            ? DAOYUAN_WIKI_LEGAL_VERSION
            : 1
        )),
      };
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

    await expect(repository.create(
      attemptId,
      digest,
      DAOYUAN_WIKI_LEGAL_VERSION,
      300,
    )).resolves.toBe(true);
    expect(store.setIfAbsentWithExpiry).toHaveBeenCalledWith(
      `daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`,
      {
        schemaVersion: 2,
        data: {
          status: 'created',
          secretDigest: digest,
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        },
      },
      { seconds: 300 },
    );
    expect(store.sources).toEqual([
      CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
      COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
    ]);
    expect(store.sources.every((source) => source.includes("'KEEPTTL'"))).toBe(true);

    await expect(repository.claim(attemptId)).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(repository.complete(attemptId, {
      ok: true,
      sessionToken: 'encrypted-session',
    })).resolves.toBe(true);
    expect(store.createScript.mock.results[0]?.value.execute).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`],
      [DAOYUAN_WIKI_LEGAL_VERSION],
    );
    expect(store.createScript.mock.results[1]?.value.execute).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`],
      [JSON.stringify({ ok: true, sessionToken: 'encrypted-session' })],
    );

    store.getAndDelete.mockResolvedValueOnce({
      schemaVersion: 2,
      data: {
        status: 'completed',
        secretDigest: digest,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        result: { ok: false, error: 'cancelled' },
      },
    });
    await expect(repository.consume(attemptId)).resolves.toEqual({
      status: 'completed',
      secretDigest: digest,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      result: { ok: false, error: 'cancelled' },
    });
    expect(store.getAndDelete).toHaveBeenCalledWith(
      `daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`,
    );
  });

  it('reads the shipped v2 attempt state bytes as frozen literals', async () => {
    // Frozen bytes of the release-revision Redis writer (schema v2, strict key sets).
    const frozenCreatedStateJson =
      '{"schemaVersion":2,"data":{"status":"created","secretDigest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","legalVersion":"2026-08-28"}}';
    const frozenCompletedStateJson =
      '{"schemaVersion":2,"data":{"status":"completed","secretDigest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","legalVersion":"2026-08-28","result":{"ok":true,"sessionToken":"encrypted-session"}}}';

    const store = redisStore();
    const repository = new RedisExternalEmbedAttemptRepository(store, { environment: 'preview' });
    store.get
      .mockResolvedValueOnce(JSON.parse(frozenCreatedStateJson))
      .mockResolvedValueOnce(JSON.parse(frozenCompletedStateJson));
    await expect(repository.read('a'.repeat(32))).resolves.toEqual({
      status: 'created',
      secretDigest: 'b'.repeat(64),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    await expect(repository.read('a'.repeat(32))).resolves.toEqual({
      status: 'completed',
      secretDigest: 'b'.repeat(64),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      result: { ok: true, sessionToken: 'encrypted-session' },
    });
  });

  it('strips additions and rejects malformed or future persisted state', async () => {
    const store = redisStore();
    const repository = new RedisExternalEmbedAttemptRepository(store, { environment: 'production' });
    store.get
      .mockResolvedValueOnce({
        schemaVersion: 1,
        extra: true,
        data: {
          status: 'started',
          secretDigest: 'c'.repeat(64),
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
          extra: true,
        },
      })
      .mockResolvedValueOnce({
        schemaVersion: 3,
        data: {
          status: 'started',
          secretDigest: 'c'.repeat(64),
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        },
      });

    await expect(repository.read('a'.repeat(32))).resolves.toBeNull();
    await expect(repository.read('b'.repeat(32))).resolves.toBeNull();
  });
});
