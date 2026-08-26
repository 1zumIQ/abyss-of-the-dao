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

vi.mock('@/modules/administration/server/drizzle-cleanup-administration', () => ({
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

vi.mock('@/platform/observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { runWorkshopScheduledMaintenance } from './scheduled-maintenance';

const registryExecution = Object.freeze({
  initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
  action: { kind: 'none' as const, reason: 'descriptor_fresh' as const },
});

function runScheduled(
  scheduledAt: number,
  environment: 'development' | 'preview' | 'production',
) {
  return runWorkshopScheduledMaintenance(scheduledAt, environment, {
    runRegistryMaintenance: mocks.registry,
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
    mocks.registry.mockResolvedValue(registryExecution);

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
    mocks.registry.mockResolvedValue(registryExecution);
    mocks.overdueUpload.mockResolvedValue({ overdue: true });

    const result = await runScheduled(0, 'production');

    expect(result.assetExpiry.status).toBe('fulfilled');
    expect(mocks.overdueUpload).toHaveBeenCalledOnce();
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'assets',
        operation: 'observe_overdue_asset_expiry',
      }),
    );
  });

  it('settles and reports a rejected Registry route independently', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.registry.mockRejectedValue(new Error('Registry route returned 503'));

    const result = await runScheduled(0, 'preview');

    expect(result.assetExpiry.status).toBe('fulfilled');
    expect(result.assetGc.status).toBe('fulfilled');
    expect(result.publicationCleanup.status).toBe('fulfilled');
    expect(result.registry).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ message: 'Registry route returned 503' }),
    });
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        boundary: 'scheduled',
        subsystem: 'registry',
        operation: 'run_registry_maintenance',
      }),
    );
  });
});
