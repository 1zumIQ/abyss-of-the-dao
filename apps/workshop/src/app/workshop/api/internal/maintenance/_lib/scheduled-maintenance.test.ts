import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(),
  registry: vi.fn(),
  report: vi.fn(),
  overdueUpload: vi.fn(),
  overduePrivateObject: vi.fn(),
  overduePublication: vi.fn(),
}));

vi.mock('@/modules/cleanup/server/reconciliation', () => ({
  reconcileWorkshopCleanupOutbox: mocks.reconcile,
}));

vi.mock('@/modules/administration/server/cleanup/drizzle-persistence', () => ({
  readOldestOverdueUploadCleanupIssue: mocks.overdueUpload,
  readOldestOverduePrivateObjectCleanupIssue: mocks.overduePrivateObject,
  readOldestOverduePublicationCleanupIssue: mocks.overduePublication,
}));

vi.mock('@/platform/database/server/client', () => ({
  withWorkshopDb: async (operation: (database: Readonly<{
    transaction: (callback: (transaction: unknown) => unknown) => unknown;
  }>) => unknown) => operation({
    transaction: callback => callback({}),
  }),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { runWorkshopScheduledMaintenance } from './scheduled-maintenance';

function runScheduled(
  scheduledAt: number,
  environment: 'development' | 'preview' | 'production',
) {
  return runWorkshopScheduledMaintenance(scheduledAt, environment, {
    sendRegistryReconciliation: mocks.registry,
  });
}

describe('Workshop scheduled maintenance', () => {
  beforeEach(() => {
    mocks.reconcile.mockReset();
    mocks.registry.mockReset();
    mocks.report.mockReset();
    mocks.overdueUpload.mockReset().mockResolvedValue(null);
    mocks.overduePrivateObject.mockReset().mockResolvedValue(null);
    mocks.overduePublication.mockReset().mockResolvedValue(null);
  });

  it('fails closed before composing any branch in development', async () => {
    await expect(runScheduled(0, 'development'))
      .rejects.toThrow(/disabled in development/u);
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.registry).not.toHaveBeenCalled();
  });

  it('settles each Outbox lane and Registry independently', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => {
      if (topic === 'asset_gc') throw new Error('GC Outbox unavailable');
      return { topic };
    });
    mocks.registry.mockResolvedValue(undefined);

    const result = await runScheduled(0, 'preview');

    expect(result.assetExpiry.status).toBe('fulfilled');
    expect(result.assetGc.status).toBe('rejected');
    expect(result.publicationCleanup.status).toBe('fulfilled');
    expect(result.registry.status).toBe('fulfilled');
    expect(mocks.registry).toHaveBeenCalledOnce();
    expect(mocks.reconcile.mock.calls.map(([topic]) => topic)).toEqual([
      'asset_expiry',
      'asset_gc',
      'publication_cleanup',
    ]);
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        boundary: 'scheduled',
        subsystem: 'assets',
        operation: 'reconcile_asset_gc_outbox',
      }),
    );
  });

  it('reports domain overdue evidence without creating recovery work', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.registry.mockResolvedValue(undefined);
    const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37301';
    const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37302';
    const scheduledAt = Date.parse('2030-01-01T02:00:00.000Z');
    mocks.overdueUpload.mockResolvedValue({
      uploadIntentId, plannedAt: '2030-01-01T01:00:00.000Z',
    });
    mocks.overduePrivateObject.mockResolvedValue({
      privateObjectId, plannedAt: '2030-01-01T01:30:00.000Z', attemptCount: 4,
    });

    const result = await runScheduled(scheduledAt, 'production');

    expect(result.assetExpiry.status).toBe('fulfilled');
    expect(mocks.overdueUpload).toHaveBeenCalledOnce();
    // The warning names the oldest overdue item and how far behind it is.
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'assets',
        operation: 'observe_overdue_asset_expiry',
        workItemId: uploadIntentId,
        errorProjection: {
          kind: 'CleanupLaneOverdue',
          counters: { overdueSeconds: expect.toSatisfy((value: number) => value >= 3_600) },
        },
      }),
    );
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        operation: 'observe_overdue_asset_gc',
        workItemId: privateObjectId,
        errorProjection: {
          kind: 'CleanupLaneOverdue',
          counters: {
            overdueSeconds: expect.toSatisfy((value: number) => value >= 1_800),
            attemptCount: 4,
          },
        },
      }),
    );
  });

  it('settles and reports a rejected Registry Queue handoff independently', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.registry.mockRejectedValue(new Error('Registry Queue send failed'));

    const result = await runScheduled(0, 'preview');

    expect(result.assetExpiry.status).toBe('fulfilled');
    expect(result.assetGc.status).toBe('fulfilled');
    expect(result.publicationCleanup.status).toBe('fulfilled');
    expect(result.registry).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ message: 'Registry Queue send failed' }),
    });
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        boundary: 'scheduled',
        subsystem: 'registry',
        operation: 'reconcile_registry_metadata_queue',
      }),
    );
  });
});
