import { describe, expect, it } from 'vitest';

import * as maintenanceRoute from '../route';
import { createWorkshopAssetMaintenanceHttpHandlers } from './handlers';

const cronSecret = 'dGVzdC1vbmx5LWNyb24tc2VjcmV0LXdpdGgtc3VmZmljaWVudC1lbnRyb3B5';
const enabledEnvironment = Object.freeze({
  CRON_SECRET: cronSecret,
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  VERCEL_ENV: 'development',
});

function cronRequest(
  secret: string | null = cronSecret,
  pathname = '/workshop/api/internal/maintenance/assets',
): Request {
  return new Request(`https://workshop.daoyuan.example${pathname}`, {
    headers: secret === null ? undefined : { Authorization: `Bearer ${secret}` },
  });
}

describe('Workshop asset maintenance HTTP handler', () => {
  it('keeps only a dynamic Node GET entrypoint for the retired route', () => {
    expect(maintenanceRoute.runtime).toBe('nodejs');
    expect(maintenanceRoute.dynamic).toBe('force-dynamic');
    expect(maintenanceRoute.GET).toEqual(expect.any(Function));
    expect('maxDuration' in maintenanceRoute).toBe(false);
    expect('POST' in maintenanceRoute).toBe(false);
  });

  it('continues to fail closed before revealing the retired endpoint', async () => {
    const disabled = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        ...enabledEnvironment,
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
      },
    });
    const enabled = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
    });

    expect((await disabled.runMaintenance(cronRequest())).status).toBe(404);
    expect((await enabled.runMaintenance(cronRequest(null))).status).toBe(401);
    expect((await enabled.runMaintenance(cronRequest('wrong-secret-value'))).status)
      .toBe(401);
  });

  it('rejects parameters and never invokes direct cleanup', async () => {
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
    });

    expect((await handlers.runMaintenance(
      cronRequest(cronSecret, '/workshop/api/internal/maintenance/assets?limit=1'),
    )).status).toBe(400);
    const retired = await handlers.runMaintenance(cronRequest());
    expect(retired.status).toBe(410);
    expect(retired.headers.get('cache-control')).toContain('no-store');
  });
});
