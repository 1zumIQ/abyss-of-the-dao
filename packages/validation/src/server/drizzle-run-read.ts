import 'server-only';

import {
  hasWorkshopPackageMutationCapability,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import {
  validationExecutionReportMatchesLineage,
  validationReportLineage,
  validationReportMatchesRunCounts,
} from '@daoyuan/validation/domain';
import {
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import { and, eq, getTableColumns, isNotNull, isNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  decodeValidationExecutionReport,
  decodeValidationSnapshotIdentity,
  validationSnapshotEnvelopeIdentity,
  validationSnapshotLineageSelection,
} from './canonical';
import type { ValidationDraftStateReader } from './draft-port';
import { failure, success } from './persistence-result';
import type {
  PersistedValidationRunRead,
  ReadValidationRunRecord,
  ValidationPersistenceResult,
} from './persistence';

// Run/status readers never consume the large persisted submission candidate.
const { submissionCandidateEnvelope: _candidate, ...validationRunColumns } = getTableColumns(workshopValidationRuns);
const { reportEnvelope, ...runMetadata } = validationRunColumns;
type RunRow = Pick<typeof workshopValidationRuns.$inferSelect, keyof typeof validationRunColumns>;

const lineageColumns = {
  envelopeIdentity: validationSnapshotEnvelopeIdentity,
  ...validationSnapshotLineageSelection,
  currentWorkflowStatus: workshopPackageVersionWorkflows.status,
};
const workflowJoin = eq(workshopPackageVersionWorkflows.workItemId, workshopValidationSnapshots.workItemId);

const readRunLineage = Effect.fn('validation.read-run-lineage')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshotId: string,
) {
  const [lineage] = yield* awaitPort(transaction.select(lineageColumns)
    .from(workshopValidationSnapshots).leftJoin(workshopPackageVersionWorkflows, workflowJoin)
    .where(eq(workshopValidationSnapshots.snapshotId, snapshotId)));
  return lineage;
});

export const decodePersistedValidationRun = Effect.fn('validation.decode-persisted-validation-run')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftStateReader,
  run: RunRow,
  loadedLineage?: Effect.Success<ReturnType<typeof readRunLineage>>,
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
    | 'missing_run_time'
  ): ValidationPersistenceResult<never> {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', Object.assign(
      new Error(`Persisted validation run failed invariant: ${reason}`),
      { reason, validationRunId: run.validationRunId, snapshotId: run.snapshotId },
    ));
  }

  const lineage = loadedLineage ?? (yield* readRunLineage(transaction, run.snapshotId));
  const draft = lineage ? (yield* awaitPort(drafts.readDraftState(transaction, lineage.draftId))) : null;
  if (!lineage || lineage.currentWorkflowStatus === null || !draft) return invalid('missing_lineage');

  try {
    const snapshotHash = sha256Schema.parse(lineage.snapshotHash);
    const identity = decodeValidationSnapshotIdentity(lineage.envelopeIdentity, lineage);
    const catalogHash = sha256Schema.parse(identity.catalogHash);
    const identityFacts = {
      validationRunId: run.validationRunId,
      snapshotId: run.snapshotId,
      draftId: lineage.draftId,
      revision: lineage.revision,
      snapshotHash,
      catalogHash,
      rulesetVersion: run.rulesetVersion,
      createdAt: run.createdAt,
      currentRevision: draft.revision,
      currentWorkflowStatus: lineage.currentWorkflowStatus,
      draftFrozen: draft.frozen,
    };
    const { status, startedAt, completedAt } = run;
    if (run.reportEnvelope === null) {
      if (run.reportHash !== null) return invalid('missing_report_body');
      if (status === 'completed' || status === 'failed') return invalid('terminal_report_mismatch');
      if (status === 'queued') {
        return success(Object.freeze({ ...identityFacts, status, reportHash: null, report: null }));
      }
      return startedAt === null ? invalid('missing_run_time')
        : success(Object.freeze({ ...identityFacts, status, startedAt, reportHash: null, report: null }));
    }
    if (run.reportHash === null) return invalid('missing_report_hash');
    const reportHash = sha256Schema.parse(run.reportHash);
    const report = decodeValidationExecutionReport(run.reportEnvelope, reportHash).envelope.data;
    if (
      report.status !== status
      || !validationExecutionReportMatchesLineage(report, validationReportLineage(run, snapshotHash, identity))
    ) return invalid('report_status_or_lineage_mismatch');
    if (!validationReportMatchesRunCounts(report, run)) {
      return invalid(report.status === 'completed' ? 'summary_count_mismatch' : 'failed_report_has_counts');
    }
    if (completedAt === null) return invalid('missing_run_time');
    if (report.status === 'failed') {
      return (report.failure.code === 'workflow_start_failed') === (startedAt === null)
        ? success(Object.freeze({ ...identityFacts, status: report.status, startedAt, completedAt, reportHash, report }))
        : invalid('failure_start_mismatch');
    }
    return startedAt === null ? invalid('missing_run_time')
      : success(Object.freeze({ ...identityFacts, status: report.status, startedAt, completedAt, reportHash, report }));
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
  // Active runs have no report. Read their facts and visibility together, keeping
  // terminal report bytes behind the owner check.
  const [visibility] = yield* awaitPort(transaction.select({
    run: runMetadata,
    hasReport: isNotNull(reportEnvelope),
    ...lineageColumns,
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
  ).leftJoin(workshopPackageVersionWorkflows, workflowJoin).where(and(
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
  const run: RunRow = { ...visibility.run, reportEnvelope: null };
  if (visibility.hasReport) {
    const [row] = yield* awaitPort(transaction.select({ reportEnvelope }).from(workshopValidationRuns)
      .where(eq(workshopValidationRuns.validationRunId, record.validationRunId)));
    if (!row) return failure('VALIDATION_RUN_NOT_FOUND');
    run.reportEnvelope = row.reportEnvelope;
  }
  return yield* decodePersistedValidationRun(transaction, drafts, run, visibility);
});
