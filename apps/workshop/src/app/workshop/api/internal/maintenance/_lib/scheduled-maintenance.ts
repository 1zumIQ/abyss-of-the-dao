import 'server-only';

import {
  reconcileWorkshopCleanupOutbox,
  type WorkshopCleanupOutboxReconciliationResult,
} from '@/modules/cleanup/server/reconciliation';
import {
  readOldestOverduePrivateObjectCleanupIssue,
  readOldestOverduePublicationCleanupIssue,
  readOldestOverdueUploadCleanupIssue,
} from '@/modules/administration/server/drizzle-cleanup-administration';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';
import { traceOperation } from '@daoyuan/monitoring/tracing';

type DeployedWorkshopEnvironment = 'preview' | 'production';
type WorkshopRuntimeEnvironment = DeployedWorkshopEnvironment | 'development';

export type WorkshopScheduledMaintenanceResult = Readonly<{
  assetExpiry: PromiseSettledResult<WorkshopCleanupOutboxReconciliationResult>;
  assetGc: PromiseSettledResult<WorkshopCleanupOutboxReconciliationResult>;
  publicationCleanup: PromiseSettledResult<WorkshopCleanupOutboxReconciliationResult>;
  registry: PromiseSettledResult<void>;
}>;

export type WorkshopScheduledMaintenanceDependencies = Readonly<{
  sendRegistryReconciliation: () => Promise<void>;
}>;

function requireDeployedEnvironment(
  environment: WorkshopRuntimeEnvironment,
): DeployedWorkshopEnvironment {
  if (environment === 'development') {
    throw new Error('Workshop scheduled maintenance is disabled in development');
  }
  return environment;
}

async function runBranch<Result>(
  subsystem: 'assets' | 'publication' | 'registry',
  operation: string,
  branch: () => Promise<Result>,
): Promise<Result> {
  try {
    return await traceOperation(`workshop.maintenance.${operation}`, branch);
  } catch (error) {
    reportWorkshopFailure(error, {
      boundary: 'scheduled',
      subsystem,
      operation,
      retryable: true,
    });
    throw error;
  }
}

type OldestOverdueReader = (
  transaction: WorkshopDatabaseTransaction,
  environment: DeployedWorkshopEnvironment,
  now: Date,
) => Promise<unknown | null>;

async function reconcileCleanupLane(
  topic: 'asset_expiry' | 'asset_gc' | 'publication_cleanup',
  environment: Readonly<{ DAOYUAN_ENVIRONMENT: DeployedWorkshopEnvironment }>,
  now: Date,
  readOldestOverdue: OldestOverdueReader,
  subsystem: 'assets' | 'publication',
  overdueOperation: string,
): Promise<WorkshopCleanupOutboxReconciliationResult> {
  const reconciliation = await reconcileWorkshopCleanupOutbox(
    topic,
    environment,
    now,
  );
  const oldestOverdue = await withWorkshopDb(
    database => database.transaction(transaction => readOldestOverdue(
      transaction,
      environment.DAOYUAN_ENVIRONMENT,
      now,
    )),
    environment,
  );
  if (oldestOverdue !== null) {
    reportWorkshopFailure(new Error('Workshop cleanup lane is overdue'), {
      level: 'warning',
      boundary: 'scheduled',
      subsystem,
      operation: overdueOperation,
      retryable: false,
    });
  }
  return reconciliation;
}

/**
 * Reconciles only already-committed Queue handoffs. Domain cleanup remains
 * exclusively owned by Queue consumers. Registry Cron only wakes the same
 * Queue for committed-request reconciliation and descriptor renewal.
 */
export async function runWorkshopScheduledMaintenance(
  scheduledAt: number,
  runtimeEnvironment: WorkshopRuntimeEnvironment,
  dependencies: WorkshopScheduledMaintenanceDependencies,
): Promise<WorkshopScheduledMaintenanceResult> {
  const deployedEnvironment = requireDeployedEnvironment(runtimeEnvironment);
  const environment = Object.freeze({
    DAOYUAN_ENVIRONMENT: deployedEnvironment,
  });
  const now = new Date(Math.max(Date.now(), scheduledAt));

  const [assetExpiry, assetGc, publicationCleanup, registryResult] = await Promise.allSettled([
    runBranch('assets', 'reconcile_asset_expiry_outbox', () => (
      reconcileCleanupLane(
        'asset_expiry',
        environment,
        now,
        readOldestOverdueUploadCleanupIssue,
        'assets',
        'observe_overdue_asset_expiry',
      )
    )),
    runBranch('assets', 'reconcile_asset_gc_outbox', () => (
      reconcileCleanupLane(
        'asset_gc',
        environment,
        now,
        readOldestOverduePrivateObjectCleanupIssue,
        'assets',
        'observe_overdue_asset_gc',
      )
    )),
    runBranch('publication', 'reconcile_publication_cleanup_outbox', () => (
      reconcileCleanupLane(
        'publication_cleanup',
        environment,
        now,
        readOldestOverduePublicationCleanupIssue,
        'publication',
        'observe_overdue_publication_cleanup',
      )
    )),
    runBranch('registry', 'reconcile_registry_metadata_queue', () => (
      dependencies.sendRegistryReconciliation()
    )),
  ]);

  return Object.freeze({
    assetExpiry,
    assetGc,
    publicationCleanup,
    registry: registryResult,
  });
}
