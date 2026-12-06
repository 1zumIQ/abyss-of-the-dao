import { afterEach, describe, expect, it, vi } from 'vitest';

const probeWorkshopRegistryReadiness = vi.hoisted(() => vi.fn());

vi.mock('@/platform/monitoring/enablement', () => ({
  isWorkshopMonitoringEnabled: (
    environment: Readonly<Record<string, string | undefined>>,
  ) => environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true',
}));

vi.mock('@/platform/monitoring/registry-readiness', () => ({
  probeWorkshopRegistryReadiness,
}));

import { workshopRequest } from '@/app/workshop/api/_lib/__tests__/handler-http';

import {
  dynamic,
  GET,
  runtime,
} from './route';

const readinessSecret = Buffer.alloc(32, 7).toString('base64url');

function request(secret = readinessSecret): Request {
  return workshopRequest('/workshop/api/readyz/registry', {
    headers: { authorization: `Bearer ${secret}` },
  });
}

function stubProductionReadinessEnvironment(): void {
  vi.stubEnv('DAOYUAN_PRODUCTION_READINESS_SECRET', readinessSecret);
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('Workshop Registry readiness route', () => {
  it('wires the dynamic Node route to the Registry production probe', async () => {
    stubProductionReadinessEnvironment();
    probeWorkshopRegistryReadiness.mockResolvedValueOnce(undefined);

    const response = await GET(request());

    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(probeWorkshopRegistryReadiness).toHaveBeenCalledOnce();
    expect(probeWorkshopRegistryReadiness).toHaveBeenCalledWith(
      expect.objectContaining({
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_ENVIRONMENT: 'production',
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-daoyuan-monitor-component'))
      .toBe('workshop-registry');
    expect(response.body).toBeNull();
  });

  it('maps a failed Registry probe to a retryable empty 503', async () => {
    stubProductionReadinessEnvironment();
    probeWorkshopRegistryReadiness.mockRejectedValueOnce(
      new Error('provider details must stay private'),
    );

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(response.body).toBeNull();
    await expect(response.text()).resolves.toBe('');
  });

  it('does not call the probe without the exact readiness credential', async () => {
    stubProductionReadinessEnvironment();

    const response = await GET(request(Buffer.alloc(32, 8).toString('base64url')));

    expect(response.status).toBe(401);
    expect(probeWorkshopRegistryReadiness).not.toHaveBeenCalled();
  });
});
