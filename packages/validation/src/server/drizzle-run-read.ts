import 'server-only';

import {
  hasWorkshopPackageMutationCapability,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import {
  validationExecutionReportMatchesLineage,
  type ValidationExecutionReportDataV1,
  type WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';
import {
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import { and, eq, getTableColumns, isNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationExecutionReport,
  decodeValidationSnapshotIdentity,
  validationSnapshotIdentitySelection,
} from './canonical';
import type { ValidationDraftStateReader } from './draft-port';
import type {
  PersistedValidationRunRead,
  ReadValidationRunRecord,
  ValidationPersistenceResult,
} from './persistence';

// Run/status readers never consume the large persisted submission candidate.
const { submissionCandidateEnvelope: _candidate, ...runColumns } = getTableColumns(workshopValidationRuns);
export const validationRunColumns = runColumns;
type RunRow = Omit<typeof workshopValidationRuns.$inferSelect, 'submissionCandidateEnvelope'>;

const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
  cause?: unknown,
): ValidationPersistenceResult<Value> => ({
  ok: false, code, ...(cause === undefined ? {} : { cause }),
});

function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

export const decodePersistedValidationRun = Effect.fn('validation.decode-persisted-validation-run')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftStateReader,
  run: RunRow,
): Effect.fn.Return<ValidationPersistenceResult<PersistedValidationRunRead>, unknown> {
  function invalid(reason:
    | 'missing_lineage'
    | 'missing_report_hash'
    | 'report_status_or_lineage_mismatch'
    | 'summary_count_mismatch'
    | 'failed_report_has_counts'
    | 'failure_start_mismatch'
    | 'missing_report_body'
    | 'terminal_report_mismatch'
  ): ValidationPersistenceResult<never> {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', Object.assign(
      new Error(`Persisted validation run failed invariant: ${reason}`),
      { reason, validationRunId: run.validationRunId, snapshotId: run.snapshotId },
    ));
  }

  const [lineage] = yield* awaitPort(transaction.select({
    ...validationSnapshotIdentitySelection,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    currentWorkflowStatus: workshopPackageVersionWorkflows.status,
  }).from(workshopValidationSnapshots).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopValidationSnapshots.workItemId,
    ),
  ).where(eq(workshopValidationSnapshots.snapshotId, run.snapshotId)));
  const draft = lineage ? (yield* awaitPort(drafts.readDraftState(transaction, lineage.draftId))) : null;
  if (!lineage || !draft) return invalid('missing_lineage');

  try {
    const snapshotHash = sha256Schema.parse(lineage.snapshotHash);
    const identity = decodeValidationSnapshotIdentity(lineage);
    assertValidationSnapshotIdentityMatchesRow(identity, lineage);
    const catalogHash = sha256Schema.parse(identity.catalogHash);
    let reportHash: string | null = null;
    let report: ValidationExecutionReportDataV1 | null = null;
    if (run.reportEnvelope !== null) {
      if (run.reportHash === null) return invalid('missing_report_hash');
      reportHash = sha256Schema.parse(run.reportHash);
      report = decodeValidationExecutionReport(
        run.reportEnvelope,
        reportHash,
      ).envelope.data;
      if (
        (run.status !== 'completed' && run.status !== 'failed')
        || report.status !== run.status
        || !validationExecutionReportMatchesLineage(report, {
          validationRunId: run.validationRunId,
          snapshotId: run.snapshotId,
          draftId: identity.draftId,
          revision: identity.revision,
          sourceDraftHash: identity.sourceDraftHash,
          snapshotHash,
          catalogHash,
          rulesetVersion: run.rulesetVersion,
        })
      ) return invalid('report_status_or_lineage_mismatch');
      if (report.status === 'completed') {
        if (
          report.summary.errorCount !== run.errorCount
          || report.summary.warningCount !== run.warningCount
          || report.summary.infoCount !== run.infoCount
        ) return invalid('summary_count_mismatch');
      } else if (
        run.errorCount !== null
        || run.warningCount !== null
        || run.infoCount !== null
      ) return invalid('failed_report_has_counts');
      if (
        report.status === 'failed'
        && (report.failure.code === 'workflow_start_failed')
          !== (run.startedAt === null)
      ) return invalid('failure_start_mismatch');
    }
    else if (run.reportHash !== null) {
      return invalid('missing_report_body');
    }
    if (
      (run.status === 'completed' || run.status === 'failed') !== (report !== null)
    ) return invalid('terminal_report_mismatch');
    return success(Object.freeze({
      validationRunId: run.validationRunId,
      snapshotId: run.snapshotId,
      draftId: lineage.draftId,
      revision: lineage.revision,
      snapshotHash,
      catalogHash,
      rulesetVersion: run.rulesetVersion,
      status: run.status,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      reportHash,
      report,
      currentRevision: draft.revision,
      currentWorkflowStatus: lineage.currentWorkflowStatus,
      draftFrozen: draft.frozen,
    }));
  }
  catch (cause) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
  }
});

export const readValidationRunRow = Effect.fn('validation.read-validation-run-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
  lock = false,
): Effect.fn.Return<RunRow | undefined, unknown> {
  const query = transaction.select(validationRunColumns).from(workshopValidationRuns).where(eq(
    workshopValidationRuns.validationRunId,
    validationRunId,
  ));
  const rows = lock ? (yield* awaitPort(query.for('update'))) : (yield* awaitPort(query));
  return rows[0];
});

export const readDrizzleValidationRun = Effect.fn('validation.read-drizzle-validation-run')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftStateReader,
  record: ReadValidationRunRecord,
): Effect.fn.Return<ValidationPersistenceResult<PersistedValidationRunRead>, unknown> {
  const [visibility] = yield* awaitPort(transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.snapshotId,
      workshopValidationRuns.snapshotId,
    ),
  ).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopValidationSnapshots.packageRecordId,
    ),
  ).where(and(
    eq(workshopValidationRuns.validationRunId, record.validationRunId),
    isNull(workshopPackages.deletedAt),
  )));
  if (
    !visibility
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      visibility.packageType,
      visibility.ownerProfileId,
      'submit_owned_mod',
    )
  ) {
    return failure('VALIDATION_RUN_NOT_FOUND');
  }
  const run = yield* readValidationRunRow(transaction, record.validationRunId);
  if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
  return yield* decodePersistedValidationRun(transaction, drafts, run);
});
