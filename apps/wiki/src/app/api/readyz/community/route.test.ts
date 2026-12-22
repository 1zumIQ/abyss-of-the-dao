import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errors } from '@upstash/redis';
import { PRODUCTION_READINESS_SECRET_VARIABLE } from '@daoyuan/monitoring/server';

const redisProbe = vi.hoisted(() => vi.fn());
vi.mock('@/platform/redis/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/redis/server')>(),
  probeWikiRedisReadiness: redisProbe,
}));
import { GET } from './route';

const secret = Buffer.alloc(32, 7).toString('base64url');
const hmacSecret = Buffer.alloc(32, 9).toString('base64');
const providerMessage = 'Upstash request to https://redis.test failed';
function request(authorized = true) {
  return new Request('https://wiki.example/api/readyz/community', {
    headers: authorized ? { Authorization: `Bearer ${secret}` } : {},
  });
}

describe('Wiki community readiness diagnostics', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
    vi.stubEnv('DAOYUAN_DEPLOYMENT_ENV', 'production');
    vi.stubEnv(PRODUCTION_READINESS_SECRET_VARIABLE, secret);
    vi.stubEnv('CONSUMER_SUBJECT_HMAC_SECRET', hmacSecret);
    vi.stubEnv('KV_REST_API_URL', 'https://redis.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'private-token');
    redisProbe.mockReset();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  function credentialsAbsent(logs: { mock: { calls: unknown[] } }) {
    const serialized = JSON.stringify(logs.mock.calls);
    expect(serialized).not.toContain('private-token');
    expect(serialized).not.toContain(hmacSecret);
    expect(serialized).not.toContain(secret);
  }

  it.each(['CONSUMER_SUBJECT_HMAC_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'])(
    'reports the invalid config variable (%s) without issuing the Redis probe', async (variable) => {
      const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.stubEnv(variable, undefined);
      const response = await GET(request());
      expect(response.status).toBe(503);
      expect(await response.text()).toBe('');
      expect(redisProbe).not.toHaveBeenCalled();
      expect(logs).toHaveBeenCalledOnce();
      expect(JSON.parse(String(logs.mock.calls[0]![0]))).toMatchObject({
        event: 'wiki_readiness_failure', component: 'community',
        stage: 'config', reason: 'invalid-config',
        exception: {
          name: 'WikiReadinessError',
          cause: { properties: { invalidVariables: [variable] } },
        },
      });
      credentialsAbsent(logs);
    },
  );

  it.each([
    [new DOMException(providerMessage, 'TimeoutError'), 'timeout'],
    [new DOMException(providerMessage, 'AbortError'), 'aborted'],
    [new errors.UpstashError(providerMessage), 'provider-unavailable'],
    [new Error(`TimeoutError ${providerMessage}`), 'provider-unavailable'],
  ])('classifies a Redis failure and logs its original exception: %s', async (failure, reason) => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    redisProbe.mockRejectedValue(failure);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.text()).toBe('');
    expect(logs).toHaveBeenCalledOnce();
    expect(JSON.parse(String(logs.mock.calls[0]![0]))).toMatchObject({
      event: 'wiki_readiness_failure', component: 'community',
      stage: 'redis-probe', reason, errorType: failure.name,
      exception: { name: 'WikiReadinessError', cause: { name: failure.name, message: failure.message } },
    });
    credentialsAbsent(logs);
  });

  it('does not probe or log unauthenticated requests and stays quiet on success', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await GET(request(false))).status).toBe(401);
    expect(redisProbe).not.toHaveBeenCalled();
    expect((await GET(request())).status).toBe(204);
    expect(logs).not.toHaveBeenCalled();
  });
});
