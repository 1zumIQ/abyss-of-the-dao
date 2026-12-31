import { Buffer } from 'node:buffer';

import { describe, expect, it, vi } from 'vitest';

import {
  createHealthzHandler,
  createProductionReadinessHandler,
  PRODUCTION_READINESS_SECRET_VARIABLE,
  type MonitoringEnvironment,
} from '@daoyuan/monitoring/server';

const secret = Buffer.alloc(32, 7).toString('base64url');
const cdnHeaders = Object.freeze({ 'Vercel-CDN-Cache-Control': 'no-store' });

function productionEnvironment(
  overrides: MonitoringEnvironment = {},
): MonitoringEnvironment {
  return Object.freeze({
    DAOYUAN_ENVIRONMENT: 'production',
    [PRODUCTION_READINESS_SECRET_VARIABLE]: secret,
    ...overrides,
  });
}

function readinessRequest(
  authorization: string | null = `Bearer ${secret}`,
  url = 'https://daoyuan.example/api/readyz/community',
): Request {
  return new Request(url, {
    headers: authorization === null
      ? undefined
      : { Authorization: authorization },
  });
}

describe('healthz handler', () => {
  it('reports only configured process liveness with stable no-store headers', () => {
    const enabled = createHealthzHandler({
      cdnHeaders,
      component: 'wiki-runtime',
      zone: 'wiki',
      environment: () => ({ ENABLED: 'true' }),
      isEnabled: (environment) => environment.ENABLED === 'true',
    });
    const disabled = createHealthzHandler({
      cdnHeaders,
      component: 'workshop-runtime',
      zone: 'workshop',
      environment: () => ({ ENABLED: 'false' }),
      isEnabled: (environment) => environment.ENABLED === 'true',
    });

    const response = enabled();
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-daoyuan-monitor-component')).toBe('wiki-runtime');
    expect(response.headers.get('x-daoyuan-zone')).toBe('wiki');
    expect(disabled().status).toBe(404);
  });

  it('emits only the delivery-supplied CDN headers without overriding shared headers', () => {
    const response = createHealthzHandler({
      environment: () => ({}),
      cdnHeaders: {
        'Cloudflare-CDN-Cache-Control': 'no-store',
        'Cache-Control': 'public, max-age=60',
      },
      component: 'wiki-runtime',
      zone: 'wiki',
    })();

    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.has('vercel-cdn-cache-control')).toBe(false);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('Production readiness handler', () => {
  it.each([
    [{ DAOYUAN_ENVIRONMENT: 'preview', [PRODUCTION_READINESS_SECRET_VARIABLE]: secret }, null],
    [{ DAOYUAN_ENVIRONMENT: 'staging', [PRODUCTION_READINESS_SECRET_VARIABLE]: secret }, 'environment_invalid'],
    [{ DAOYUAN_ENVIRONMENT: 'production' }, 'secret_missing'],
    [{
      DAOYUAN_ENVIRONMENT: 'production',
      [PRODUCTION_READINESS_SECRET_VARIABLE]: 'not-a-32-byte-secret',
    }, 'secret_malformed'],
    // The same 32 bytes with nonzero unused bits in the final character.
    [{
      DAOYUAN_ENVIRONMENT: 'production',
      [PRODUCTION_READINESS_SECRET_VARIABLE]: `${secret.slice(0, -1)}d`,
    }, 'secret_malformed'],
  ])('fails closed before probing when Production config is unavailable, and tells its owner why', async (
    environment,
    reason,
  ) => {
    const probe = vi.fn(async () => undefined);
    const onConfigurationInvalid = vi.fn();
    const handler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'community',
      zone: 'wiki',
      environment: () => environment,
      probe,
      onConfigurationInvalid,
    });

    await expect(handler(readinessRequest())).resolves.toMatchObject({
      status: 404,
    });
    expect(onConfigurationInvalid.mock.calls.map(([given]) => given)).toEqual(reason === null ? [] : [reason]);
    expect(probe).not.toHaveBeenCalled();
  });

  it('rejects missing and incorrect Bearer credentials before probing', async () => {
    const probe = vi.fn(async () => undefined);
    const handler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'community',
      zone: 'wiki',
      environment: productionEnvironment,
      probe,
    });

    await expect(handler(readinessRequest(null))).resolves.toMatchObject({
      status: 401,
    });
    await expect(handler(readinessRequest(
      `Bearer ${Buffer.alloc(32, 8).toString('base64url')}`,
    ))).resolves.toMatchObject({ status: 401 });
    expect(probe).not.toHaveBeenCalled();
  });

  it('rejects query parameters without invoking the probe', async () => {
    const probe = vi.fn(async () => undefined);
    const handler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'community',
      zone: 'wiki',
      environment: productionEnvironment,
      probe,
    });

    await expect(handler(readinessRequest(
      `Bearer ${secret}`,
      'https://daoyuan.example/api/readyz/community?verbose=1',
    ))).resolves.toMatchObject({ status: 400 });
    expect(probe).not.toHaveBeenCalled();
  });

  it('returns an empty 204 response after a successful component probe', async () => {
    const environment = productionEnvironment();
    const probe = vi.fn(async () => undefined);
    const handler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'workshop-registry',
      zone: 'workshop',
      environment: () => environment,
      isEnabled: (value) => value.ENABLED === 'true',
      probe,
    });

    const request = readinessRequest();
    const response = await handler(request);
    expect(response.status).toBe(404);
    expect(probe).not.toHaveBeenCalled();

    const enabledHandler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'workshop-registry',
      zone: 'workshop',
      environment: () => ({ ...environment, ENABLED: 'true' }),
      isEnabled: (value) => value.ENABLED === 'true',
      probe,
    });
    const enabledResponse = await enabledHandler(readinessRequest());
    expect(enabledResponse.status).toBe(204);
    await expect(enabledResponse.text()).resolves.toBe('');
    expect(enabledResponse.headers.get('x-daoyuan-monitor-component'))
      .toBe('workshop-registry');
    expect(probe).toHaveBeenCalledOnce();
  });

  it('maps probe failures to a private 503 without leaking details', async () => {
    const failure = new Error(`provider leaked ${secret}`);
    const onProbeFailure = vi.fn(() => {
      throw new Error('diagnostic reporter failed');
    });
    const handler = createProductionReadinessHandler({
      cdnHeaders,
      component: 'workshop-downloads',
      zone: 'workshop',
      environment: productionEnvironment,
      probe: async () => {
        throw failure;
      },
      onProbeFailure,
    });

    const request = readinessRequest();
    const response = await handler(request);
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    await expect(response.text()).resolves.toBe('');
    expect(onProbeFailure).toHaveBeenCalledWith(failure, request);
  });
});
