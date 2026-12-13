import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(),
  registry: vi.fn(),
  report: vi.fn(),
  overdueUpload: vi.fn(),
  overduePrivateObject: vi.fn(),
  overduePublication: vi.fn(),
  overdueScriptReviewReport: vi.fn(),
}));

vi.mock('./drizzle-persistence', async () => {
  const { awaitPort } = await import('@daoyuan/effect-kit/ports');
  const port = (mock: (...args: unknown[]) => unknown) => (...args: unknown[]) => awaitPort(mock(...args));
  return {
    readOldestOverdueUploadCleanupIssue: port(mocks.overdueUpload),
    readOldestOverduePrivateObjectCleanupIssue: port(mocks.overduePrivateObject),
    readOldestOverduePublicationCleanupIssue: port(mocks.overduePublication),
    readOldestOverdueScriptReviewReportCleanupIssue: port(mocks.overdueScriptReviewReport),
  };
});

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { createWorkshopCleanupOutboxReconciler } from '@daoyuan/database/workshop/cleanup-outbox/reconciliation';
import type { WorkshopScriptReviewReportCleanupCollaborators } from './drizzle-persistence';
import { createWorkshopScheduledMaintenance } from './scheduled-maintenance';

const database = {
  transaction: async <Result>(callback: (value: WorkshopDatabaseTransaction) => Promise<Result>) => (
    callback({} as WorkshopDatabaseTransaction)
  ),
} as WorkshopDatabase;
const withDatabase: WorkshopDatabaseExecutor = async operation => operation(database);
const scriptReviewReportReaders = {} as WorkshopScriptReviewReportCleanupCollaborators;
const runWorkshopScheduledMaintenance = createWorkshopScheduledMaintenance({
  withDatabase,
  reconcileOutbox: mocks.reconcile,
  decodePublicationFailure: () => ({ data: { safeMessage: 'Publication failure' } }),
  scriptReviewReportReaders,
  reportFailure: mocks.report,
});

function runScheduled(
  scheduledAt: number,
  environment: 'development' | 'preview' | 'production',
  budget = new AbortController().signal,
) {
  return runWorkshopScheduledMaintenance(scheduledAt, environment, {
    sendRegistryReconciliation: mocks.registry,
  }, budget);
}

describe('Workshop scheduled maintenance', () => {
  beforeEach(() => {
    mocks.reconcile.mockReset();
    mocks.registry.mockReset();
    mocks.report.mockReset();
    mocks.overdueUpload.mockReset().mockResolvedValue(null);
    mocks.overduePrivateObject.mockReset().mockResolvedValue(null);
    mocks.overduePublication.mockReset().mockResolvedValue(null);
    mocks.overdueScriptReviewReport.mockReset().mockResolvedValue(null);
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

    expect(result.cleanup.asset_expiry.status).toBe('fulfilled');
    expect(result.cleanup.asset_gc.status).toBe('rejected');
    expect(result.cleanup.publication_cleanup.status).toBe('fulfilled');
    expect(result.cleanup.script_review_report_cleanup.status).toBe('fulfilled');
    expect(result.registry.status).toBe('fulfilled');
    expect(mocks.registry).toHaveBeenCalledOnce();
    expect(mocks.reconcile.mock.calls.map(([topic]) => topic)).toEqual([
      'asset_expiry',
      'asset_gc',
      'publication_cleanup',
      'script_review_report_cleanup',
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

  it('reads no overdue evidence once the pass budget ends during reconciliation', async () => {
    const budget = new AbortController();
    mocks.reconcile.mockImplementation(async (topic: string) => {
      // Publication cleanup outlasts the pass.
      if (topic === 'publication_cleanup') budget.abort();
      return { topic };
    });
    mocks.registry.mockResolvedValue(undefined);
    mocks.overdueUpload.mockResolvedValue({
      uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac37303', plannedAt: '2000-01-01T00:00:00.000Z',
    });

    const result = await runScheduled(Date.parse('2030-01-01T02:00:00.000Z'), 'preview', budget.signal);

    expect(result.cleanup.publication_cleanup.status).toBe('fulfilled');
    expect(mocks.overdueUpload).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('starts no Outbox handoff or database read after the pass budget ends', async () => {
    let databaseOperations = 0;
    const openDatabase: WorkshopDatabaseExecutor = async (operation) => {
      databaseOperations += 1;
      return operation(database);
    };
    const send = vi.fn(async () => undefined);
    const delivery = { withDatabase: openDatabase, reportFailure: mocks.report };
    const runBudgeted = createWorkshopScheduledMaintenance({
      ...delivery,
      reconcileOutbox: createWorkshopCleanupOutboxReconciler({
        ...delivery,
        sendMessage: send,
        projectFailure: () => ({ kind: 'QueueFailure' }),
      }),
      decodePublicationFailure: () => ({ data: { safeMessage: 'Publication failure' } }),
      scriptReviewReportReaders,
    });
    mocks.registry.mockResolvedValue(undefined);
    const budget = new AbortController();
    budget.abort();

    const result = await runBudgeted(0, 'production', { sendRegistryReconciliation: mocks.registry }, budget.signal);

    expect(Object.values(result.cleanup).map(lane => lane.status)).toEqual(Array(4).fill('fulfilled'));
    expect(databaseOperations).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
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
      privateObjectId, plannedAt: '2030-01-01T01:30:00.000Z',
    });

    const result = await runScheduled(scheduledAt, 'production');

    expect(result.cleanup.asset_expiry.status).toBe('fulfilled');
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

          },
        },
      }),
    );
  });

  it('observes the oldest overdue Script Review report package through its readers', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.registry.mockResolvedValue(undefined);
    const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37303';
    const scheduledAt = Date.parse('2030-01-01T05:00:00.000Z');
    mocks.overdueScriptReviewReport.mockResolvedValue({
      packageRecordId,
      plannedAt: '2030-01-01T02:30:00.000Z',

    });

    const result = await runScheduled(scheduledAt, 'preview');

    expect(result.cleanup.script_review_report_cleanup.status).toBe('fulfilled');
    expect(mocks.overdueScriptReviewReport).toHaveBeenCalledWith(
      scriptReviewReportReaders,
      expect.anything(),
      new Date(scheduledAt),
    );
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'script_review',
        operation: 'observe_overdue_script_review_report_cleanup',
        workItemId: packageRecordId,
        errorProjection: {
          kind: 'CleanupLaneOverdue',
          counters: {
            overdueSeconds: expect.toSatisfy((value: number) => value >= 9_000),

          },
        },
      }),
    );
  });

  it('settles a failed overdue read after reconciliation without blocking other lanes', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.overduePrivateObject.mockRejectedValue(new Error('Cleanup evidence unavailable'));
    mocks.registry.mockResolvedValue(undefined);

    const result = await runScheduled(0, 'preview');

    expect(result.cleanup.asset_expiry.status).toBe('fulfilled');
    expect(result.cleanup.asset_gc).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ message: 'Cleanup evidence unavailable' }),
    });
    expect(result.cleanup.publication_cleanup.status).toBe('fulfilled');
    expect(result.registry.status).toBe('fulfilled');
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      operation: 'reconcile_asset_gc_outbox',
      retryable: true,
    }));
  });

  it('settles and reports a rejected Registry Queue handoff independently', async () => {
    mocks.reconcile.mockImplementation(async (topic: string) => ({ topic }));
    mocks.registry.mockRejectedValue(new Error('Registry Queue send failed'));

    const result = await runScheduled(0, 'preview');

    expect(result.cleanup.asset_expiry.status).toBe('fulfilled');
    expect(result.cleanup.asset_gc.status).toBe('fulfilled');
    expect(result.cleanup.publication_cleanup.status).toBe('fulfilled');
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
