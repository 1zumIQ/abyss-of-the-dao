import { describe, expect, it, vi, type Mocked } from 'vitest';

import { WIKI_APPLAUSE_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { z } from 'zod';
import type { RedisStore } from '@/platform/redis/server';
import {
  DPOP_RATE_LIMIT_SCRIPT,
  RedisDpopSecurityRepository,
} from './security-repository';

function redisStore(): Mocked<RedisStore> & { execute: ReturnType<typeof vi.fn> } {
  const execute = vi.fn(async () => [1, 60]);
  return {
    execute,
    get: vi.fn(async () => null),
    setIfAbsentWithExpiry: vi.fn(async () => true),
    getAndDelete: vi.fn(async () => null),
    hmget: vi.fn(async () => []),
    createScript: vi.fn(() => ({ execute })),
  } as unknown as Mocked<RedisStore> & { execute: ReturnType<typeof vi.fn> };
}

describe('Redis DPoP replay and rate-limit repository', () => {
  it('claims a hashed proof key with a bounded expiry', async () => {
    const store = redisStore();
    const repository = new RedisDpopSecurityRepository(store, { environment: 'preview' });

    await expect(repository.claimProof(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      'j'.repeat(43),
      'proof_jti_1234567890123456',
      71,
    )).resolves.toBe(true);
    const [key, value, expiry] = store.setIfAbsentWithExpiry.mock.calls[0]!;
    expect(key).toMatch(/^daoyuan:auth:preview:dpop-proof:v1:[a-f0-9]{64}$/u);
    expect(value).toBe('1');
    expect(expiry).toEqual({ seconds: 71 });
    expect(key).not.toContain('proof_jti');
  });

  it('uses separate server-timed resource and exchange windows', async () => {
    const store = redisStore();
    const repository = new RedisDpopSecurityRepository(store, { environment: 'production' });
    store.execute
      .mockResolvedValueOnce([121, 17])
      .mockResolvedValueOnce([1, 60])
      .mockResolvedValueOnce(['bad']);

    await expect(repository.consumeRequest(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      'b'.repeat(64),
      120,
      60,
    )).resolves.toEqual({ allowed: false, retryAfterSeconds: 17 });
    expect(store.execute).toHaveBeenNthCalledWith(1, [
      `daoyuan:auth:production:dpop-rate:v1:${WIKI_APPLAUSE_CONSUMER_POLICY_ID}:${'b'.repeat(64)}`,
    ], ['60']);
    await expect(repository.consumeExchange(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      'b'.repeat(64),
      120,
      60,
    )).resolves.toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(store.execute).toHaveBeenNthCalledWith(2, [
      `daoyuan:auth:production:dpop-exchange-rate:v1:${WIKI_APPLAUSE_CONSUMER_POLICY_ID}:${'b'.repeat(64)}`,
    ], ['60']);
    expect(store.createScript).toHaveBeenCalledWith(DPOP_RATE_LIMIT_SCRIPT);
    await expect(repository.consumeRequest(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      'b'.repeat(64),
      120,
      60,
    )).rejects.toMatchObject({ message: 'DPoP security store unavailable', cause: expect.any(z.ZodError) });
  });
});
