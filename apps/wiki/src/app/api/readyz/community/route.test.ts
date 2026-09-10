import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errors } from '@upstash/redis';
import { PRODUCTION_READINESS_SECRET_VARIABLE } from '@daoyuan/monitoring/server';

const redisProbe = vi.hoisted(() => vi.fn());
vi.mock('@/platform/redis/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/redis/server')>(),
  probeUpstashRedisReadiness: redisProbe,
}));
import { GET } from './route';

const secret = Buffer.alloc(32, 7).toString('base64url');
const privateMessage = 'https://private.redis.test/credential';
function request(authorized = true) {
  return new Request('https://wiki.example/api/readyz/community', {
    headers: authorized ? { Authorization: `Bearer ${secret}` } : {},
  });
}

describe('Wiki community readiness diagnostics', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_DEPLOYMENT_ENV', 'production');
    vi.stubEnv(PRODUCTION_READINESS_SECRET_VARIABLE, secret);
    vi.stubEnv('APPLAUSE_IP_HMAC_SECRET', Buffer.alloc(32, 9).toString('base64'));
    vi.stubEnv('KV_REST_API_URL', 'https://private.redis.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'private-token');
    redisProbe.mockReset();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it.each(['APPLAUSE_IP_HMAC_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'])(
    'reports invalid config (%s) without issuing the Redis probe', async (variable) => {
      const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.stubEnv(variable, undefined);
      const response = await GET(request());
      expect(response.status).toBe(503);
      expect(await response.text()).toBe('');
      expect(redisProbe).not.toHaveBeenCalled();
      expect(logs).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
        event: 'wiki_readiness_failure', component: 'community',
        stage: 'config', reason: 'invalid-config',
      }));
    },
  );

  it.each([
    [new DOMException(privateMessage, 'TimeoutError'), 'timeout'],
    [new DOMException(privateMessage, 'AbortError'), 'aborted'],
    [new errors.UpstashError(privateMessage), 'provider-unavailable'],
    [new Error(`TimeoutError ${privateMessage}`), 'provider-unavailable'],
  ])('classifies a Redis failure without logging private error content: %s', async (failure, reason) => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    redisProbe.mockRejectedValue(failure);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.text()).toBe('');
    expect(logs).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      event: 'wiki_readiness_failure', component: 'community',
      stage: 'redis-probe', reason,
    }));
    expect(JSON.stringify(logs.mock.calls)).not.toContain('private');
    expect(JSON.stringify(logs.mock.calls)).not.toContain(secret);
  });

  it('does not probe or log unauthenticated requests and stays quiet on success', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await GET(request(false))).status).toBe(401);
    expect(redisProbe).not.toHaveBeenCalled();
    expect((await GET(request())).status).toBe(204);
    expect(logs).not.toHaveBeenCalled();
  });
});
