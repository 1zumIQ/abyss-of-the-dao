import { describe, expect, it, vi } from 'vitest';
import { createEmbedGrant, redeemEmbedGrant } from '@daoyuan/auth/wiki/embed-session';
import { createRuntimeEmbedGrantRepository } from './repositories';

const REDIS_ENV = {
  KV_REST_API_URL: 'https://redis.example.com',
  KV_REST_API_TOKEN: 'test-token',
};

describe('runtime Auth embed grant Redis transport', () => {
  it.each([
    {
      operation: 'create',
      run: () => createEmbedGrant(
        'session-token',
        createRuntimeEmbedGrantRepository('development', REDIS_ENV),
      ),
    },
    {
      operation: 'redeem',
      run: () => redeemEmbedGrant(
        'a'.repeat(32),
        createRuntimeEmbedGrantRepository('development', REDIS_ENV),
      ),
    },
  ])('uses one bounded request for $operation', async ({ run }) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'));
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    try {
      await expect(run()).rejects.toThrow('network down');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(timeoutSpy).toHaveBeenCalledTimes(1);
      expect(timeoutSpy).toHaveBeenCalledWith(2_000);
    } finally {
      timeoutSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});
