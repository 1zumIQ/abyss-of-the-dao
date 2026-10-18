import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  createWorkshopPublicationCleanupMaintenanceHttpHandlers,
  type WorkshopPublicationCleanupMaintenanceService,
} from './handlers';
import {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  WORKSHOP_PUBLICATION_CLEANUP_WORK_WINDOW_MS,
  workshopPublicationCleanupSummarySchemaV1,
} from './contracts';

const productionSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const bypassSecret = 'preview-protection-bypass-secret';

function maintenanceRequest(
  secret = productionSecret,
  options: Readonly<{
    method?: string;
    query?: string;
    body?: string;
  }> = {},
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

function productionEnvironment() {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    VERCEL_ENV: 'production',
    CRON_SECRET: productionSecret,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
  } as const;
}

const emptyExecution = Object.freeze({
  batchesRun: 1,
  claimedCount: 0,
  completedCount: 0,
  failedCount: 0,
  hasMore: false,
});

describe('Workshop publication cleanup maintenance HTTP handlers', () => {
  it('strips same-version additions and rejects future summaries', () => {
    const current = {
      schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
      data: {
        environment: 'preview',
        local: emptyExecution,
        relayedPreview: null,
      },
    } as const;

    expect(workshopPublicationCleanupSummarySchemaV1.parse({
      ...current,
      additiveEnvelopeField: true,
      data: {
        ...current.data,
        additiveDataField: true,
        local: { ...emptyExecution, additiveExecutionField: true },
      },
    })).toEqual(current);
    expect(workshopPublicationCleanupSummarySchemaV1.safeParse({
      ...current,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('fails closed before resolving services when the zone or secret scope is invalid', async () => {
    const getMaintenanceService = vi.fn(() => ({
      runCleanupBatch: async () => ({
        claimedCount: 0,
        completedCount: 0,
        failedCount: 0,
        hasMore: false,
        deadlineReached: false,
      }),
    }));
    const relayPreviewMaintenance = vi.fn(async () => emptyExecution);

    for (const environment of [
      { ...productionEnvironment(), DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      { ...productionEnvironment(), CRON_SECRET: 'invalid' },
      { ...productionEnvironment(), CRON_SECRET: previewSecret },
    ]) {
      const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
        environment,
        getMaintenanceService,
        relayPreviewMaintenance,
      });
      const response = await handlers.runMaintenance(
        maintenanceRequest(environment.CRON_SECRET),
      );
      expect(response.status).toBe(404);
    }
    expect(getMaintenanceService).not.toHaveBeenCalled();
    expect(relayPreviewMaintenance).not.toHaveBeenCalled();
  });

  it('requires a constant-time bearer secret and a bodyless queryless GET', async () => {
    const getMaintenanceService = vi.fn(() => ({
      runCleanupBatch: async () => ({
        claimedCount: 0,
        completedCount: 0,
        failedCount: 0,
        hasMore: false,
        deadlineReached: false,
      }),
    }));
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: productionEnvironment(),
      getMaintenanceService,
      relayPreviewMaintenance: async () => emptyExecution,
    });

    expect((await handlers.runMaintenance(maintenanceRequest('wrong-secret-value'))).status)
      .toBe(401);
    expect((await handlers.runMaintenance(maintenanceRequest(
      productionSecret,
      { query: '?limit=99' },
    ))).status).toBe(400);
    expect((await handlers.runMaintenance(maintenanceRequest(
      productionSecret,
      { method: 'POST', body: '{}' },
    ))).status).toBe(400);
    expect(getMaintenanceService).not.toHaveBeenCalled();
  });

  it('runs bounded batches and relays Preview from Production', async () => {
    const runCleanupBatch = vi.fn<
      WorkshopPublicationCleanupMaintenanceService['runCleanupBatch']
    >(async () => ({
      claimedCount: WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
      completedCount: WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE - 1,
      failedCount: 1,
      hasMore: true,
      deadlineReached: false,
    }));
    const relayPreviewMaintenance = vi.fn(async () => emptyExecution);
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: productionEnvironment(),
      getMaintenanceService: () => ({ runCleanupBatch }),
      relayPreviewMaintenance,
    });

    const response = await handlers.runMaintenance(maintenanceRequest());
    expect(response.status).toBe(200);
    expect(runCleanupBatch).toHaveBeenCalledTimes(
      WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
    );
    expect(runCleanupBatch).toHaveBeenCalledWith(
      WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
      expect.objectContaining({
        deadlineAt: expect.any(Number),
        signal: expect.any(AbortSignal),
      }),
    );
    expect(relayPreviewMaintenance).toHaveBeenCalledTimes(1);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: {
        environment: 'production',
        local: {
          batchesRun: WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
          claimedCount: WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE
            * WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
          completedCount: (WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE - 1)
            * WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
          failedCount: WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
          hasMore: true,
        },
        relayedPreview: emptyExecution,
      },
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
  });

  it('uses the dedicated Preview secret without relaying or accepting Cron scope', async () => {
    const runCleanupBatch = vi.fn(async () => ({
      claimedCount: 0,
      completedCount: 0,
      failedCount: 0,
      hasMore: false,
      deadlineReached: false,
    }));
    const relayPreviewMaintenance = vi.fn(async () => emptyExecution);
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'preview',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
      },
      getMaintenanceService: () => ({ runCleanupBatch }),
      relayPreviewMaintenance,
    });

    const response = await handlers.runMaintenance(
      maintenanceRequest(previewSecret),
    );
    expect(response.status).toBe(200);
    expect(runCleanupBatch).toHaveBeenCalledTimes(1);
    expect(relayPreviewMaintenance).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      data: { environment: 'preview', relayedPreview: null },
    });
  });

  it('passes one 270-second work deadline through and preserves deadline backpressure', async () => {
    const startedAt = Date.parse('2026-07-27T10:00:00.000Z');
    const runCleanupBatch = vi.fn<
      WorkshopPublicationCleanupMaintenanceService['runCleanupBatch']
    >(async () => ({
      claimedCount: 0,
      completedCount: 0,
      failedCount: 0,
      hasMore: true,
      deadlineReached: true,
    }));
    const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'preview',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
      },
      getMaintenanceService: () => ({ runCleanupBatch }),
      relayPreviewMaintenance: async () => emptyExecution,
      now: () => startedAt,
    });

    const response = await handlers.runMaintenance(
      maintenanceRequest(previewSecret),
    );
    expect(response.status).toBe(200);
    expect(runCleanupBatch).toHaveBeenCalledOnce();
    expect(runCleanupBatch).toHaveBeenCalledWith(
      WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
      expect.objectContaining({
        deadlineAt: startedAt + WORKSHOP_PUBLICATION_CLEANUP_WORK_WINDOW_MS,
        signal: expect.any(AbortSignal),
      }),
    );
    await expect(response.json()).resolves.toMatchObject({
      data: {
        local: {
          batchesRun: 1,
          claimedCount: 0,
          hasMore: true,
        },
      },
    });
  });

  it('maps malformed service results and failures to a stable response without leakage', async () => {
    const leaked = 'private/pathname-and-token';
    for (const runCleanupBatch of [
      async () => ({
        claimedCount: 1,
        completedCount: 0,
        failedCount: 0,
        hasMore: false,
        deadlineReached: false,
      }),
      async () => {
        throw new Error(leaked);
      },
    ]) {
      const handlers = createWorkshopPublicationCleanupMaintenanceHttpHandlers({
        environment: productionEnvironment(),
        getMaintenanceService: () => ({ runCleanupBatch }),
        relayPreviewMaintenance: async () => emptyExecution,
      });
      const response = await handlers.runMaintenance(maintenanceRequest());
      expect(response.status).toBe(503);
      await expect(response.text()).resolves.not.toContain(leaked);
    }
  });
});
