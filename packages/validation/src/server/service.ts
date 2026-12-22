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
import * as Clock from 'effect/Clock';
import { v7 as uuidV7 } from 'uuid';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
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
import type { WorkshopValidationRuleInput } from '@daoyuan/rules/submission';
import {
  runValidationRuleset,
  type ValidationReplacementOriginalSource,
  type ValidationRunnerFailureDiagnostics,
} from './runner';
import type { EntryContentResolver } from '@daoyuan/domain/entry-content/resource';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep, withLent } from '@daoyuan/effect-kit/ports';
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
  | Readonly<{ kind: 'obsolete' }>
  /** The attempt recorded this failure and expects another one; in process only. */
  | Readonly<{ kind: 'retry'; cause: unknown }>;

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
  registry: Ruleset<WorkshopValidationRuleInput, ValidationRuleFindingV1>;
  /** A resolver over one package's private Regex/script resources, per run. */
  createEntryContentResolver: (packageRecordId: string) => EntryContentResolver;
  /** Supplies the originals that replacements patch; see `ValidationReplacementOriginalSource`. */
  replacementOriginals?: ValidationReplacementOriginalSource;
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

  /** Runs `operation` in one transaction; its failure rolls the transaction back. */
  function runInTransaction<A>(
    operation: (transaction: Transaction) => Effect.Effect<A, unknown>,
  ): Effect.Effect<A, unknown> {
    return withLent((use) => options.runTransaction(use), operation);
  }

  const finishAttempt = Effect.fn('validation.finish-attempt')(function* (
    execution: BeginValidationExecutionResult,
    settleOnly: boolean,
    executionId: string,
    stepAttempt: number | undefined,
    finalAttempt: boolean,
  ): Effect.fn.Return<WorkshopValidationExecutionAttemptResult, unknown> {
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
          ? (yield* awaitPort(runValidationRuleset({
              validationRunId: active.validationRunId,
              snapshotId: active.snapshotId,
              snapshot: active.snapshot,
              snapshotHash: active.snapshotHash,
              legacySnapshot: active.legacySnapshot,
              registry: options.registry,
              entryContent: options.createEntryContentResolver(active.snapshot.packageRecordId),
              ...(options.replacementOriginals === undefined ? {} : { replacementOriginals: options.replacementOriginals }),
            }, {
              aggregateDeadlineAt: active.deadlineAt,
              onFailure: (error, projection) => { observed.failure = { error, projection }; },
              runner,
            })))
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
        terminal: !shouldRetry,
        errorProjection: { ...observed.failure.projection, retryable: shouldRetry },
      });
    }
    if (shouldRetry) return Object.freeze({ kind: 'retry' as const, cause: observed.failure?.error });

    const terminalReport = !deadlineExpired && currentTimeMillis() >= active.deadlineAt.getTime()
      ? timedOut()
      : report.status === 'failed' && report.failure.retryable
        ? { ...report, failure: { ...report.failure, retryable: false } }
        : report;
    const persisted = yield* runInTransaction((transaction) => portStep(() => options.persistence.finalizeRun(transaction, {
      execution: active,
      report: terminalReport,
    })).pipe(Effect.map(unwrapValidationPersistenceResult))).pipe(withFailurePhase('validation_finalize'));
    return persisted === null
      ? Object.freeze({ kind: 'obsolete' as const })
      : settledResult(persisted);
  });

  const executeAttempt = Effect.fn('validation.execute-attempt')(function* (
    validationRunId: string,
    executionId: string,
    settleOnly: boolean,
    stepAttempt?: number,
    finalAttempt: boolean = false,
  ): Effect.fn.Return<WorkshopValidationExecutionAttemptResult, unknown> {
    return yield* Effect.gen(function* () {
      const execution = yield* runInTransaction((transaction) => (
        portStep(() => options.persistence.beginExecution(transaction, validationRunId))
          .pipe(Effect.map(unwrapValidationPersistenceResult))
      )).pipe(withFailurePhase('validation_execution'));
      return yield* finishAttempt(execution, settleOnly, executionId, stepAttempt, finalAttempt);
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.tapError((error) => Effect.sync(() => {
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
            terminal: false,
            retryable: true,
          });
        }
      })),
    );
  });

  return Object.freeze({
    ...createWorkshopValidationRequestOperations(options),

    executeValidationAttempt(validationRunId, executionId, stepAttempt, finalAttempt) {
      return runPromise(executeAttempt(validationRunId, executionId, false, stepAttempt, finalAttempt), { runner });
    },

    settleValidationRun(validationRunId, executionId, stepAttempt, finalAttempt) {
      return runPromise(executeAttempt(validationRunId, executionId, true, stepAttempt, finalAttempt), { runner });
    },
  });
}

export function createWorkshopValidationRequestOperations<Transaction>(
  options: CreateWorkshopValidationRequestOperationsOptions<Transaction>,
): WorkshopValidationRequestOperations<Transaction> {
  const generateId = options.generateId ?? uuidV7;
  const currentIdentity = createValidationCurrentIdentity(options.registry);

  return Object.freeze({
    prepareValidationRun(actor, transaction, command) {
      return runPromise(Effect.gen(function* () {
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
        let admission = yield* portStep(() => options.persistence.admitRunPreparation(transaction, identity)).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('validation_admission'));
        if (admission.kind === 'catalog_required') {
          catalog = yield* portStep(() => options.catalog.readCurrent(transaction)).pipe(withFailurePhase('catalog_snapshot'));
          const catalogHash = catalog.catalogHash;
          admission = yield* portStep(() => options.persistence.admitRunPreparation(transaction, {
            ...identity,
            catalogHash,
          })).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('validation_admission'));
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
        catalog ??= (yield* portStep(() => options.catalog.readCurrent(transaction)).pipe(withFailurePhase('catalog_snapshot')));
        const frozenCatalog = catalog;
        const prepared = yield* portStep(() => options.persistence.prepareRun(transaction, {
          actor,
          draftId: command.data.draftId,
          expectedRevision: command.data.expectedRevision,
          snapshotId: generateId(),
          validationRunId: generateId(),
          catalog: frozenCatalog,
          registry: options.registry,
          admission: admitted,
        })).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('validation_snapshot'));
        return Object.freeze({
          validationRunId: prepared.validationRunId,
          created: prepared.created,
          run: runFailurePhaseSync('response_projection', () => projectPersistedValidationRun(
            prepared.run,
            currentIdentity(frozenCatalog.catalogHash),
          )),
        });
      }));
    },

    promoteValidatedSubmission(actor, transaction, command) {
      return runPromise(Effect.gen(function* () {
        const begun = yield* Effect.gen(function* () {
          requireWorkshopCapability(actor, 'submit_owned_mod');
          return unwrapValidationPersistenceResult(
            (yield* portStep(() => options.persistence.beginSubmission(transaction, {
              actor,
              draftId: command.data.draftId,
              expectedRevision: command.data.expectedRevision,
            }))),
          );
        }).pipe(withFailurePhase('submission_prepare'));
        if (begun.kind === 'replay') {
          const boundRun = yield* portStep(() => options.persistence.readRun(transaction, {
            actor,
            validationRunId: begun.submission.validationRunId,
          })).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('submission_prepare'));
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

        const catalog = yield* portStep(() => options.catalog.readCurrent(transaction)).pipe(withFailurePhase('catalog_snapshot'));
        const candidate = yield* portStep(() => options.persistence.loadSubmissionCandidate(transaction, {
          target: begun.target,
          catalogHash: catalog.catalogHash,
          registry: options.registry,
        })).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('submission_candidate'));
        const promoted = yield* portStep(() => options.persistence.promoteSubmission(transaction, {
          actor,
          target: begun.target,
          candidate,
          submissionId: generateId(),
          content: candidate.content,
        })).pipe(Effect.map(unwrapValidationPersistenceResult), withFailurePhase('submission_promote'));
        return Object.freeze({
          outcome: runFailurePhaseSync('submission_promote', () => createSubmittedOutcome(
            promoted.submission,
            candidate.report,
            candidate.reportHash,
          )),
          cleanupOutboxIds: promoted.cleanupOutboxIds,
        });
      }));
    },
  });
}
