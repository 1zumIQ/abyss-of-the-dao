import { describe, expect, it, jest } from '@jest/globals';

import type {
  WorkshopImageAssetMaintenanceService,
  WorkshopImageMaintenanceBatchResult,
} from '@/modules/assets/server';

import * as maintenanceRoute from '../route';
import {
  WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE,
  WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  createWorkshopAssetMaintenanceHttpHandlers,
} from './handlers';
import type { WorkshopAssetMaintenanceExecution } from './contracts';

const cronSecret = 'dGVzdC1vbmx5LWNyb24tc2VjcmV0LXdpdGgtc3VmZmljaWVudC1lbnRyb3B5';
const previewMaintenanceSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const enabledEnvironment = Object.freeze({
  CRON_SECRET: cronSecret,
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  VERCEL_ENV: 'development',
});

async function unexpectedRelay(): Promise<WorkshopAssetMaintenanceExecution> {
  throw new Error('Unexpected Preview maintenance relay');
}

function cronRequest(
  secret: string | null = cronSecret,
  pathname = '/workshop/api/internal/maintenance/assets',
): Request {
  return new Request(`https://workshop.daoyuan.example${pathname}`, {
    headers: secret === null ? undefined : { Authorization: `Bearer ${secret}` },
  });
}

function serviceWith(
  runExpiryBatch: WorkshopImageAssetMaintenanceService['runExpiryBatch'],
  runGcBatch: WorkshopImageAssetMaintenanceService['runGcBatch'],
): WorkshopImageAssetMaintenanceService {
  return { runExpiryBatch, runGcBatch };
}

function batchResult(
  claimedCount: number,
  completedCount = claimedCount,
): WorkshopImageMaintenanceBatchResult {
  return Object.freeze({
    claimedCount,
    completedCount,
    failedCount: claimedCount - completedCount,
  });
}

const emptyBatchResult = Object.freeze(batchResult(0));

describe('Workshop asset maintenance HTTP handler', () => {
  it('exports only a dynamic Node GET entrypoint', () => {
    expect(maintenanceRoute.runtime).toBe('nodejs');
    expect(maintenanceRoute.dynamic).toBe('force-dynamic');
    expect(maintenanceRoute.maxDuration).toBe(300);
    expect(maintenanceRoute.GET).toEqual(expect.any(Function));
  });

  it('fails closed before composing storage when the zone or Cron secret is disabled', async () => {
    const getMaintenanceService = jest.fn<() => WorkshopImageAssetMaintenanceService>();
    const disabled = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        CRON_SECRET: cronSecret,
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
        VERCEL_ENV: 'development',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const unconfigured = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        CRON_SECRET: '   ',
        VERCEL_ENV: 'development',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const insecure = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        CRON_SECRET: 'too-short',
        VERCEL_ENV: 'development',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const invalidEnvironment = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        CRON_SECRET: cronSecret,
        VERCEL_ENV: 'staging',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const reusedSecret = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        CRON_SECRET: cronSecret,
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: cronSecret,
        VERCEL_ENV: 'production',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const previewWithProductionCredentials = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewMaintenanceSecret,
        CRON_SECRET: cronSecret,
        VERCEL_ENV: 'preview',
      },
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });

    for (const response of [
      await disabled.runMaintenance(cronRequest()),
      await unconfigured.runMaintenance(cronRequest()),
      await insecure.runMaintenance(cronRequest('too-short')),
      await invalidEnvironment.runMaintenance(cronRequest()),
      await reusedSecret.runMaintenance(cronRequest()),
      await previewWithProductionCredentials.runMaintenance(
        cronRequest(previewMaintenanceSecret),
      ),
    ]) {
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      await expect(response.text()).resolves.not.toContain(cronSecret);
    }
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('rejects a missing or wrong Bearer secret without resolving storage', async () => {
    const getMaintenanceService = jest.fn<() => WorkshopImageAssetMaintenanceService>();
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });

    for (const request of [cronRequest(null), cronRequest('x'.repeat(cronSecret.length))]) {
      const response = await handlers.runMaintenance(request);
      expect(response.status).toBe(401);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      await expect(response.json()).resolves.toEqual({
        schemaVersion: 1,
        data: {
          code: 'UNAUTHORIZED',
          message: 'The Workshop asset maintenance request is unauthorized',
        },
      });
    }
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('rejects query parameters and request bodies after authentication', async () => {
    const getMaintenanceService = jest.fn<() => WorkshopImageAssetMaintenanceService>();
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
      getMaintenanceService,
      relayPreviewMaintenance: unexpectedRelay,
    });
    const withBody = new Request(
      'https://workshop.daoyuan.example/workshop/api/internal/maintenance/assets',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
        body: '{}',
      },
    );

    for (const request of [
      cronRequest(cronSecret, '/workshop/api/internal/maintenance/assets?limit=100'),
      withBody,
    ]) {
      const response = await handlers.runMaintenance(request);
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('awaits bounded expiry and GC batches and returns a strict V1 summary', async () => {
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(
      async () => batchResult(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE, 0),
    );
    const gcResults = [batchResult(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE, 3), batchResult(3, 2)];
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => gcResults.shift() ?? emptyBatchResult,
    );
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance: unexpectedRelay,
    });

    const response = await handlers.runMaintenance(cronRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(expiry).toHaveBeenCalledTimes(WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES);
    expect(gc).toHaveBeenCalledTimes(WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES);
    for (const call of [...expiry.mock.calls, ...gc.mock.calls]) {
      expect(call).toEqual([WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE]);
    }
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        environment: 'development',
        local: {
          expiry: {
            batchesRun: WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
            claimedCount: WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE
              * WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
            completedCount: 0,
            failedCount: WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE
              * WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
            hasMore: true,
          },
          garbageCollection: {
            batchesRun: WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
            claimedCount: 7,
            completedCount: 5,
            failedCount: 2,
            hasMore: false,
          },
        },
        relayedPreview: null,
      },
    });
  });

  it('advances through more than 100 poison candidates by claimed count', async () => {
    let poisonCandidates = 101;
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(async () => {
      const claimed = Math.min(poisonCandidates, WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE);
      poisonCandidates -= claimed;
      return batchResult(claimed, 0);
    });
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => emptyBatchResult,
    );
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance: unexpectedRelay,
    });

    for (let requestIndex = 0; requestIndex < 7; requestIndex += 1) {
      const response = await handlers.runMaintenance(cronRequest());
      expect(response.status).toBe(200);
    }

    expect(poisonCandidates).toBe(0);
    expect(expiry).toHaveBeenCalledTimes(26);
    expect(gc).toHaveBeenCalledTimes(26);
  });

  it('runs isolated Production and Preview maintenance concurrently while awaiting both', async () => {
    const order: string[] = [];
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(async () => {
      order.push('local-expiry');
      return emptyBatchResult;
    });
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(async () => {
      order.push('local-gc');
      return emptyBatchResult;
    });
    const relayedPreview: WorkshopAssetMaintenanceExecution = {
      expiry: {
        batchesRun: 1,
        claimedCount: 3,
        completedCount: 3,
        failedCount: 0,
        hasMore: false,
      },
      garbageCollection: {
        batchesRun: 1,
        claimedCount: 2,
        completedCount: 2,
        failedCount: 0,
        hasMore: false,
      },
    };
    const relayPreviewMaintenance = jest.fn(async () => {
      order.push('preview-relay');
      return relayedPreview;
    });
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: { ...enabledEnvironment, VERCEL_ENV: 'production' },
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance,
    });

    const response = await handlers.runMaintenance(cronRequest());

    expect(response.status).toBe(200);
    expect(order).toEqual(['local-expiry', 'local-gc', 'preview-relay']);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        environment: 'production',
        local: {
          expiry: {
            batchesRun: 1,
            claimedCount: 0,
            completedCount: 0,
            failedCount: 0,
            hasMore: false,
          },
          garbageCollection: {
            batchesRun: 1,
            claimedCount: 0,
            completedCount: 0,
            failedCount: 0,
            hasMore: false,
          },
        },
        relayedPreview,
      },
    });
  });

  it('authenticates Preview with its dedicated secret and never reverses the relay', async () => {
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(
      async () => emptyBatchResult,
    );
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => emptyBatchResult,
    );
    const relayPreviewMaintenance = jest.fn<() => Promise<WorkshopAssetMaintenanceExecution>>();
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewMaintenanceSecret,
        VERCEL_ENV: 'preview',
      },
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance,
    });

    const response = await handlers.runMaintenance(cronRequest(previewMaintenanceSecret));

    expect(response.status).toBe(200);
    expect(relayPreviewMaintenance).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { environment: 'preview', relayedPreview: null },
    });

    const productionSecretMustNotWork = await handlers.runMaintenance(cronRequest(cronSecret));
    expect(productionSecretMustNotWork.status).toBe(401);
  });

  it('fails the Cron safely when the Preview relay fails after local maintenance', async () => {
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(
      async () => emptyBatchResult,
    );
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => emptyBatchResult,
    );
    const relayPreviewMaintenance = jest.fn(async (): Promise<never> => {
      throw new Error(`Preview response leaked ${previewMaintenanceSecret}`);
    });
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: { ...enabledEnvironment, VERCEL_ENV: 'production' },
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance,
    });

    const response = await handlers.runMaintenance(cronRequest());

    expect(response.status).toBe(503);
    expect(expiry).toHaveBeenCalled();
    expect(gc).toHaveBeenCalled();
    await expect(response.text()).resolves.not.toContain(previewMaintenanceSecret);
  });

  it('awaits local mutations even when the concurrent Preview relay fails first', async () => {
    let releaseLocal!: () => void;
    const localGate = new Promise<void>((resolve) => {
      releaseLocal = resolve;
    });
    const expiry = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(async () => {
      await localGate;
      return emptyBatchResult;
    });
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => emptyBatchResult,
    );
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: { ...enabledEnvironment, VERCEL_ENV: 'production' },
      getMaintenanceService: () => serviceWith(expiry, gc),
      relayPreviewMaintenance: async () => {
        throw new Error('Preview failed first');
      },
    });
    let requestSettled = false;
    const responsePromise = handlers.runMaintenance(cronRequest()).then((response) => {
      requestSettled = true;
      return response;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(requestSettled).toBe(false);
    releaseLocal();

    const response = await responsePromise;
    expect(response.status).toBe(503);
    expect(gc).toHaveBeenCalledTimes(1);
  });

  it('maps service failures to a stable no-store response without leaking details', async () => {
    const failure = jest.fn<WorkshopImageAssetMaintenanceService['runExpiryBatch']>(async () => {
      throw new Error(`CRON_SECRET=${cronSecret}; quarantine/private-path`);
    });
    const gc = jest.fn<WorkshopImageAssetMaintenanceService['runGcBatch']>(
      async () => emptyBatchResult,
    );
    const handlers = createWorkshopAssetMaintenanceHttpHandlers({
      environment: enabledEnvironment,
      getMaintenanceService: () => serviceWith(failure, gc),
      relayPreviewMaintenance: unexpectedRelay,
    });

    const response = await handlers.runMaintenance(cronRequest());

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(gc).toHaveBeenCalledTimes(1);
    const body = await response.text();
    expect(body).not.toContain(cronSecret);
    expect(body).not.toContain('quarantine');
  });
});
