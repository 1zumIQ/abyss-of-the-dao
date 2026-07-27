import { describe, expect, it, vi } from 'vitest';

import type { WorkshopRegistryMaintenanceService } from '@/modules/registry/server';

import * as maintenanceRoute from '../route';
import type { WorkshopRegistryMaintenanceExecution } from '@/modules/registry/domain';
import { createWorkshopRegistryMaintenanceHttpHandlers } from './handlers';

const cronSecret = 'dGVzdC1vbmx5LWNyb24tc2VjcmV0LXdpdGgtc3VmZmljaWVudC1lbnRyb3B5';
const previewSecret = 'cHJldmlldy1yZWdpc3RyeS1tYWludGVuYW5jZS1zZWNyZXQ';
const protectionSecret = 'preview-protection-bypass-secret';

const execution = Object.freeze({
  initialDrain: { succeededCount: 1, recoveredCount: 0, hasMore: false },
  action: {
    kind: 'snapshot_renewal' as const,
    requestId: '018f3000-0000-7000-8000-000000000001',
    generation: '42',
    recovery: 'committed' as const,
  },
});

function request(secret = cronSecret, suffix = ''): Request {
  return new Request(
    `https://workshop.example/workshop/api/internal/maintenance/registry${suffix}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
}

function service(
  runMaintenance: WorkshopRegistryMaintenanceService['runMaintenance'],
): WorkshopRegistryMaintenanceService {
  return { runMaintenance };
}

describe('Workshop Registry maintenance HTTP handler', () => {
  it('exports only a dynamic Node GET entrypoint', () => {
    expect(maintenanceRoute.runtime).toBe('nodejs');
    expect(maintenanceRoute.dynamic).toBe('force-dynamic');
    expect(maintenanceRoute.maxDuration).toBe(300);
    expect(maintenanceRoute.GET).toEqual(expect.any(Function));
  });

  it('fails closed before initializing Registry infrastructure', async () => {
    const getMaintenanceService = vi.fn<() => WorkshopRegistryMaintenanceService>();
    const handlers = createWorkshopRegistryMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
        VERCEL_ENV: 'development',
        CRON_SECRET: cronSecret,
      },
      getMaintenanceService,
      relayPreviewMaintenance: vi.fn(),
      reportFailure: vi.fn(),
    });

    const response = await handlers.runMaintenance(request());

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('rejects wrong auth, query parameters, and request bodies before initialization', async () => {
    const getMaintenanceService = vi.fn<() => WorkshopRegistryMaintenanceService>();
    const handlers = createWorkshopRegistryMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'development',
        CRON_SECRET: cronSecret,
      },
      getMaintenanceService,
      relayPreviewMaintenance: vi.fn(),
      reportFailure: vi.fn(),
    });
    const bodyRequest = new Request(
      'https://workshop.example/workshop/api/internal/maintenance/registry',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
        body: '{}',
      },
    );

    await expect(handlers.runMaintenance(request('x'.repeat(cronSecret.length))))
      .resolves.toMatchObject({ status: 401 });
    await expect(handlers.runMaintenance(request(cronSecret, '?limit=4')))
      .resolves.toMatchObject({ status: 400 });
    await expect(handlers.runMaintenance(bodyRequest))
      .resolves.toMatchObject({ status: 400 });
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('writes an independent V2 result for one local environment', async () => {
    const relay = vi.fn<() => Promise<WorkshopRegistryMaintenanceExecution>>();
    const handlers = createWorkshopRegistryMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'development',
        CRON_SECRET: cronSecret,
      },
      getMaintenanceService: () => service(async () => execution),
      relayPreviewMaintenance: relay,
      reportFailure: vi.fn(),
    });

    const response = await handlers.runMaintenance(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      data: {
        environment: 'development',
        local: execution,
        relayedPreview: null,
      },
    });
    expect(relay).not.toHaveBeenCalled();
  });

  it('awaits both Production and Preview and returns 503 if either is incomplete', async () => {
    let finishLocal: ((value: WorkshopRegistryMaintenanceExecution) => void) | undefined;
    const local = new Promise<WorkshopRegistryMaintenanceExecution>((resolve) => {
      finishLocal = resolve;
    });
    const relay = vi.fn(async () => execution);
    const handlers = createWorkshopRegistryMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'production',
        CRON_SECRET: cronSecret,
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
        DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: protectionSecret,
      },
      getMaintenanceService: () => service(() => local),
      relayPreviewMaintenance: relay,
      reportFailure: vi.fn(),
    });

    const pending = handlers.runMaintenance(request());
    await vi.waitFor(() => expect(relay).toHaveBeenCalledOnce());
    let settled = false;
    void pending.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    finishLocal?.(execution);
    await expect(pending).resolves.toMatchObject({ status: 200 });

    const reportFailure = vi.fn();
    const failedRelay = createWorkshopRegistryMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'production',
        CRON_SECRET: cronSecret,
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
        DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: protectionSecret,
      },
      getMaintenanceService: () => service(async () => execution),
      relayPreviewMaintenance: async () => {
        throw new Error('private relay failure');
      },
      reportFailure,
    });
    const failure = await failedRelay.runMaintenance(request());
    expect(failure.status).toBe(503);
    await expect(failure.text()).resolves.not.toContain('private relay failure');
    expect(reportFailure).toHaveBeenCalledWith(
      expect.any(Request),
      expect.objectContaining({ message: 'Workshop maintenance targets did not complete' }),
    );
  });
});
