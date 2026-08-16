import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  submitDraftCommandSchemaV1,
  submitDraftOutcomeSchemaV1,
  validateDraftCommandSchemaV1,
  validationExecutionReportDataSchemaV1,
  validationRunReadModelSchemaV1,
  validationWorkflowRunIdSchema,
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmittedVersionV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import { v7 as uuidV7 } from 'uuid';

import type {
  FrozenWorkshopValidationCatalog,
  WorkshopValidationCatalogPort,
} from './catalog';
import type {
  EncodedSubmissionContent,
  PersistedValidationRunRead,
  ValidationPersistenceResult,
  WorkshopValidationPersistence,
} from './persistence';
import { encodeValidationExecutionReport } from './canonical';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from './submission-projection';
import type { ValidationRulesetRegistry } from './registry';
import { runValidationRuleset } from './runner';
import { WorkshopValidationAdmissionError } from './admission-error';

export type WorkshopValidationIdGenerator = () => string;
export type WorkshopValidationTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

const failureMessages: Readonly<Record<WorkshopValidationErrorCode, string>> = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  VALIDATION_RUN_NOT_FOUND: 'The requested Workshop validation run does not exist',
  SOURCE_BINDING_INVALID: 'The Workshop draft asset sources are inconsistent',
  INHERITED_SOURCE_UNAVAILABLE: 'Inherited Workshop release sources are not available yet',
  CATALOG_SNAPSHOT_FAILED: 'The trusted Workshop catalog could not be frozen',
  VALIDATION_INFRASTRUCTURE_FAILED: 'Workshop validation could not complete',
  VALIDATION_BLOCKED: 'The Workshop submission is blocked by validation findings',
  VALIDATION_RUN_STALE: 'The Workshop validation run is no longer current',
  SUBMISSION_CONFLICT: 'The Workshop submission conflicts with current package state',
  MUTABLE_DRAFT_QUOTA_EXCEEDED:
    'The publisher unpublished content quota would be exceeded',
};

function unwrapPersistenceResult<Value>(
  result: ValidationPersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  if (result.retryAfterSeconds !== undefined) {
    throw new WorkshopValidationAdmissionError(result.retryAfterSeconds);
  }
  throw new WorkshopValidationError(result.code, failureMessages[result.code]);
}

function requireDate(value: Date | null, field: string): Date {
  if (value === null || Number.isNaN(value.getTime())) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      `Persisted Workshop validation ${field} is invalid`,
    );
  }
  return value;
}

function createSubmittedOutcome(
  submission: SubmittedVersionV1,
  report: ValidationExecutionReportDataV1,
): SubmitDraftOutcomeV1 {
  if (report.status !== 'completed' || report.summary.gate !== 'passed') {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'A Workshop submission is not backed by a passing validation report',
    );
  }
  if (encodeValidationExecutionReport(report).reportHash !== submission.reportHash) {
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

export function projectPersistedValidationRun(
  run: PersistedValidationRunRead,
  current: Readonly<{
    rulesetVersion: string;
    rulesetManifestHash: string;
    catalogHash: string;
  }>,
): ValidationRunReadModelV1 {
  const staleReasons: Array<
    'revision_changed' | 'ruleset_changed' | 'catalog_changed' | 'workflow_not_editable'
  > = [];
  if (run.currentRevision !== run.revision) staleReasons.push('revision_changed');
  if (
    run.rulesetVersion !== current.rulesetVersion
    || run.rulesetManifestHash !== current.rulesetManifestHash
  ) {
    staleReasons.push('ruleset_changed');
  }
  if (run.catalogHash !== current.catalogHash) staleReasons.push('catalog_changed');
  if (run.currentWorkflowStatus !== 'draft' || run.draftFrozen) {
    staleReasons.push('workflow_not_editable');
  }

  const identity = {
    validationRunId: run.validationRunId,
    snapshotId: run.snapshotId,
    draftId: run.draftId,
    revision: run.revision,
    snapshotHash: run.snapshotHash,
    catalogHash: run.catalogHash,
    rulesetVersion: run.rulesetVersion,
    rulesetManifestHash: run.rulesetManifestHash,
    staleReasons,
    isStale: staleReasons.length > 0,
    queuedAt: run.createdAt.toISOString(),
  } as const;

  if (run.status === 'queued') {
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'queued',
      canSubmit: false,
    });
  }

  const startedAt = requireDate(run.startedAt, 'start time').toISOString();
  if (run.status === 'running') {
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'running',
      startedAt,
      canSubmit: false,
    });
  }

  const report = run.report;
  if (report === null || report.status !== run.status) {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Persisted Workshop validation report does not match its run state',
    );
  }
  const completedAt = requireDate(run.completedAt, 'completion time').toISOString();
  if (run.status === 'failed') {
    if (report.status !== 'failed') {
      throw new WorkshopValidationError(
        'VALIDATION_INFRASTRUCTURE_FAILED',
        'Persisted Workshop validation failure report is invalid',
      );
    }
    return validationRunReadModelSchemaV1.parse({
      ...identity,
      status: 'failed',
      startedAt,
      failedAt: completedAt,
      report,
      canSubmit: false,
    });
  }
  if (report.status !== 'completed') {
    throw new WorkshopValidationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Persisted Workshop validation completion report is invalid',
    );
  }
  return validationRunReadModelSchemaV1.parse({
    ...identity,
    status: 'completed',
    startedAt,
    completedAt,
    report,
    canSubmit: report.summary.gate === 'passed' && staleReasons.length === 0,
  });
}

export type WorkshopValidationService<Transaction> = Readonly<{
  prepareValidationRun: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<Readonly<{
    validationRunId: string;
    created: boolean;
    run: ValidationRunReadModelV1;
  }>>;
  executeValidationAttempt: (
    validationRunId: string,
    workflowRunId: string,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
  settleValidationRun: (
    validationRunId: string,
    workflowRunId: string,
  ) => Promise<WorkshopValidationExecutionAttemptResult>;
  executeValidationRun: (
    validationRunId: string,
    workflowRunId?: string,
  ) => Promise<ValidationRunReadModelV1>;
  readValidationRun: (
    actor: WorkshopActor,
    transaction: Transaction,
    validationRunId: string,
  ) => Promise<ValidationRunReadModelV1>;
  promoteValidatedSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SubmitDraftOutcomeV1>;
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

export type CreateWorkshopValidationServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopValidationPersistence<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  registry: ValidationRulesetRegistry;
  runTransaction: WorkshopValidationTransactionRunner<Transaction>;
  generateId?: WorkshopValidationIdGenerator;
}>;

export function createWorkshopValidationService<Transaction>(
  options: CreateWorkshopValidationServiceOptions<Transaction>,
): WorkshopValidationService<Transaction> {
  const generateId = options.generateId ?? uuidV7;
  const currentIdentity = (catalogHash: string) => Object.freeze({
    rulesetVersion: options.registry.descriptor.rulesetVersion,
    rulesetManifestHash: options.registry.descriptor.manifestHash,
    catalogHash,
  });
  const readCurrentIdentity = () => options.runTransaction(async (transaction) => (
    currentIdentity((await options.catalog.readCurrent(transaction)).catalogHash)
  ));

  async function executeAttempt(
    validationRunId: string,
    rawWorkflowRunId: string,
    settleOnly: boolean,
  ): Promise<WorkshopValidationExecutionAttemptResult> {
    const workflowRunId = validationWorkflowRunIdSchema.parse(rawWorkflowRunId);
    const claimed = await options.runTransaction(async (transaction) => (
      unwrapPersistenceResult(
        await options.persistence.claimRun(
          transaction,
          validationRunId,
          workflowRunId,
          generateId(),
        ),
      )
    ));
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

    const budgetFailure = () => validationExecutionReportDataSchemaV1.parse({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      draftId: activeClaim.snapshot.draftId,
      revision: activeClaim.snapshot.revision,
      sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
      snapshotHash: activeClaim.snapshotHash,
      catalogHash: activeClaim.snapshot.catalogHash,
      rulesetVersion: activeClaim.rulesetVersion,
      rulesetManifestHash: activeClaim.rulesetManifestHash,
      status: 'failed',
      failure: {
        code: 'rule_execution_timed_out',
        message: 'The validation execution budget was exhausted',
        retryable: false,
      },
    });

    const registryMatchesClaim = activeClaim.rulesetVersion
        === options.registry.descriptor.rulesetVersion
      && activeClaim.rulesetManifestHash
        === options.registry.descriptor.manifestHash;
    const report = budgetExhausted
      ? budgetFailure()
      : registryMatchesClaim
        ? await runValidationRuleset({
            validationRunId: activeClaim.claim.validationRunId,
            snapshotId: activeClaim.snapshotId,
            snapshot: activeClaim.snapshot,
            snapshotHash: activeClaim.snapshotHash,
            registry: options.registry,
          }, {
            aggregateDeadlineAt: activeClaim.deadlineAt,
            onRuleComplete: async () => {
              unwrapPersistenceResult(await options.runTransaction((transaction) => (
                options.persistence.renewRunClaim(transaction, activeClaim.claim)
              )));
            },
          })
        : validationExecutionReportDataSchemaV1.parse({
            validationRunId: activeClaim.claim.validationRunId,
            snapshotId: activeClaim.snapshotId,
            draftId: activeClaim.snapshot.draftId,
            revision: activeClaim.snapshot.revision,
            sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
            snapshotHash: activeClaim.snapshotHash,
            catalogHash: activeClaim.snapshot.catalogHash,
            rulesetVersion: activeClaim.rulesetVersion,
            rulesetManifestHash: activeClaim.rulesetManifestHash,
            status: 'failed',
            failure: {
              code: 'ruleset_integrity_failed',
              message: 'The validation ruleset could not be verified',
              retryable: false,
            },
          });

    if (
      report.status === 'failed'
      && report.failure.retryable
      && activeClaim.canRetry
      && Date.now() < activeClaim.deadlineAt.getTime()
    ) {
      unwrapPersistenceResult(await options.runTransaction((transaction) => (
        options.persistence.releaseRunClaim(transaction, activeClaim.claim)
      )));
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
            message: 'The validation execution budget was exhausted',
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
        terminalReport = validationExecutionReportDataSchemaV1.parse({
          validationRunId: terminalReport.validationRunId,
          snapshotId: terminalReport.snapshotId,
          draftId: terminalReport.draftId,
          revision: terminalReport.revision,
          sourceDraftHash: terminalReport.sourceDraftHash,
          snapshotHash: terminalReport.snapshotHash,
          catalogHash: terminalReport.catalogHash,
          rulesetVersion: terminalReport.rulesetVersion,
          rulesetManifestHash: terminalReport.rulesetManifestHash,
          status: 'failed',
          failure: {
            code: 'ruleset_integrity_failed',
            message: 'The passing ruleset did not produce a strict submission candidate',
            retryable: false,
          },
        });
      }
    }
    const persisted = await options.runTransaction(async (transaction) => (
      unwrapPersistenceResult(
        await options.persistence.finalizeRun(transaction, {
          claim: activeClaim.claim,
          report: terminalReport,
          submissionCandidate,
        }),
      )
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

  return Object.freeze({
    async prepareValidationRun(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'submit_owned_mod');
      const command = validateDraftCommandSchemaV1.parse(rawCommand);
      const identity = {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        rulesetVersion: options.registry.descriptor.rulesetVersion,
        rulesetManifestHash: options.registry.descriptor.manifestHash,
      } as const;
      let catalog: FrozenWorkshopValidationCatalog | null = null;
      let admission = unwrapPersistenceResult(
        await options.persistence.admitRunPreparation(transaction, identity),
      );
      if (admission.kind === 'catalog_required') {
        catalog = await options.catalog.readCurrent(transaction);
        admission = unwrapPersistenceResult(
          await options.persistence.admitRunPreparation(transaction, {
            ...identity,
            catalogHash: catalog.catalogHash,
          }),
        );
      }
      if (admission.kind === 'reused') {
        if (catalog === null) {
          throw new WorkshopValidationError(
            'VALIDATION_INFRASTRUCTURE_FAILED',
            'An exact reusable validation run is missing its catalog identity',
          );
        }
        return Object.freeze({
          validationRunId: admission.prepared.validationRunId,
          created: false,
          run: projectPersistedValidationRun(
            admission.prepared.run,
            currentIdentity(catalog.catalogHash),
          ),
        });
      }
      if (admission.kind !== 'admitted') {
        throw new WorkshopValidationError(
          'VALIDATION_INFRASTRUCTURE_FAILED',
          'Workshop validation admission did not reach a stable decision',
        );
      }
      catalog ??= await options.catalog.readCurrent(transaction);
      const prepared = unwrapPersistenceResult(
        await options.persistence.prepareRun(transaction, {
          actor,
          draftId: command.data.draftId,
          expectedRevision: command.data.expectedRevision,
          snapshotId: generateId(),
          validationRunId: generateId(),
          catalog,
          registry: options.registry,
          admission,
        }),
      );
      return Object.freeze({
        validationRunId: prepared.validationRunId,
        created: prepared.created,
        run: projectPersistedValidationRun(
          prepared.run,
          currentIdentity(catalog.catalogHash),
        ),
      });
    },

    executeValidationAttempt(validationRunId, workflowRunId) {
      return executeAttempt(validationRunId, workflowRunId, false);
    },

    settleValidationRun(validationRunId, workflowRunId) {
      return executeAttempt(validationRunId, workflowRunId, true);
    },

    async executeValidationRun(validationRunId, workflowRunId = `direct:${generateId()}`) {
      return (await executeAttempt(validationRunId, workflowRunId, false)).run;
    },

    async readValidationRun(actor, transaction, validationRunId) {
      const catalog = await options.catalog.readCurrent(transaction);
      const persisted = unwrapPersistenceResult(
        await options.persistence.readRun(transaction, { actor, validationRunId }),
      );
      return projectPersistedValidationRun(
        persisted,
        currentIdentity(catalog.catalogHash),
      );
    },

    async promoteValidatedSubmission(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'submit_owned_mod');
      const command = submitDraftCommandSchemaV1.parse(rawCommand);
      const begun = unwrapPersistenceResult(
        await options.persistence.beginSubmission(transaction, {
          actor,
          draftId: command.data.draftId,
          expectedRevision: command.data.expectedRevision,
        }),
      );
      if (begun.kind === 'replay') {
        const boundRun = unwrapPersistenceResult(
          await options.persistence.readRun(transaction, {
            actor,
            validationRunId: begun.submission.validationRunId,
          }),
        );
        if (boundRun.report === null) {
          throw new WorkshopValidationError(
            'VALIDATION_INFRASTRUCTURE_FAILED',
            'A replayed Workshop submission is missing its immutable report',
          );
        }
        return createSubmittedOutcome(begun.submission, boundRun.report);
      }

      const catalog = await options.catalog.readCurrent(transaction);
      const candidate = unwrapPersistenceResult(
        await options.persistence.loadSubmissionCandidate(transaction, {
          target: begun.target,
          catalogHash: catalog.catalogHash,
          registry: options.registry,
        }),
      );
      const submission = unwrapPersistenceResult(
        await options.persistence.promoteSubmission(transaction, {
          actor,
          target: begun.target,
          candidate,
          submissionId: generateId(),
          content: candidate.content,
        }),
      );
      return createSubmittedOutcome(submission, candidate.report);
    },
  });
}
