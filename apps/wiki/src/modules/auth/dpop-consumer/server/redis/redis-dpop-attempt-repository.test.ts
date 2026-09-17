import { describe, expect, it, vi, type Mocked } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  boundDpopAttemptCodec,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import type { RedisStore } from '@/platform/redis/server';
import {
  CLAIM_DPOP_ATTEMPT_SCRIPT,
  COMPLETE_DPOP_ATTEMPT_SCRIPT,
  RedisDpopAttemptRepository,
} from './redis-dpop-attempt-repository';

const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function redisStore(): Mocked<RedisStore> & { sources: string[]; executions: ReturnType<typeof vi.fn>[] } {
  const sources: string[] = [];
  const executions: ReturnType<typeof vi.fn>[] = [];
  const store = {
    sources,
    executions,
    get: vi.fn(async () => null),
    setIfAbsentWithExpiry: vi.fn(async () => true),
    getAndDelete: vi.fn(async () => null),
    hmget: vi.fn(async () => []),
    createScript: vi.fn((source: string) => {
      sources.push(source);
      const execute = vi.fn(async () => 1);
      executions.push(execute);
      return { execute };
    }),
  };
  return store as unknown as Mocked<RedisStore> & {
    sources: string[];
    executions: ReturnType<typeof vi.fn>[];
  };
}

describe('Redis DPoP attempt repository', () => {
  it('persists the current binding Envelope and uses atomic KEEPTTL transitions', async () => {
    const store = redisStore();
    const repository = new RedisDpopAttemptRepository(store, { environment: 'preview' });
    const digest = 'd'.repeat(64);

    await expect(repository.create(ATTEMPT, digest, 300)).resolves.toBe(true);
    expect(store.setIfAbsentWithExpiry).toHaveBeenCalledWith(
      `daoyuan:auth:preview:dpop-attempt:v2:${ATTEMPT.data.attemptId}`,
      {
        schemaVersion: 2,
        data: {
          status: 'created',
          attempt: ATTEMPT,
          secretDigest: digest,
        },
      },
      { seconds: 300 },
    );
    expect(store.sources).toEqual([
      CLAIM_DPOP_ATTEMPT_SCRIPT,
      COMPLETE_DPOP_ATTEMPT_SCRIPT,
    ]);
    expect(store.sources.every((source) => source.includes("'KEEPTTL'"))).toBe(true);

    store.executions[0].mockResolvedValueOnce(JSON.stringify(ATTEMPT));
    await expect(repository.claim(ATTEMPT.data.attemptId)).resolves.toEqual(ATTEMPT);
    expect(store.executions[0]).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:dpop-attempt:v2:${ATTEMPT.data.attemptId}`],
      [ATTEMPT.data.attemptId, DAOYUAN_WIKI_LEGAL_VERSION],
    );

    await expect(repository.complete(
      ATTEMPT,
      { ok: true, grant: 'grant.payload.signature' },
    )).resolves.toBe(true);
    expect(store.executions[1]).toHaveBeenCalledWith(
      [`daoyuan:auth:preview:dpop-attempt:v2:${ATTEMPT.data.attemptId}`],
      [
        JSON.stringify(ATTEMPT),
        JSON.stringify({ ok: true, grant: 'grant.payload.signature' }),
      ],
    );
  });

  it('reads the shipped v2 attempt state and nested binding Envelope as frozen bytes', async () => {
    // Frozen bytes of the release-revision Redis writer (schema v2, strict key sets).
    const frozenBindingEnvelopeJson =
      '{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}}';
    const frozenCreatedStateJson =
      '{"schemaVersion":2,"data":{"status":"created","attempt":{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}},"secretDigest":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}}';
    const frozenCompletedStateJson =
      '{"schemaVersion":2,"data":{"status":"completed","attempt":{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}},"secretDigest":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","result":{"ok":true,"grant":"grant.payload.signature"}}}';

    expect(decodeFrozenBytes(boundDpopAttemptCodec, frozenBindingEnvelopeJson)).toEqual(
      ATTEMPT,
    );

    const store = redisStore();
    const repository = new RedisDpopAttemptRepository(store, { environment: 'preview' });
    store.get
      .mockResolvedValueOnce(JSON.parse(frozenCreatedStateJson))
      .mockResolvedValueOnce(JSON.parse(frozenCompletedStateJson));
    await expect(repository.read('a'.repeat(32))).resolves.toEqual({
      status: 'created',
      attempt: ATTEMPT,
      secretDigest: 'd'.repeat(64),
    });
    await expect(repository.read('a'.repeat(32))).resolves.toEqual({
      status: 'completed',
      attempt: ATTEMPT,
      secretDigest: 'd'.repeat(64),
      result: { ok: true, grant: 'grant.payload.signature' },
    });
  });

  it('rejects future state and mismatched completed binding when reading', async () => {
    const store = redisStore();
    const repository = new RedisDpopAttemptRepository(store, { environment: 'production' });
    store.get
      .mockResolvedValueOnce({
        schemaVersion: 99,
        data: {
          status: 'started',
          attempt: ATTEMPT,
          secretDigest: 'd'.repeat(64),
        },
      })
      .mockResolvedValueOnce({
        schemaVersion: 2,
        data: {
          status: 'completed',
          attempt: {
            ...ATTEMPT,
            data: { ...ATTEMPT.data, jkt: 'wrong' },
          },
          secretDigest: 'd'.repeat(64),
          result: { ok: false, error: 'failed' },
        },
      });

    await expect(repository.read(ATTEMPT.data.attemptId)).resolves.toBeNull();
    await expect(repository.read(ATTEMPT.data.attemptId)).resolves.toBeNull();
  });
});
