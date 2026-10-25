import 'server-only';

import {
  WORKSHOP_CLEANUP_TOPIC_OWNERS,
  type WorkshopCleanupOutboxTopic,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import {
  reconcileWorkshopCleanupOutbox,
  type WorkshopCleanupOutboxReconciliationResult,
} from '@/platform/cleanup/reconciliation';
import {
  readOldestOverduePrivateObjectCleanupIssue,
  readOldestOverduePublicationCleanupIssue,
  readOldestOverdueUploadCleanupIssue,
} from '@daoyuan/workshop-governance/administration/server/cleanup/drizzle-persistence';
import { workshopCleanupAdministrationCollaborators } from '@/app/workshop/_lib/cleanup-administration-runtime';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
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

/** The oldest overdue item a lane reports: its ID, plan time and attempts when tracked. */
type OverdueCleanupSubject = Readonly<{
  id: string;
  plannedAt: string | Date;
  attemptCount?: number;
}>;

type OldestOverdueReader = (
  transaction: WorkshopDatabaseTransaction,
  environment: DeployedWorkshopEnvironment,
  now: Date,
) => Promise<OverdueCleanupSubject | null>;

/** Each Outbox lane's domain evidence that committed cleanup is overdue. */
const OVERDUE_READERS: Readonly<Record<WorkshopCleanupOutboxTopic, OldestOverdueReader>> = Object.freeze({
  asset_expiry: async (transaction, environment, now) => {
    const item = await readOldestOverdueUploadCleanupIssue(transaction, environment, now);
    return item && { id: item.uploadIntentId, plannedAt: item.plannedAt };
  },
  asset_gc: async (transaction, environment, now) => {
    const item = await readOldestOverduePrivateObjectCleanupIssue(transaction, environment, now);
    return item && {
      id: item.privateObjectId, plannedAt: item.plannedAt, attemptCount: item.attemptCount,
    };
  },
  publication_cleanup: async (transaction, environment, now) => {
    const item = await readOldestOverduePublicationCleanupIssue(
      workshopCleanupAdministrationCollaborators.decodePublicationFailure,
      transaction,
      environment,
      now,
    );
    return item && {
      id: item.cleanupBatchId, plannedAt: item.plannedAt, attemptCount: item.attemptCount,
    };
  },
});

function overdueCounters(
  subject: OverdueCleanupSubject,
  now: Date,
): Readonly<Record<string, number>> {
  const plannedAt = new Date(subject.plannedAt).getTime();
  return {
    ...(Number.isFinite(plannedAt) && now.getTime() >= plannedAt
      ? { overdueSeconds: Math.floor((now.getTime() - plannedAt) / 1_000) }
      : {}),
    ...(subject.attemptCount === undefined ? {} : { attemptCount: subject.attemptCount }),
  };
}

function reconcileCleanupLane(
  topic: WorkshopCleanupOutboxTopic,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT: DeployedWorkshopEnvironment }>,
  now: Date,
): Promise<WorkshopCleanupOutboxReconciliationResult> {
  const subsystem = WORKSHOP_CLEANUP_TOPIC_OWNERS[topic];
  return runBranch(subsystem, `reconcile_${topic}_outbox`, async () => {
    const reconciliation = await reconcileWorkshopCleanupOutbox(topic, environment, now);
    const oldestOverdue = await withWorkshopDb(
      database => database.transaction(transaction => OVERDUE_READERS[topic](
        transaction,
        environment.DAOYUAN_ENVIRONMENT,
        now,
      )),
      environment,
    );
    if (oldestOverdue !== null) {
      // Names the oldest overdue item; the others stay in the cleanup administration view.
      reportWorkshopFailure(new Error('Workshop cleanup lane is overdue'), {
        level: 'warning',
        boundary: 'scheduled',
        subsystem,
        operation: `observe_overdue_${topic}`,
        workItemId: oldestOverdue.id,
        retryable: false,
        errorProjection: {
          kind: 'CleanupLaneOverdue',
          counters: overdueCounters(oldestOverdue, now),
        },
      });
    }
    return reconciliation;
  });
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
    reconcileCleanupLane('asset_expiry', environment, now),
    reconcileCleanupLane('asset_gc', environment, now),
    reconcileCleanupLane('publication_cleanup', environment, now),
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
