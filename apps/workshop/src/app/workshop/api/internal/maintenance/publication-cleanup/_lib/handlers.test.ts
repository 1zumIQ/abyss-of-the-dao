import { describe, expect, it } from 'vitest';

import {
  createWorkshopPublicationCleanupMaintenanceHttpHandlers,
} from './handlers';

const productionSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';

function maintenanceRequest(
  secret = productionSecret,
  options: Readonly<{ method?: string; query?: string; body?: string }> = {},
): Request {
  return new Request(
    `https://workshop.example/workshop/api/internal/maintenance/publication-cleanup${options.query ?? ''}`,
    {
      method: options.method ?? 'GET',
      headers: { Authorization: `Bearer ${secret}` },
      ...(options.body === undefined ? {} : { body: options.body }),
    },
  );
}

const productionEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  VERCEL_ENV: 'production',
  CRON_SECRET: productionSecret,
  DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET:
    'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ',
  DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET:
    'preview-protection-bypass-secret',
});

describe('Workshop publication cleanup maintenance HTTP handlers', () => {
  it('fails closed for invalid runtime or credentials', async () => {
    const disabled = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: {
        ...productionEnvironment,
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
      },
    });
    const enabled = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: productionEnvironment,
    });

    expect((await disabled.runMaintenance(maintenanceRequest())).status).toBe(404);
    expect((await enabled.runMaintenance(maintenanceRequest('wrong-secret-value'))).status)
      .toBe(401);
  });

  it('requires the original bodyless queryless GET shape', async () => {
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: productionEnvironment,
    });

    expect((await handlers.runMaintenance(maintenanceRequest(
      productionSecret,
      { query: '?limit=1' },
    ))).status).toBe(400);
    expect((await handlers.runMaintenance(maintenanceRequest(
      productionSecret,
      { method: 'POST', body: '{}' },
    ))).status).toBe(400);
  });

  it('returns Gone without composing a cleanup service', async () => {
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: productionEnvironment,
    });
    const response = await handlers.runMaintenance(maintenanceRequest());

    expect(response.status).toBe(410);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});
