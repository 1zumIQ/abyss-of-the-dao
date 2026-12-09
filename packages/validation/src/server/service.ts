import 'server-only';

import type { WorkshopTransactionRunner } from '@daoyuan/database/workshop/contract';
import type { Ruleset } from '@daoyuan/rule-engine/engine';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  submitDraftOutcomeSchemaV1,
  validationExecutionReportDataSchemaV1,
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmitDraftCommandV1,
  type SubmittedVersionV1,
  type ValidateDraftCommandV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
} from '@daoyuan/validation/domain';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import {
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import * as Clock from 'effect/Clock';
import { v7 as uuidV7 } from 'uuid';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type {
  FrozenWorkshopValidationCatalog,
  WorkshopValidationCatalogPort,
} from './catalog';
import type {
  BeginValidationExecutionResult,
  PersistedValidationRunRead,
  WorkshopValidationPersistence,
} from './persistence';
import { runValidationRuleset, type ValidationRunnerFailureDiagnostics } from './runner';
import type { EntryContentResolver } from '@daoyuan/domain/entry-content/resource';
import { unwrapValidationPersistenceResult } from './persistence-result';
import { projectPersistedValidationRun } from './run-read-model';

type ValidationExecutionFailureCode = Extract<
  ValidationExecutionReportDataV1,
  Readonly<{ status: 'failed' }>
>['failure']['code'];

type WorkshopValidationIdGenerator = () => string;
type WorkshopValidationTransactionRunner<Transaction> = WorkshopTransactionRunner<Transaction>;

type WorkshopValidationSubmissionMutation = Readonly<{
  outcome: SubmitDraftOutcomeV1;
  cleanupOutboxIds: readonly string[];
}>;

function createSubmittedOutcome(
  submission: SubmittedVersionV1,
  report: ValidationExecutionReportDataV1,
  verifiedReportHash: string,
): SubmitDraftOutcomeV1 {
  if (report.status !== 'completed' || report.summary.gate !== 'passed') {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'A Workshop submission is not backed by a passing validation report',
    );
  }
  if (verifiedReportHash !== submission.reportHash) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'A Workshop submission report hash does not match its immutable report',
    );
  }
  const outcome = submitDraftOutcomeSchemaV1.safeParse({
    outcome: 'submitted',
    submission,
    report,
  });
  if (!outcome.success) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'A Workshop submission does not match its immutable validation identity',
    );
  }
  return outcome.data;
}

function settledResult(
  persisted: PersistedValidationRunRead,
): WorkshopValidationExecutionAttemptResult {
  const { validationRunId, report } = persisted;
  if (report === null || report.status !== persisted.status) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'A finalized Workshop validation run is not terminal',
    );
  }
  const run: SettledValidationRun = report.status === 'completed'
    ? { validationRunId, status: 'completed', report }
    : { validationRunId, status: 'failed', report };
  return Object.freeze({ kind: 'settled' as const, run: Object.freeze(run) });
}

/** Request admission and promotion, which never execute validation rules. */
export type WorkshopValidationRequestOperations<Transaction> = Readonly<{
  prepareValidationRun: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: ValidateDraftCommandV1,
  ) => Promise<Readonly<{
    validationRunId: string;
    created: boolean;
    run: ValidationRunReadModelV1;
  }>>;
  promoteValidatedSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: SubmitDraftCommandV1,
  ) => Promise<WorkshopValidationSubmissionMutation>;
}>;

export type WorkshopValidationService<Transaction> =
  WorkshopValidationRequestOperations<Transaction> & Readonly<{
  /**
   * `executionId` names the Workflow instance in failure reports only.
   * `stepAttempt` is the provider's 1-based step attempt; on the
   * `finalAttempt` a retryable failure settles the run instead of retrying,
   * and a thrown failure is left to the Workflow step to report.
   */
  executeValidationAttempt: (
    validationRunId: string,
    executionId: string,
    stepAttempt?: number,
    finalAttempt?: boolean,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
  settleValidationRun: (
    validationRunId: string,
    executionId: string,
    stepAttempt?: number,
    finalAttempt?: boolean,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
}>;

type TerminalValidationReport<Status extends ValidationExecutionReportDataV1['status']> = Extract<
  ValidationExecutionReportDataV1,
  Readonly<{ status: Status }>
>;

/**
 * The committed terminal state of a run. Freshness against the current
 * draft, ruleset and catalog belongs to status reads and submission, so
 * settling never consults them after the result is committed.
 */
export type SettledValidationRun =
  | Readonly<{
    validationRunId: string;
    status: 'completed';
    report: TerminalValidationReport<'completed'>;
  }>
  | Readonly<{
    validationRunId: string;
    status: 'failed';
    report: TerminalValidationReport<'failed'>;
  }>;

export type WorkshopValidationExecutionAttemptResult =
  | Readonly<{ kind: 'settled'; run: SettledValidationRun }>
  | Readonly<{ kind: 'obsolete' | 'retry' }>;

export type CreateWorkshopValidationRequestOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopValidationPersistence<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  /** Admission and promotion bind runs to the active ruleset by version only. */
  registry: Readonly<{ rulesetVersion: string }>;
  runTransaction: WorkshopValidationTransactionRunner<Transaction>;
  generateId?: WorkshopValidationIdGenerator;
}>;

type CreateWorkshopValidationServiceOptions<Transaction> =
  CreateWorkshopValidationRequestOperationsOptions<Transaction> & Readonly<{
  registry: Ruleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>;
  /** A resolver over one package's private Regex/script resources, per run. */
  createEntryContentResolver: (packageRecordId: string) => EntryContentResolver;
  /** The clock for execution deadlines and rule budgets; tests pass a virtual one. */
  runner?: EffectRunner;
}>;

function createValidationCurrentIdentity(
  registry: Readonly<{ rulesetVersion: string }>,
) {
  return (catalogHash: string) => Object.freeze({
    rulesetVersion: registry.rulesetVersion,
    catalogHash,
  });
}

export function createWorkshopValidationService<Transaction>(
  options: CreateWorkshopValidationServiceOptions<Transaction>,
): WorkshopValidationService<Transaction> {
  const runner = options.runner ?? liveRunner;
  const currentTimeMillis = () => runner.runSync(Clock.currentTimeMillis);

  async function finishAttempt(
    execution: BeginValidationExecutionResult,
    settleOnly: boolean,
    executionId: string,
    stepAttempt: number | undefined,
    finalAttempt: boolean,
  ): Promise<WorkshopValidationExecutionAttemptResult> {
    if (execution.kind === 'obsolete') return execution;
    if (execution.kind === 'settled') return settledResult(execution.run);
    const active = execution.value;
    const deadlineExpired = currentTimeMillis() >= active.deadlineAt.getTime();

    const failedReport = (
      code: ValidationExecutionFailureCode,
      message: string,
    ) => validationExecutionReportDataSchemaV1.parse({
      validationRunId: active.validationRunId,
      snapshotId: active.snapshotId,
      draftId: active.snapshot.draftId,
      revision: active.snapshot.revision,
      sourceDraftHash: active.snapshot.sourceDraftHash,
      snapshotHash: active.snapshotHash,
      catalogHash: active.snapshot.catalogHash,
      rulesetVersion: active.rulesetVersion,
      status: 'failed',
      failure: { code, message, retryable: false },
    });

    const observed: { failure?: Readonly<{ error: unknown; projection: ValidationRunnerFailureDiagnostics }> } = {};
    const timedOut = () => failedReport(
      'rule_execution_timed_out',
      'The validation execution deadline was exceeded',
    );
    const report = deadlineExpired
      ? timedOut()
      : settleOnly
        ? failedReport('rule_execution_failed', 'The validation execution attempts were exhausted')
        : active.rulesetVersion === options.registry.rulesetVersion
          ? await runValidationRuleset({
              validationRunId: active.validationRunId,
              snapshotId: active.snapshotId,
              snapshot: active.snapshot,
              snapshotHash: active.snapshotHash,
              legacySnapshot: active.legacySnapshot,
              registry: options.registry,
              entryContent: options.createEntryContentResolver(active.snapshot.packageRecordId),
            }, {
              aggregateDeadlineAt: active.deadlineAt,
              onFailure: (error, projection) => { observed.failure = { error, projection }; },
              runner,
            })
          : failedReport('ruleset_integrity_failed', 'The validation ruleset could not be verified');

    const shouldRetry = report.status === 'failed'
      && report.failure.retryable
      && !finalAttempt
      && currentTimeMillis() < active.deadlineAt.getTime();
    if (observed.failure !== undefined) {
      reportWorkshopFailure(observed.failure.error, {
        level: shouldRetry ? 'warning' : 'error',
        boundary: 'workflow',
        subsystem: 'validation',
        operation: 'run_validation_rules',
        executionId,
        workItemId: active.validationRunId,
        ...(stepAttempt === undefined ? {} : { attempt: stepAttempt }),
        retryable: shouldRetry,
        errorProjection: { ...observed.failure.projection, retryable: shouldRetry },
      });
    }
    if (shouldRetry) return Object.freeze({ kind: 'retry' as const });

    const terminalReport = !deadlineExpired && currentTimeMillis() >= active.deadlineAt.getTime()
      ? timedOut()
      : report.status === 'failed' && report.failure.retryable
        ? { ...report, failure: { ...report.failure, retryable: false } }
        : report;
    const persisted = await runFailurePhase('validation_finalize', () => (
      options.runTransaction(async (transaction) => (
        unwrapValidationPersistenceResult(
          await options.persistence.finalizeRun(transaction, {
            execution: active,
            report: terminalReport,
          }),
        )
      ))
    ));
    return persisted === null
      ? Object.freeze({ kind: 'obsolete' as const })
      : settledResult(persisted);
  }

  async function executeAttempt(
    validationRunId: string,
    executionId: string,
    settleOnly: boolean,
    stepAttempt?: number,
    finalAttempt = false,
  ): Promise<WorkshopValidationExecutionAttemptResult> {
    try {
      const execution = await runFailurePhase('validation_execution', () => (
        options.runTransaction(async (transaction) => (
          unwrapValidationPersistenceResult(
            await options.persistence.beginExecution(transaction, validationRunId),
          )
        ))
      ));
      return await finishAttempt(execution, settleOnly, executionId, stepAttempt, finalAttempt);
    } catch (error) {
      // A failure the step retries is otherwise unseen, so report it before
      // the framework serializes the error and loses its original cause chain.
      // The Workflow step reports the failure of its final attempt.
      if (!finalAttempt) {
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'workflow',
          subsystem: 'validation',
          operation: settleOnly ? 'settle_validation' : 'execute_validation',
          executionId,
          workItemId: validationRunId,
          ...(stepAttempt === undefined ? {} : { attempt: stepAttempt }),
          retryable: true,
        });
      }
      throw error;
    }
  }

  return Object.freeze({
    ...createWorkshopValidationRequestOperations(options),

    executeValidationAttempt(validationRunId, executionId, stepAttempt, finalAttempt) {
      return executeAttempt(validationRunId, executionId, false, stepAttempt, finalAttempt);
    },

    settleValidationRun(validationRunId, executionId, stepAttempt, finalAttempt) {
      return executeAttempt(validationRunId, executionId, true, stepAttempt, finalAttempt);
    },
  });
}

export function createWorkshopValidationRequestOperations<Transaction>(
  options: CreateWorkshopValidationRequestOperationsOptions<Transaction>,
): WorkshopValidationRequestOperations<Transaction> {
  const generateId = options.generateId ?? uuidV7;
  const currentIdentity = createValidationCurrentIdentity(options.registry);

  return Object.freeze({
    async prepareValidationRun(actor, transaction, command) {
      runFailurePhaseSync('validation_admission', () => (
        requireWorkshopCapability(actor, 'submit_owned_mod')
      ));
      const identity = {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        rulesetVersion: options.registry.rulesetVersion,
      } as const;
      let catalog: FrozenWorkshopValidationCatalog | null = null;
      let admission = await runFailurePhase('validation_admission', async () => (
        unwrapValidationPersistenceResult(
          await options.persistence.admitRunPreparation(transaction, identity),
        )
      ));
      if (admission.kind === 'catalog_required') {
        catalog = await runFailurePhase('catalog_snapshot', () => (
          options.catalog.readCurrent(transaction)
        ));
        const catalogHash = catalog.catalogHash;
        admission = await runFailurePhase('validation_admission', async () => (
          unwrapValidationPersistenceResult(
            await options.persistence.admitRunPreparation(transaction, {
              ...identity,
              catalogHash,
            }),
          )
        ));
      }
      if (admission.kind === 'reused') {
        const reused = admission.prepared;
        const reusedIdentity = runFailurePhaseSync('validation_admission', () => {
          if (catalog === null) {
            throw new WorkshopValidationError(
              'VALIDATION_INFRASTRUCTURE_FAILED',
              'An exact reusable validation run is missing its catalog identity',
            );
          }
          return currentIdentity(catalog.catalogHash);
        });
        return Object.freeze({
          validationRunId: reused.validationRunId,
          created: false,
          run: runFailurePhaseSync('response_projection', () => projectPersistedValidationRun(
            reused.run,
            reusedIdentity,
          )),
        });
      }
      const admitted = runFailurePhaseSync('validation_admission', () => {
        if (admission.kind !== 'admitted') {
          throw new WorkshopValidationError(
            'VALIDATION_INFRASTRUCTURE_FAILED',
            'Workshop validation admission did not reach a stable decision',
          );
        }
        return admission;
      });
      catalog ??= await runFailurePhase('catalog_snapshot', () => (
        options.catalog.readCurrent(transaction)
      ));
      const frozenCatalog = catalog;
      const prepared = await runFailurePhase('validation_snapshot', async () => (
        unwrapValidationPersistenceResult(
          await options.persistence.prepareRun(transaction, {
            actor,
            draftId: command.data.draftId,
            expectedRevision: command.data.expectedRevision,
            snapshotId: generateId(),
            validationRunId: generateId(),
            catalog: frozenCatalog,
            registry: options.registry,
            admission: admitted,
          }),
        )
      ));
      return Object.freeze({
        validationRunId: prepared.validationRunId,
        created: prepared.created,
        run: runFailurePhaseSync('response_projection', () => projectPersistedValidationRun(
          prepared.run,
          currentIdentity(frozenCatalog.catalogHash),
        )),
      });
    },

    async promoteValidatedSubmission(actor, transaction, command) {
      const begun = await runFailurePhase('submission_prepare', async () => {
        requireWorkshopCapability(actor, 'submit_owned_mod');
        return unwrapValidationPersistenceResult(
          await options.persistence.beginSubmission(transaction, {
            actor,
            draftId: command.data.draftId,
            expectedRevision: command.data.expectedRevision,
          }),
        );
      });
      if (begun.kind === 'replay') {
        const boundRun = await runFailurePhase('submission_prepare', async () => (
          unwrapValidationPersistenceResult(
            await options.persistence.readRun(transaction, {
              actor,
              validationRunId: begun.submission.validationRunId,
            }),
          )
        ));
        return Object.freeze({
          outcome: runFailurePhaseSync('submission_prepare', () => {
            if (boundRun.report === null || boundRun.reportHash === null) {
              throw new WorkshopValidationError(
                'VALIDATION_INFRASTRUCTURE_FAILED',
                'A replayed Workshop submission is missing its immutable report',
              );
            }
            return createSubmittedOutcome(
              begun.submission,
              boundRun.report,
              boundRun.reportHash,
            );
          }),
          cleanupOutboxIds: Object.freeze([]),
        });
      }

      const catalog = await runFailurePhase('catalog_snapshot', () => (
        options.catalog.readCurrent(transaction)
      ));
      const candidate = await runFailurePhase('submission_candidate', async () => (
        unwrapValidationPersistenceResult(
          await options.persistence.loadSubmissionCandidate(transaction, {
            target: begun.target,
            catalogHash: catalog.catalogHash,
            registry: options.registry,
          }),
        )
      ));
      const promoted = await runFailurePhase('submission_promote', async () => (
        unwrapValidationPersistenceResult(
          await options.persistence.promoteSubmission(transaction, {
            actor,
            target: begun.target,
            candidate,
            submissionId: generateId(),
            content: candidate.content,
          }),
        )
      ));
      return Object.freeze({
        outcome: runFailurePhaseSync('submission_promote', () => createSubmittedOutcome(
          promoted.submission,
          candidate.report,
          candidate.reportHash,
        )),
        cleanupOutboxIds: promoted.cleanupOutboxIds,
      });
    },
  });
}
