import 'server-only';

import { getAgentByName } from 'agents';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createWorkshopPublicationReconciliationService } from '@daoyuan/publication/server/workflow-reconciliation';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import { createWorkshopValidationReconciler } from '@daoyuan/validation/server/workflow-start';
import {
  failPendingWikiGenerationLane,
  readUnsettledWikiGenerationLanes,
  type WikiGenerationUnsettledLane,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopTransactionRunner, withWorkshopDb } from '@/platform/database';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { startWorkshopScriptReview } from '@/platform/script-review/workflow-start';
import { startWorkshopValidation } from '@/platform/validation/workflow-start';

import {
  isTerminalWorkflowStatus,
  readWorkshopWorkflowStatus,
  workshopWorkflowInstanceId,
  type WorkshopWorkflowExecution,
} from './workflow-start';
import { logWikiGenerationLaneReconciliation } from './wiki-generation-lane-record';
import { wikiGenerationLaneAgentName, wikiGenerationLaneInstanceId } from './workflow-instance-id';
import { reportPassBudgetEnded, scheduledWorkflowSubsystem, untilPassBudgetEnds } from './scheduled-pass-budget';

type UnsettledWork = WorkshopWorkflowExecution & Readonly<{
  canRecoverUnknown: boolean;
}>;

/** The owning capability's operations on one unsettled execution. */
type ExecutionOperations<Work> = Readonly<{
  /** Settles work its capability decides before the Workflow status; true skips the status read. */
  settleBeforeStatus?: (work: Work) => Effect.Effect<boolean, unknown>;
  settleTerminal: (work: Work) => Effect.Effect<unknown, unknown>;
  recoverUnknown: (work: Work) => Effect.Effect<void, unknown>;
}>;

/** Fails with the budget's reason once the pass budget has ended. */
function budgetLeft(budget: AbortSignal): Effect.Effect<void, unknown> {
  return Effect.suspend(() => (budget.aborted ? Effect.fail(budget.reason) : Effect.void));
}

function settleExecution<Work extends UnsettledWork>(
  bindings: CloudflareEnv,
  budget: AbortSignal,
  work: Work,
  instanceId: string,
  { settleBeforeStatus, settleTerminal, recoverUnknown }: ExecutionOperations<Work>,
): Effect.Effect<void, unknown> {
  return Effect.gen(function* () {
    yield* budgetLeft(budget);
    if (settleBeforeStatus !== undefined && (yield* settleBeforeStatus(work))) return;
    // A missing instance may return unknown or throw. Only its owner can
    // decide when that permits redrive or settlement.
    const lookup = yield* Effect.result(portStep(() => untilPassBudgetEnds(
      budget,
      () => readWorkshopWorkflowStatus(work.kind, instanceId, bindings),
    )));
    if (Result.isFailure(lookup) && !work.canRecoverUnknown) return yield* Effect.fail(lookup.failure);
    // Neither a settlement nor a start begins after the budget.
    yield* budgetLeft(budget);
    if (Result.isFailure(lookup)) {
      // The recovery below cannot tell an outage from a missing instance; this record can.
      reportWorkshopFailure(lookup.failure, {
        level: 'warning',
        boundary: 'scheduled',
        subsystem: scheduledWorkflowSubsystem(work.kind),
        operation: 'read_workflow_status',
        executionId: instanceId,
        retryable: true,
      });
    }
    const status = Result.isSuccess(lookup) ? lookup.success : 'unknown';
    if (isTerminalWorkflowStatus(status)) {
      yield* settleTerminal(work);
    } else if (status === 'unknown' && work.canRecoverUnknown) {
      yield* recoverUnknown(work);
    }
  });
}

/**
 * Settles each listed execution in order. After the pass budget ends no step
 * starts and the status read stops waiting; the stopped step fails with the
 * budget's reason, and the next pass takes that item and the rest.
 */
function reconcileExecutions<Work extends UnsettledWork>(
  bindings: CloudflareEnv,
  budget: AbortSignal,
  workItems: readonly Work[],
  operations: ExecutionOperations<Work>,
): Effect.Effect<void, unknown> {
  return Effect.gen(function* () {
    for (const [index, work] of workItems.entries()) {
      const instanceId = workshopWorkflowInstanceId(work);
      const outcome = yield* Effect.result(settleExecution(bindings, budget, work, instanceId, operations).pipe(
        // A thrown failure of one execution is reported like a raised one.
        failWithRecordedDefects,
      ));
      if (Result.isSuccess(outcome)) continue;
      const error = outcome.failure;
      if (budget.aborted && error === budget.reason) {
        reportPassBudgetEnded(work.kind, workItems.length - index);
        return;
      }
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: scheduledWorkflowSubsystem(work.kind),
        operation: 'reconcile_workflow_execution',
        executionId: instanceId,
        retryable: true,
      });
    }
  });
}

/**
 * Redrive committed starts and settle terminal instances with no business
 * result. Each family fails alone; none starts a step after `budget`.
 */
export function reconcileWorkshopWorkflows(
  workerEnv: CloudflareEnv,
  budget: AbortSignal,
): Promise<void> {
  return runPromise(reconcileWorkflows(workerEnv, budget));
}

const reconcileWorkflows = Effect.fn('workshop.workflow-reconciliation.pass')(function* (
  workerEnv: CloudflareEnv,
  budget: AbortSignal,
) {
  const environment = workerEnv.DAOYUAN_ENVIRONMENT;
  if (environment !== 'preview' && environment !== 'production') {
    return yield* Effect.fail(new Error('Workshop Workflow reconciliation is disabled outside deployed environments'));
  }
  const envConfig = { DAOYUAN_ENVIRONMENT: environment };
  const runTransaction = createWorkshopTransactionRunner(envConfig);
  const publication = createWorkshopPublicationReconciliationService(
    environment,
    runTransaction,
    registryPublicationHandoff,
  );
  const validation = createWorkshopValidationReconciler({
    runDatabaseOperation: withWorkshopDb,
    environment: envConfig,
  });
  const scriptReview = createScriptReviewExecutionRecovery({ runTransaction });
  const releaseScriptReview = (attemptId: string) => portStep(
    () => getAgentByName(workerEnv.WORKSHOP_SCRIPT_REVIEW_AGENT, attemptId),
  ).pipe(Effect.andThen((agent) => portStep(() => agent.releaseReview())));
  const settleWikiLane = (
    work: WikiGenerationUnsettledLane, reason: 'interrupted' | 'not_started', inactiveSince?: Date,
  ) => Effect.gen(function* () {
    const settled = yield* portStep(() => withWorkshopDb((database) => failPendingWikiGenerationLane(database, {
      runId: work.runId, lane: work.lane, reason, inactiveSince,
    }), envConfig));
    if (!settled) return;
    const agent = workerEnv.WORKSHOP_WIKI_SUMMARY_AGENT.getByName(wikiGenerationLaneAgentName(work));
    const executionId = wikiGenerationLaneInstanceId(work);
    // A lane whose Workflow ended without reporting its usage, as after termination, is reported once here,
    // before its Agent's storage goes; the Agent answers only the first reporter.
    const usage = yield* portStep(() => agent.claimUsageReport('reconciliation')).pipe(
      Effect.catch((error) => Effect.sync(() => {
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'scheduled',
          subsystem: scheduledWorkflowSubsystem('wiki_generation'),
          operation: 'reconcile_workflow_execution',
          executionId,
          errorProjection: { kind: 'WikiGenerationLaneError', phase: 'model_usage' },
        });
        return null;
      })),
    );
    if (usage !== null) logWikiGenerationLaneReconciliation({ executionId, runId: work.runId, lane: work.lane, reason, usage });
    yield* portStep(() => agent.releaseGeneration());
  });
  const reconcilers = [
    ['publication', Effect.gen(function* () {
      const unsettled = yield* portStep(() => publication.listUnsettled());
      yield* reconcileExecutions(
        workerEnv,
        budget,
        unsettled.map((work) => ({ ...work, kind: 'publication' as const, canRecoverUnknown: work.attemptStatus === 'pending' })),
        {
          settleTerminal: (work) => portStep(() => publication.settleTerminal(work)),
          recoverUnknown: (work) => portStep(() => startCommittedPublicationWorkflow(work, envConfig, workerEnv)),
        },
      );
    })],
    ['validation', Effect.gen(function* () {
      const unsettled = yield* portStep(() => validation.listUnsettled());
      yield* reconcileExecutions(
        workerEnv,
        budget,
        unsettled.map((work) => ({ ...work, kind: 'validation' as const, canRecoverUnknown: work.status === 'queued' })),
        {
          settleBeforeStatus: (work) => portStep(() => validation.settleExpired(work)),
          settleTerminal: (work) => portStep(() => validation.settleTerminal(work, 'workflow_terminal')),
          recoverUnknown: (work) => portStep(() => startWorkshopValidation(work.validationRunId, envConfig, workerEnv)),
        },
      );
    })],
    ['script_review', Effect.gen(function* () {
      const unsettled = yield* portStep(() => scriptReview.listUnsettledRuns());
      yield* reconcileExecutions(
        workerEnv,
        budget,
        unsettled.map((work) => ({ ...work, kind: 'script_review' as const, canRecoverUnknown: work.status === 'pending' })),
        {
          settleBeforeStatus: (work) => Effect.gen(function* () {
            const expired = yield* portStep(() => scriptReview.settleExpired(work));
            if (expired === false) return false;
            if (expired.settled) yield* releaseScriptReview(work.attemptId);
            return true;
          }),
          settleTerminal: (work) => Effect.gen(function* () {
            if (yield* portStep(() => scriptReview.settleAbandonedRun(work))) yield* releaseScriptReview(work.attemptId);
          }),
          recoverUnknown: (work) => portStep(() => startWorkshopScriptReview(work.attemptId, envConfig, workerEnv)),
        },
      );
    })],
    ['wiki_generation', Effect.gen(function* () {
      const lanes = yield* portStep(() => withWorkshopDb(readUnsettledWikiGenerationLanes, envConfig));
      yield* reconcileExecutions(
        workerEnv,
        budget,
        lanes.map((lane) => ({ ...lane, kind: 'wiki_generation' as const, canRecoverUnknown: lane.inactiveSince !== undefined })),
        {
          settleTerminal: (lane) => settleWikiLane(lane, 'interrupted'),
          recoverUnknown: (lane) => settleWikiLane(lane, 'not_started', lane.inactiveSince),
        },
      );
    })],
  ] as const;
  yield* Effect.forEach(reconcilers, ([family, reconcile]) => reconcile.pipe(
    // A family that throws while listing is reported like one that fails.
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: scheduledWorkflowSubsystem(family),
        operation: 'list_unsettled_workflow_executions',
        retryable: true,
      });
    })),
  ), { concurrency: 'unbounded', discard: true });
});
