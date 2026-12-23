import { describe, expect, it, vi, type Mocked } from 'vitest';
import type { RedisStringStore } from '@daoyuan/redis/server';
import { RedisEmbedGrantRepository } from './grant-repository';

function stringStore(): Mocked<RedisStringStore> {
  const store = {
    get: vi.fn(async (_key: string) => null),
    setIfAbsentWithExpiry: vi.fn(async (
      _key: string,
      _value: unknown,
      _expiry: unknown,
    ) => true),
    getAndDelete: vi.fn(async (_key: string) => null),
  };
  return store as unknown as Mocked<RedisStringStore>;
}

describe('Redis Auth embed grant repository', () => {
  // Frozen bytes of the pre-envelope scalar writer and the shipped v1 envelope writer.
  const frozenLegacyGrantBytes = 'session-token-legacy';
  const frozenGrantEnvelopeV1Json = '{"schemaVersion":1,"data":{"sessionToken":"session-token"}}';

  it('preserves the business keyspace, SET NX EX TTL, and GETDEL semantics', async () => {
    const store = stringStore();
    const repository = new RedisEmbedGrantRepository(store, { environment: 'preview' });

    await expect(repository.storeOneTimeGrant('grant', 'session-token', 300)).resolves.toBe(true);
    expect(store.setIfAbsentWithExpiry).toHaveBeenCalledWith(
      'daoyuan:auth:preview:embed-grant:v1:grant',
      { schemaVersion: 1, data: { sessionToken: 'session-token' } },
      { seconds: 300 },
    );

    store.getAndDelete.mockResolvedValueOnce('session-token');
    await expect(repository.consumeOneTimeGrant('grant')).resolves.toBe('session-token');
    expect(store.getAndDelete).toHaveBeenCalledWith(
      'daoyuan:auth:preview:embed-grant:v1:grant',
    );
  });

  it('reads the shipped scalar and v1 Envelope grant bytes as frozen literals', async () => {
    const store = stringStore();
    const repository = new RedisEmbedGrantRepository(store, { environment: 'preview' });
    store.getAndDelete
      .mockResolvedValueOnce(frozenLegacyGrantBytes)
      .mockResolvedValueOnce(JSON.parse(frozenGrantEnvelopeV1Json));

    await expect(repository.consumeOneTimeGrant('legacy')).resolves.toBe('session-token-legacy');
    await expect(repository.consumeOneTimeGrant('current')).resolves.toBe('session-token');
  });

  it('reads current envelopes, strips additions, and rejects future versions', async () => {
    const store = stringStore();
    const repository = new RedisEmbedGrantRepository(store, { environment: 'preview' });
    store.getAndDelete
      .mockResolvedValueOnce({
        schemaVersion: 1,
        futureRoot: true,
        data: { sessionToken: 'current-token', futureData: true },
      })
      .mockResolvedValueOnce({ schemaVersion: 2, data: { sessionToken: 'future-token' } })
      .mockResolvedValueOnce({ schemaVersion: 1, data: { sessionToken: 'x'.repeat(4_097) } })
      .mockResolvedValueOnce('x'.repeat(4_097));

    await expect(repository.consumeOneTimeGrant('current')).resolves.toBe('current-token');
    await expect(repository.consumeOneTimeGrant('future')).resolves.toBeNull();
    await expect(repository.consumeOneTimeGrant('oversized')).resolves.toBeNull();
    await expect(repository.consumeOneTimeGrant('oversized-legacy')).resolves.toBeNull();
  });
});
