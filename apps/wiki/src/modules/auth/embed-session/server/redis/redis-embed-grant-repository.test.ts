import type { RedisStringStore } from '@/platform/redis/server';
import { RedisEmbedGrantRepository } from './redis-embed-grant-repository';

function stringStore(): jest.Mocked<RedisStringStore> {
  const store = {
    get: jest.fn(async (_key: string) => null),
    setIfAbsentWithExpiry: jest.fn(async (
      _key: string,
      _value: unknown,
      _expiry: unknown,
    ) => true),
    getAndDelete: jest.fn(async (_key: string) => null),
  };
  return store as unknown as jest.Mocked<RedisStringStore>;
}

describe('Redis Auth embed grant repository', () => {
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

  it('reads current envelopes, strips additions, and rejects future versions', async () => {
    const store = stringStore();
    const repository = new RedisEmbedGrantRepository(store, { environment: 'preview' });
    store.getAndDelete
      .mockResolvedValueOnce({
        schemaVersion: 1,
        futureRoot: true,
        data: { sessionToken: 'current-token', futureData: true },
      })
      .mockResolvedValueOnce({ schemaVersion: 2, data: { sessionToken: 'future-token' } });

    await expect(repository.consumeOneTimeGrant('current')).resolves.toBe('current-token');
    await expect(repository.consumeOneTimeGrant('future')).resolves.toBeNull();
  });
});
