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
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmittedVersionV1,
  type ValidationExecutionReportDataV1,
  type ValidationRunReadModelV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import { v7 as uuidV7 } from 'uuid';

import type { WorkshopValidationCatalogPort } from './catalog';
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
};

function unwrapPersistenceResult<Value>(
  result: ValidationPersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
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
  ) => Promise<Readonly<{ validationRunId: string }>>;
  executeValidationRun: (
    validationRunId: string,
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

  return Object.freeze({
    async prepareValidationRun(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'submit_owned_mod');
      const command = validateDraftCommandSchemaV1.parse(rawCommand);
      const catalog = await options.catalog.readCurrent(transaction);
      return unwrapPersistenceResult(await options.persistence.prepareRun(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        snapshotId: generateId(),
        validationRunId: generateId(),
        catalog,
        registry: options.registry,
      }));
    },

    async executeValidationRun(validationRunId) {
      const claimed = await options.runTransaction(async (transaction) => (
        unwrapPersistenceResult(
          await options.persistence.claimRun(
            transaction,
            validationRunId,
            generateId(),
          ),
        )
      ));
      if (claimed.kind === 'settled') {
        return projectPersistedValidationRun(
          claimed.run,
          await readCurrentIdentity(),
        );
      }
      const activeClaim = claimed.value;

      const registryMatchesClaim = activeClaim.rulesetVersion
          === options.registry.descriptor.rulesetVersion
        && activeClaim.rulesetManifestHash
          === options.registry.descriptor.manifestHash;
      const report = registryMatchesClaim
        ? await runValidationRuleset({
            validationRunId: activeClaim.claim.validationRunId,
            snapshotId: activeClaim.snapshotId,
            snapshot: activeClaim.snapshot,
            snapshotHash: activeClaim.snapshotHash,
            registry: options.registry,
          }, {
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
      let terminalReport = report;
      let submissionCandidate: EncodedSubmissionContent | null = null;
      if (report.status === 'completed' && report.summary.gate === 'passed') {
        const encoded = encodeValidatedSnapshotSubmissionCandidate({
          validationRunId: activeClaim.claim.validationRunId,
          snapshotId: activeClaim.snapshotId,
          snapshotHash: activeClaim.snapshotHash,
          snapshot: activeClaim.snapshot,
          report,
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
            validationRunId: report.validationRunId,
            snapshotId: report.snapshotId,
            draftId: report.draftId,
            revision: report.revision,
            sourceDraftHash: report.sourceDraftHash,
            snapshotHash: report.snapshotHash,
            catalogHash: report.catalogHash,
            rulesetVersion: report.rulesetVersion,
            rulesetManifestHash: report.rulesetManifestHash,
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
      return projectPersistedValidationRun(persisted, await readCurrentIdentity());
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
