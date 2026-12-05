import { describe, expect, it, vi, type Mocked } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import type { RedisStore } from '@daoyuan/redis/server';
import {
  CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT,
  RedisExternalEmbedAttemptRepository,
} from './attempt-repository';

function redisStore(): Mocked<RedisStore> {
  const store = {
    get: vi.fn(async () => null),
    setIfAbsentWithExpiry: vi.fn(async () => true),
    getAndDelete: vi.fn(async () => null),
    hmget: vi.fn(async () => []),
    createScript: vi.fn((source: string) => {
      return {
        execute: vi.fn(async () => (
          source === CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT
            ? DAOYUAN_WIKI_LEGAL_VERSION
            : 1
        )),
      };
    }),
  };
  return store as unknown as Mocked<RedisStore>;
}

describe('Redis external embed Auth attempt repository', () => {
  it('preserves isolated keys, expiry, transition commands, and one-shot reads', async () => {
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

    await expect(repository.claim(attemptId, 'c'.repeat(64))).resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(repository.complete(attemptId, {
      ok: true,
      sessionToken: 'encrypted-session',
    })).resolves.toBe(true);
    expect(store.createScript.mock.results[0]?.value.execute).toHaveBeenCalledWith(
      [
        `daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`,
        `daoyuan:auth:preview:external-embed-attempt-claim:v1:${attemptId}`,
      ],
      [DAOYUAN_WIKI_LEGAL_VERSION, 'c'.repeat(64)],
    );
    expect(store.createScript.mock.results[1]?.value.execute).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:external-embed-attempt:v2:${attemptId}`],
      [JSON.stringify({ ok: true, sessionToken: 'encrypted-session' })],
    );
    for (const [script] of store.createScript.mock.calls) {
      expect(script).toMatch(/^#!lua flags=allow-key-locking\n/u);
    }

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
