import 'server-only';

import {
  hasWorkshopPackageMutationCapability,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { sha256Schema } from '@/modules/content/domain';
import {
  validationExecutionReportMatchesLineage,
  type ValidationExecutionReportDataV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from '@/platform/database/schema/authoring';
import {
  workshopPackages,
} from '@/platform/database/schema/packages';
import {
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema/validation';
import { and, eq, isNull } from 'drizzle-orm';

import {
  decodeValidationExecutionReport,
  decodeValidationSnapshotWithLineage,
} from './canonical';
import type {
  PersistedValidationRunRead,
  ReadValidationRunRecord,
  ValidationPersistenceResult,
} from './persistence';

type RunRow = typeof workshopValidationRuns.$inferSelect;

const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
): ValidationPersistenceResult<Value> => ({ ok: false, code });

function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

export async function decodePersistedValidationRun(
  transaction: WorkshopDatabaseTransaction,
  run: RunRow,
): Promise<PersistedValidationRunRead | null> {
  const [lineage] = await transaction.select({
    snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    currentRevision: workshopAuthoringDrafts.revision,
    currentWorkflowStatus: workshopPackageVersionWorkflows.status,
    draftFrozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopValidationSnapshots).innerJoin(
    workshopAuthoringDrafts,
    eq(workshopAuthoringDrafts.draftId, workshopValidationSnapshots.draftId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopValidationSnapshots.workItemId,
    ),
  ).where(eq(workshopValidationSnapshots.snapshotId, run.snapshotId));
  if (!lineage) return null;

  try {
    const snapshotHash = sha256Schema.parse(lineage.snapshotHash);
    const snapshot = decodeValidationSnapshotWithLineage(
      lineage.snapshotEnvelope,
      {
        snapshotHash,
        payloadBytes: lineage.snapshotPayloadBytes,
        packageRecordId: lineage.packageRecordId,
        workItemId: lineage.workItemId,
        draftId: lineage.draftId,
        revision: lineage.revision,
        sourceDraftHash: lineage.sourceDraftHash,
      },
    ).envelope.data;
    const catalogHash = sha256Schema.parse(snapshot.catalogHash);
    let reportHash: string | null = null;
    let report: ValidationExecutionReportDataV1 | null = null;
    if (run.reportEnvelope !== null) {
      if (run.reportHash === null) return null;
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
          draftId: snapshot.draftId,
          revision: snapshot.revision,
          sourceDraftHash: snapshot.sourceDraftHash,
          snapshotHash,
          catalogHash,
          rulesetVersion: run.rulesetVersion,
        })
      ) return null;
      if (report.status === 'completed') {
        if (
          report.summary.errorCount !== run.errorCount
          || report.summary.warningCount !== run.warningCount
          || report.summary.infoCount !== run.infoCount
        ) return null;
      } else if (
        run.errorCount !== null
        || run.warningCount !== null
        || run.infoCount !== null
      ) return null;
      if (
        report.status === 'failed'
        && (report.failure.code === 'workflow_start_failed')
          !== (run.startedAt === null)
      ) return null;
    }
    else if (run.reportHash !== null) {
      return null;
    }
    if (
      (run.status === 'completed' || run.status === 'failed') !== (report !== null)
    ) return null;
    return Object.freeze({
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
      currentRevision: lineage.currentRevision,
      currentWorkflowStatus: lineage.currentWorkflowStatus,
      draftFrozen: lineage.draftFrozenAt !== null,
    });
  }
  catch {
    return null;
  }
}

export async function readValidationRunRow(
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
  lock = false,
): Promise<RunRow | undefined> {
  const query = transaction.select().from(workshopValidationRuns).where(eq(
    workshopValidationRuns.validationRunId,
    validationRunId,
  ));
  const rows = lock ? await query.for('update') : await query;
  return rows[0];
}

export async function readDrizzleValidationRun(
  transaction: WorkshopDatabaseTransaction,
  record: ReadValidationRunRecord,
): Promise<ValidationPersistenceResult<PersistedValidationRunRead>> {
  const [visibility] = await transaction.select({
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
  ));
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
  const run = await readValidationRunRow(transaction, record.validationRunId);
  if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
  const persisted = await decodePersistedValidationRun(transaction, run);
  return persisted
    ? success(persisted)
    : failure('VALIDATION_INFRASTRUCTURE_FAILED');
}
