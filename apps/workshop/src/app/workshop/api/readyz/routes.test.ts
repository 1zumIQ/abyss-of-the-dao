import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readinessProbes = vi.hoisted(() => ({
  authoring: vi.fn<
    (environment: Readonly<Record<string, string | undefined>>) => Promise<void>
  >(),
  downloads: vi.fn<
    (environment: Readonly<Record<string, string | undefined>>) => Promise<void>
  >(),
}));

vi.mock('@/platform/monitoring/enablement', () => ({
  isWorkshopMonitoringEnabled: (
    environment: Readonly<Record<string, string | undefined>>,
  ) => environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true',
}));

vi.mock('@/platform/monitoring/readiness', () => ({
  probeWorkshopAuthoringReadiness: readinessProbes.authoring,
  probeWorkshopDownloadsReadiness: readinessProbes.downloads,
}));

import { MaterializedRegistryReadError } from '@daoyuan/registry/server/materialized/registry-reader';
import {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import * as authoringRoute from './authoring/route';
import * as downloadsRoute from './downloads/route';

const readinessSecret = Buffer.alloc(32, 7).toString('base64url');
const wrongReadinessSecret = Buffer.alloc(32, 8).toString('base64url');

const routes = [
  {
    component: 'workshop-authoring',
    get: authoringRoute.GET,
    name: 'authoring',
    operation: 'probe_authoring',
    pathname: '/workshop/api/readyz/authoring',
    probe: readinessProbes.authoring,
    route: authoringRoute,
  },
  {
    component: 'workshop-downloads',
    get: downloadsRoute.GET,
    name: 'downloads',
    operation: 'probe_downloads',
    pathname: '/workshop/api/readyz/downloads',
    probe: readinessProbes.downloads,
    route: downloadsRoute,
  },
] as const;

function request(pathname: string, secret = readinessSecret): Request {
  return new Request(`https://daoyuan.example${pathname}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
}

function stubProductionReadinessEnvironment(): void {
  vi.stubEnv('DAOYUAN_PRODUCTION_READINESS_SECRET', readinessSecret);
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.unstubAllEnvs();
});

describe.each(routes)('Workshop $name readiness route', ({
  component,
  get,
  operation,
  pathname,
  probe,
  route,
}) => {
  it('delegates an authenticated production request to its exact probe', async () => {
    stubProductionReadinessEnvironment();
    probe.mockResolvedValueOnce(undefined);

    const response = await get(request(pathname));

    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
    expect(probe).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_ENVIRONMENT: 'production',
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-daoyuan-monitor-component')).toBe(component);
    expect(response.headers.get('x-daoyuan-zone')).toBe('workshop');
    expect(response.body).toBeNull();
    await expect(response.text()).resolves.toBe('');
  });

  it('maps probe failure to one retryable empty 503 Response and reports the original error', async () => {
    stubProductionReadinessEnvironment();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    configureWorkshopServerObservability();
    installWorkshopFailureReporter((error, context) => (
      reportWorkshopServerFailure(error, 'cloudflare-worker', context, 'production')
    ));
    const providerError = new Error('get: We encountered an internal error. Please try again. (10001)');
    probe.mockRejectedValueOnce(new MaterializedRegistryReadError({ cause: providerError }));

    const response = await get(request(pathname));

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.body).toBeNull();
    await expect(response.text()).resolves.toBe('');
    expect(output).toHaveBeenCalledOnce();
    expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toMatchObject({
      environment: 'production',
      boundary: 'readiness',
      subsystem: 'monitoring',
      operation,
      httpStatus: 503,
      exception: {
        name: 'MaterializedRegistryReadError',
        properties: { code: 'MATERIALIZED_REGISTRY_READ_FAILED' },
        cause: { name: 'Error', message: providerError.message },
      },
    });
    expect(String(output.mock.calls[0]?.[0])).not.toContain(readinessSecret);
  });

  it('rejects an incorrect readiness credential before probing', async () => {
    stubProductionReadinessEnvironment();

    const response = await get(request(pathname, wrongReadinessSecret));

    expect(response.status).toBe(401);
    expect(probe).not.toHaveBeenCalled();
  });

  it('fails closed before probing when the Workshop flag is not canonical', async () => {
    stubProductionReadinessEnvironment();
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');

    const response = await get(request(pathname));

    expect(response.status).toBe(404);
    expect(probe).not.toHaveBeenCalled();
  });
});
