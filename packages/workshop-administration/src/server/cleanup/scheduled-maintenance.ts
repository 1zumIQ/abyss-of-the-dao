import 'server-only';

import {
  WORKSHOP_CLEANUP_OUTBOX_TOPICS,
  WORKSHOP_CLEANUP_TOPIC_OWNERS,
  type WorkshopCleanupOutboxTopic,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type {
  createWorkshopCleanupOutboxReconciler,
  WorkshopCleanupOutboxReconciliationResult,
} from '@daoyuan/database/workshop/cleanup-outbox/reconciliation';
import {
  readOldestOverduePrivateObjectCleanupIssue,
  readOldestOverduePublicationCleanupIssue,
  readOldestOverdueScriptReviewReportCleanupIssue,
  readOldestOverdueUploadCleanupIssue,
  type WorkshopCleanupAdministrationCollaborators,
  type WorkshopScriptReviewReportCleanupCollaborators,
} from './drizzle-persistence';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, onDatabase, portStep } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';

type DeployedWorkshopEnvironment = 'preview' | 'production';
type WorkshopRuntimeEnvironment = DeployedWorkshopEnvironment | 'development';

type WorkshopScheduledMaintenanceResult = Readonly<{
  cleanup: Readonly<Record<WorkshopCleanupOutboxTopic, PromiseSettledResult<WorkshopCleanupOutboxReconciliationResult>>>;
  registry: PromiseSettledResult<void>;
}>;

type WorkshopScheduledMaintenanceDependencies = Readonly<{
  sendRegistryReconciliation: () => Promise<void>;
}>;

/** Coordinates committed handoff recovery and the cleanup administration's overdue evidence. */
export function createWorkshopScheduledMaintenance(bindings: Readonly<{
  withDatabase: WorkshopDatabaseExecutor;
  reconcileOutbox: ReturnType<typeof createWorkshopCleanupOutboxReconciler>;
  decodePublicationFailure: WorkshopCleanupAdministrationCollaborators['decodePublicationFailure'];
  scriptReviewReportReaders: WorkshopScriptReviewReportCleanupCollaborators;
  reportFailure: WorkshopFailureReporter;
}>) {
  function requireDeployedEnvironment(
    environment: WorkshopRuntimeEnvironment,
  ): DeployedWorkshopEnvironment {
    if (environment === 'development') {
      throw new Error('Workshop scheduled maintenance is disabled in development');
    }
    return environment;
  }

  function runBranch<Result>(
    subsystem: 'assets' | 'publication' | 'registry' | 'script_review',
    operation: string,
    branch: Effect.Effect<Result, unknown>,
  ): Effect.Effect<Result, unknown> {
    return portStep((signal) => traceOperation(
      `workshop.maintenance.${operation}`,
      () => runPromise(branch, { signal }),
    )).pipe(Effect.tapError((error) => Effect.sync(() => bindings.reportFailure(error, {
      boundary: 'scheduled',
      subsystem,
      operation,
      retryable: true,
    }))));
  }

  /** The branch's outcome as Promise.allSettled reports it; the branch's failure never fails it. */
  function settle<Result>(branch: Effect.Effect<Result, unknown>): Effect.Effect<PromiseSettledResult<Result>> {
    return branch.pipe(
      Effect.map((value): PromiseSettledResult<Result> => ({ status: 'fulfilled', value })),
      Effect.catch((reason) => Effect.succeed<PromiseSettledResult<Result>>({ status: 'rejected', reason })),
    );
  }

  /** The oldest overdue item a lane reports: its ID and original handoff time. */
  type OverdueCleanupSubject = Readonly<{
    id: string;
    plannedAt: string;
  }>;

  type OldestOverdueReader = (
    transaction: WorkshopDatabaseTransaction,
    environment: DeployedWorkshopEnvironment,
    now: Date,
  ) => Effect.Effect<OverdueCleanupSubject | null, unknown>;

  /** Each Outbox lane's domain evidence that committed cleanup is overdue. */
  const OVERDUE_READERS: Readonly<Record<WorkshopCleanupOutboxTopic, OldestOverdueReader>> = Object.freeze({
    asset_expiry: (transaction, environment, now) => Effect.map(
      readOldestOverdueUploadCleanupIssue(transaction, environment, now),
      (item) => item && { id: item.uploadIntentId, plannedAt: item.plannedAt },
    ),
    asset_gc: (transaction, environment, now) => Effect.map(
      readOldestOverduePrivateObjectCleanupIssue(transaction, environment, now),
      (item) => item && { id: item.privateObjectId, plannedAt: item.plannedAt },
    ),
    publication_cleanup: (transaction, environment, now) => Effect.map(
      readOldestOverduePublicationCleanupIssue(
        bindings.decodePublicationFailure,
        transaction,
        environment,
        now,
      ),
      (item) => item && { id: item.cleanupBatchId, plannedAt: item.plannedAt },
    ),
    script_review_report_cleanup: (transaction, _environment, now) => Effect.map(
      readOldestOverdueScriptReviewReportCleanupIssue(
        bindings.scriptReviewReportReaders,
        transaction,
        now,
      ),
      (item) => item && { id: item.packageRecordId, plannedAt: item.plannedAt },
    ),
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
    };
  }

  function reconcileCleanupLane(
    topic: WorkshopCleanupOutboxTopic,
    environment: Readonly<{ DAOYUAN_ENVIRONMENT: DeployedWorkshopEnvironment }>,
    now: Date,
    budget: AbortSignal,
  ): Effect.Effect<WorkshopCleanupOutboxReconciliationResult, unknown> {
    const subsystem = WORKSHOP_CLEANUP_TOPIC_OWNERS[topic];
    return runBranch(subsystem, `reconcile_${topic}_outbox`, Effect.gen(function* () {
      const reconciliation = yield* portStep(() => bindings.reconcileOutbox(topic, environment, now, budget));
      // The next pass reads the lane's overdue evidence.
      if (budget.aborted) return reconciliation;
      const oldestOverdue = yield* onDatabase(
        bindings.withDatabase,
        (database) => inTransaction(database, (transaction) => OVERDUE_READERS[topic](
          transaction,
          environment.DAOYUAN_ENVIRONMENT,
          now,
        )),
        environment,
      );
      if (oldestOverdue !== null) {
        // Names the oldest overdue item; the others stay in the cleanup administration view.
        bindings.reportFailure(new Error('Workshop cleanup lane is overdue'), {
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
    }));
  }

  /**
   * Reconciles only already-committed Queue handoffs. Domain cleanup remains
   * exclusively owned by Queue consumers. Registry Cron only wakes the same
   * Queue for committed-request reconciliation and descriptor renewal. No lane
   * starts a handoff or read after `budget` aborts; the next pass takes the rest.
   */
  function runWorkshopScheduledMaintenance(
    scheduledAt: number,
    runtimeEnvironment: WorkshopRuntimeEnvironment,
    dependencies: WorkshopScheduledMaintenanceDependencies,
    budget: AbortSignal,
  ): Promise<WorkshopScheduledMaintenanceResult> {
    return runPromise(Effect.gen(function* () {
      const deployedEnvironment = requireDeployedEnvironment(runtimeEnvironment);
      const environment = Object.freeze({
        DAOYUAN_ENVIRONMENT: deployedEnvironment,
      });
      const now = new Date(Math.max(Date.now(), scheduledAt));

      const [settled, registryResult] = yield* Effect.all([
        Effect.forEach(
          WORKSHOP_CLEANUP_OUTBOX_TOPICS,
          (topic) => settle(reconcileCleanupLane(topic, environment, now, budget)),
          { concurrency: 'unbounded' },
        ),
        settle(runBranch('registry', 'reconcile_registry_metadata_queue', portStep(() => (
          dependencies.sendRegistryReconciliation()
        )))),
      ], { concurrency: 'unbounded' });
      return Object.freeze({
        cleanup: Object.freeze(Object.fromEntries(
          WORKSHOP_CLEANUP_OUTBOX_TOPICS.map((topic, index) => [topic, settled[index]!]),
        ) as Record<WorkshopCleanupOutboxTopic, PromiseSettledResult<WorkshopCleanupOutboxReconciliationResult>>),
        registry: registryResult,
      });
    }));
  }

  return runWorkshopScheduledMaintenance;
}
