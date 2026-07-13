import type { AuthSessionRuntimeConfig } from './config';
import { createEmbedGrant, redeemEmbedGrant } from './embed-grant';

const config: AuthSessionRuntimeConfig = {
  environment: 'development',
  sessionSecret: new Uint8Array(32),
  accountHmacSecret: new Uint8Array(32),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development',
  secureCookies: false,
};

const redisEnv = {
  KV_REST_API_URL: 'https://redis.example.com',
  KV_REST_API_TOKEN: 'test-token',
};

describe('embed grant Redis operations', () => {
  it.each([
    {
      operation: 'create',
      run: () => createEmbedGrant('session-token', config, redisEnv),
    },
    {
      operation: 'redeem',
      run: () => redeemEmbedGrant('a'.repeat(32), config, redisEnv),
    },
  ])('uses one bounded request for $operation', async ({ run }) => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'));
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');
    try {
      await expect(run()).rejects.toThrow('network down');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(timeoutSpy).toHaveBeenCalledTimes(1);
      expect(timeoutSpy).toHaveBeenCalledWith(2_000);
      const signal = (fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined)?.signal;
      expect(signal).toBeDefined();
      expect(signal?.aborted).toBe(false);
    } finally {
      timeoutSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});
