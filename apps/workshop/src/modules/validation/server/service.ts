import 'server-only';

import type { Ruleset } from '@daoyuan/rule-engine/engine';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  submitDraftOutcomeSchemaV1,
  validationExecutionReportDataSchemaV1,
  validationWorkflowRunIdSchema,
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmitDraftCommandV1,
  type SubmittedVersionV1,
  type ValidateDraftCommandV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import {
  type ValidationSnapshotDataV2,
} from '@daoyuan/domain/submission/validation-snapshot';
import { v7 as uuidV7 } from 'uuid';
import { WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS } from '@daoyuan/database/workshop/schema';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type {
  FrozenWorkshopValidationCatalog,
  WorkshopValidationCatalogPort,
} from './catalog';
import type {
  ClaimValidationRunResult,
  EncodedSubmissionContent,
  ValidationWorkflowRecoveryClaim,
  WorkshopValidationPersistence,
} from './persistence';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from './submission-projection';
import { runValidationRuleset, type ValidationRunnerFailureDiagnostics } from './runner';
import { unwrapValidationPersistenceResult } from './persistence-result';
import { projectPersistedValidationRun } from './run-read-model';

type ValidationExecutionFailureCode = Extract<
  ValidationExecutionReportDataV1,
  Readonly<{ status: 'failed' }>
>['failure']['code'];

type WorkshopValidationIdGenerator = () => string;
type WorkshopValidationTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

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
  /** `stepAttempt` is the provider's 1-based step attempt, for diagnostics only. */
  executeValidationAttempt: (
    validationRunId: string,
    workflowRunId: string,
    stepAttempt?: number,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
  settleValidationRun: (
    validationRunId: string,
    workflowRunId: string,
    stepAttempt?: number,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
  settleExhaustedRecoveryClaim: (
    recovery: ValidationWorkflowRecoveryClaim,
  ) => Promise<WorkshopValidationExecutionAttemptResult | Readonly<{ kind: 'lost' }>>;
}>;

export type WorkshopValidationExecutionAttemptResult =
  | Readonly<{
    kind: 'settled';
    run: ValidationRunReadModelV1 & Readonly<{
      status: 'completed' | 'failed';
    }>;
  }>
  | Readonly<{
    kind: 'busy' | 'retry';
    run: ValidationRunReadModelV1;
    retryAfterSeconds: number;
  }>;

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
  registry: Ruleset<ValidationSnapshotDataV2, ValidationRuleFindingV1>;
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
  const generateId = options.generateId ?? uuidV7;
  const currentIdentity = createValidationCurrentIdentity(options.registry);
  const readCurrentIdentity = () => runFailurePhase('catalog_snapshot', () => (
    options.runTransaction(async (transaction) => (
      currentIdentity((await options.catalog.readCurrent(transaction)).catalogHash)
    ))
  ));

  async function finishAttempt(
    claimed: ClaimValidationRunResult,
    settleOnly: boolean,
    claimStartedAt = performance.now(),
  ): Promise<WorkshopValidationExecutionAttemptResult> {
    if (claimed.kind === 'settled') {
      const run = projectPersistedValidationRun(
        claimed.run,
        await readCurrentIdentity(),
      );
      if (run.status !== 'completed' && run.status !== 'failed') {
        throw new WorkshopValidationError(
          'VALIDATION_INFRASTRUCTURE_FAILED',
          'A settled Workshop validation run is not terminal',
        );
      }
      return Object.freeze({ kind: 'settled' as const, run });
    }
    if (claimed.kind === 'busy') {
      return Object.freeze({
        kind: 'busy' as const,
        run: projectPersistedValidationRun(
          claimed.run,
          await readCurrentIdentity(),
        ),
        retryAfterSeconds: claimed.retryAfterSeconds,
      });
    }
    const activeClaim = claimed.value;
    const deadlineExpired = Date.now() >= activeClaim.deadlineAt.getTime();
    const budgetExhausted = settleOnly
      || claimed.kind === 'exhausted'
      || deadlineExpired;

    // Every terminal failure decided here keeps the claimed run's identity.
    const failedReport = (
      code: ValidationExecutionFailureCode,
      message: string,
    ) => validationExecutionReportDataSchemaV1.parse({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      draftId: activeClaim.snapshot.draftId,
      revision: activeClaim.snapshot.revision,
      sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
      snapshotHash: activeClaim.snapshotHash,
      catalogHash: activeClaim.snapshot.catalogHash,
      rulesetVersion: activeClaim.rulesetVersion,
      status: 'failed',
      failure: { code, message, retryable: false },
    });

    const registryMatchesClaim = activeClaim.rulesetVersion
      === options.registry.rulesetVersion;
    let lastRenewalStartedAt = claimStartedAt;
    const observed: { failure?: Readonly<{ error: unknown; projection: ValidationRunnerFailureDiagnostics }> } = {};
    const report = budgetExhausted
      ? deadlineExpired
        ? failedReport(
            'rule_execution_timed_out',
            'The validation execution deadline was exceeded',
          )
        : failedReport(
            'rule_execution_failed',
            'The validation execution attempts were exhausted',
          )
      : registryMatchesClaim
        ? await runValidationRuleset({
            validationRunId: activeClaim.claim.validationRunId,
            snapshotId: activeClaim.snapshotId,
            snapshot: activeClaim.snapshot,
            snapshotHash: activeClaim.snapshotHash,
            registry: options.registry,
          }, {
            aggregateDeadlineAt: activeClaim.deadlineAt,
            onFailure: (error, projection) => { observed.failure = { error, projection }; },
            onRuleComplete: async () => {
              // A rule is bounded to 5 seconds. Renew after one third of the
              // 45-second lease, leaving time for the next rule and database IO.
              const renewalStartedAt = performance.now();
              if (renewalStartedAt - lastRenewalStartedAt
                < WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS * 1_000 / 3) return;
              unwrapValidationPersistenceResult(await options.runTransaction((transaction) => (
                options.persistence.renewRunClaim(transaction, activeClaim.claim)
              )));
              // Measure from before the transaction, so its latency is included.
              lastRenewalStartedAt = renewalStartedAt;
            },
          })
        : failedReport(
            'ruleset_integrity_failed',
            'The validation ruleset could not be verified',
          );

    const shouldRetry = report.status === 'failed'
      && report.failure.retryable
      && activeClaim.canRetry
      && Date.now() < activeClaim.deadlineAt.getTime();
    if (observed.failure !== undefined) {
      reportWorkshopFailure(observed.failure.error, {
        level: shouldRetry ? 'warning' : 'error',
        boundary: 'workflow',
        subsystem: 'validation',
        operation: 'run_validation_rules',
        executionId: activeClaim.claim.workflowRunId,
        workItemId: activeClaim.claim.validationRunId,
        attempt: activeClaim.attemptCount,
        retryable: shouldRetry,
        errorProjection: { ...observed.failure.projection, retryable: shouldRetry },
      });
    }
    if (shouldRetry) {
      await runFailurePhase('validation_claim', async () => (
        unwrapValidationPersistenceResult(await options.runTransaction((transaction) => (
          options.persistence.releaseRunClaim(transaction, activeClaim.claim)
        )))
      ));
      return Object.freeze({
        kind: 'retry' as const,
        run: projectPersistedValidationRun(
          activeClaim.run,
          await readCurrentIdentity(),
        ),
        retryAfterSeconds: 1,
      });
    }

    let terminalReport = report.status === 'failed' && report.failure.retryable
      ? validationExecutionReportDataSchemaV1.parse({
          ...report,
          failure: {
            ...report.failure,
            retryable: false,
          },
        })
      : report;
    let submissionCandidate: EncodedSubmissionContent | null = null;
    if (terminalReport.status === 'completed' && terminalReport.summary.gate === 'passed') {
      const encoded = encodeValidatedSnapshotSubmissionCandidate({
        validationRunId: activeClaim.claim.validationRunId,
        snapshotId: activeClaim.snapshotId,
        snapshotHash: activeClaim.snapshotHash,
        rulesetVersion: activeClaim.rulesetVersion,
        snapshot: activeClaim.snapshot,
        report: terminalReport,
      });
      if (encoded.success) {
        submissionCandidate = {
          envelope: encoded.envelope,
          contentHash: encoded.contentHash,
          payloadBytes: encoded.payloadBytes,
          assetIds: encoded.assetIds,
        };
      } else {
        terminalReport = failedReport(
          'ruleset_integrity_failed',
          'The passing ruleset did not produce a strict submission candidate',
        );
      }
    }
    const persisted = await runFailurePhase('validation_finalize', () => (
      options.runTransaction(async (transaction) => (
        unwrapValidationPersistenceResult(
          await options.persistence.finalizeRun(transaction, {
            claim: activeClaim.claim,
            report: terminalReport,
            submissionCandidate,
          }),
        )
      ))
    ));
    const run = projectPersistedValidationRun(
      persisted,
      await readCurrentIdentity(),
    );
    if (run.status !== 'completed' && run.status !== 'failed') {
      throw new WorkshopValidationError(
        'VALIDATION_INFRASTRUCTURE_FAILED',
        'A finalized Workshop validation run is not terminal',
      );
    }
    return Object.freeze({ kind: 'settled' as const, run });
  }

  async function executeAttempt(
    validationRunId: string,
    rawWorkflowRunId: string,
    settleOnly: boolean,
    stepAttempt?: number,
  ): Promise<WorkshopValidationExecutionAttemptResult> {
    const workflowRunId = validationWorkflowRunIdSchema.parse(rawWorkflowRunId);
    const claimStartedAt = performance.now();
    try {
      const claimed = await runFailurePhase('validation_claim', () => (
        options.runTransaction(async (transaction) => (
          unwrapValidationPersistenceResult(
            await options.persistence.claimRun(
              transaction,
              validationRunId,
              workflowRunId,
              generateId(),
            ),
          )
        ))
      ));
      return await finishAttempt(claimed, settleOnly, claimStartedAt);
    } catch (error) {
      // Durable retries may later settle successfully, so report before the
      // framework serializes the error and loses its original cause chain.
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'workflow',
        subsystem: 'validation',
        operation: settleOnly ? 'settle_validation' : 'execute_validation',
        executionId: workflowRunId,
        workItemId: validationRunId,
        ...(stepAttempt === undefined ? {} : { attempt: stepAttempt }),
        retryable: true,
      });
      throw error;
    }
  }

  return Object.freeze({
    ...createWorkshopValidationRequestOperations(options),

    executeValidationAttempt(validationRunId, workflowRunId, stepAttempt) {
      return executeAttempt(validationRunId, workflowRunId, false, stepAttempt);
    },

    settleValidationRun(validationRunId, workflowRunId, stepAttempt) {
      return executeAttempt(validationRunId, workflowRunId, true, stepAttempt);
    },

    async settleExhaustedRecoveryClaim(recovery) {
      const claimed = await options.runTransaction(async (transaction) => (
        unwrapValidationPersistenceResult(
          await options.persistence.claimRunForRecovery(
            transaction,
            recovery,
            generateId(),
          ),
        )
      ));
      return claimed === null
        ? Object.freeze({ kind: 'lost' as const })
        : finishAttempt(claimed, true);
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
