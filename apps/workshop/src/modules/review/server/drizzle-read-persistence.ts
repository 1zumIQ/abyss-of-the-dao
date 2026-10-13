import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  decodePersistedPublicationBuildPlan,
} from '@/modules/publication/server/canonical';
import {
  reviewDecisionDetailsCodec,
  reviewDecisionReadModelSchemaV1,
  reviewQueueItemSchemaV1,
  reviewQueueReadModelSchemaV1,
  reviewSubmissionLineageSchemaV1,
  type ReviewDecisionReadModelV1,
  type ReviewQueueItemV1,
  type ReviewSubmissionLineageV1,
  type WorkshopReviewErrorCode,
} from '@/modules/review/domain';
import {
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
  validationExecutionReportCodec,
} from '@/modules/validation/domain';
import {
  decodeValidationExecutionReport,
  decodeValidationSnapshotWithLineage,
  sha256CanonicalJson,
} from '@/modules/validation/server/canonical';
import {
  loadWorkshopSubmissionLineage,
  type WorkshopSubmissionLineage,
} from '@/modules/validation/server/drizzle-submission-lineage';
import {
  workshopPackageAuditEvents,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';

import { hashPersistedReviewEnvelope } from './canonical';
import type {
  ReviewPersistenceResult,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';

export const reviewPersistenceFailure = <Value = never>(
  code: WorkshopReviewErrorCode,
): ReviewPersistenceResult<Value> => ({ ok: false, code });

export const reviewPersistenceSuccess = <Value>(
  value: Value,
): ReviewPersistenceResult<Value> => ({ ok: true, value });

export function canonicalReviewValueEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

type SubmissionRow = WorkshopSubmissionLineage;

export type ReviewSubmissionContextRows = Readonly<{
  submission: SubmissionRow;
  submittedAt: string;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  packageDeletedAt: Date | null;
  workflowStatus: string;
  baseReleaseId: string | null;
}>;

export async function readReviewSubmissionContextRows(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Promise<ReviewSubmissionContextRows | null> {
  const submission = await loadWorkshopSubmissionLineage(transaction, submissionId);
  if (!submission) return null;
  const [row] = await transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageDeletedAt: workshopPackages.deletedAt,
    workflowStatus: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackages).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(workshopPackageVersionWorkflows.workItemId, submission.workItemId),
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopPackages.packageRecordId,
      ),
    ),
  ).where(eq(workshopPackages.packageRecordId, submission.packageRecordId));
  return row === undefined ? null : {
    submission,
    submittedAt: submission.submittedAt.toISOString(),
    ...row,
  };
}

function submissionLineage(row: SubmissionRow): ReviewSubmissionLineageV1 | null {
  const parsed = reviewSubmissionLineageSchemaV1.safeParse({
    submissionId: row.submissionId,
    packageRecordId: row.packageRecordId,
    workItemId: row.workItemId,
    snapshotId: row.snapshotId,
    snapshotHash: row.snapshotHash,
    validationRunId: row.validationRunId,
    rulesetVersion: row.rulesetVersion,
    reportHash: row.reportHash,
    contentHash: row.contentHash,
    packageId: row.packageId,
    version: row.version,
  });
  return parsed.success ? parsed.data : null;
}

export async function readPersistedReviewDecision(
  transaction: WorkshopDatabaseTransaction,
  lineage: ReviewSubmissionLineageV1,
  baseReleaseId: string | null,
): Promise<ReviewDecisionReadModelV1 | null | undefined> {
  const [decision] = await transaction.select().from(
    workshopReviewDecisions,
  ).where(eq(workshopReviewDecisions.submissionId, lineage.submissionId));
  if (!decision) return null;

  try {
    if (
      decision.detailsHash !== hashPersistedReviewEnvelope(decision.detailsEnvelope)
      || decision.packageRecordId !== lineage.packageRecordId
    ) {
      return undefined;
    }
    const detailsEnvelope = reviewDecisionDetailsCodec.decode(decision.detailsEnvelope);
    if (detailsEnvelope.data.outcome !== decision.outcome) return undefined;
    const [audit] = await transaction.select({
      eventType: workshopPackageAuditEvents.eventType,
      packageRecordId: workshopPackageAuditEvents.packageRecordId,
      actorProfileId: workshopPackageAuditEvents.actorProfileId,
      detailsEnvelope: workshopPackageAuditEvents.detailsEnvelope,
    }).from(workshopPackageAuditEvents).where(eq(
      workshopPackageAuditEvents.eventId,
      decision.auditEventId,
    ));
    if (
      !audit
      || audit.packageRecordId !== lineage.packageRecordId
      || audit.actorProfileId !== decision.reviewerProfileId
      || audit.eventType !== (decision.outcome === 'approved'
        ? 'submission_review_approved'
        : 'submission_review_rejected')
      || !canonicalReviewValueEqual(audit.detailsEnvelope, {
        schemaVersion: 1,
        data: { decisionId: decision.decisionId },
      })
    ) {
      return undefined;
    }
    const feedback = detailsEnvelope.data.outcome === 'rejected'
      ? detailsEnvelope.data.feedback
      : [];

    const [publication] = await transaction.select().from(
      workshopReleasePublications,
    ).where(eq(
      workshopReleasePublications.submissionId,
      lineage.submissionId,
    ));
    const identity = {
      decisionId: decision.decisionId,
      ...lineage,
      reviewerProfileId: decision.reviewerProfileId,
      reviewerEffectiveRole: decision.reviewerEffectiveRole,
      detailsHash: decision.detailsHash,
      decidedAt: decision.decidedAt.toISOString(),
    };

    if (detailsEnvelope.data.outcome === 'rejected') {
      if (publication) return undefined;
      return reviewDecisionReadModelSchemaV1.parse({
        ...identity,
        outcome: 'rejected',
        reason: detailsEnvelope.data.reason,
        feedback,
      });
    }

    if (!publication) return undefined;
    if (
      publication.inputHash !== hashPersistedReviewEnvelope(publication.inputEnvelope)
      || publication.approvalDecisionId !== decision.decisionId
      || publication.decisionOutcome !== 'approved'
    ) {
      return undefined;
    }
    const input = decodePersistedPublicationBuildPlan(
      publication.inputEnvelope,
      publication.inputHash,
    ).data;
    if (
      input.configuration !== 'configured'
      || publication.plannedReleaseId !== input.plannedReleaseId
      || input.sourceLineage.baseReleaseId !== baseReleaseId
    ) {
      return undefined;
    }
    const sourceLineage = input.sourceLineage;
    if (!canonicalReviewValueEqual({
      releasePublicationId: sourceLineage.releasePublicationId,
      approvalDecisionId: sourceLineage.approvalDecisionId,
      submissionId: sourceLineage.submissionId,
      packageRecordId: sourceLineage.packageRecordId,
      workItemId: sourceLineage.workItemId,
      snapshotId: sourceLineage.snapshotId,
      snapshotHash: sourceLineage.snapshotHash,
      validationRunId: sourceLineage.validationRunId,
      rulesetVersion: sourceLineage.rulesetVersion,
      reportHash: sourceLineage.reportHash,
      contentHash: sourceLineage.contentHash,
      packageId: sourceLineage.packageId,
      version: sourceLineage.version,
    }, {
      releasePublicationId: publication.releasePublicationId,
      approvalDecisionId: decision.decisionId,
      ...lineage,
    })) {
      return undefined;
    }
    return reviewDecisionReadModelSchemaV1.parse({
      ...identity,
      outcome: 'approved',
      note: detailsEnvelope.data.note,
      releasePublication: {
        releasePublicationId: publication.releasePublicationId,
        status: publication.status,
      },
    });
  } catch {
    return undefined;
  }
}

function decisionMatchesWorkflow(
  decision: ReviewDecisionReadModelV1,
  workflowStatus: string,
  packageType: 'dlc' | 'mod',
): boolean {
  if (packageType === 'dlc' && decision.reviewerEffectiveRole !== 'admin') {
    return false;
  }
  if (decision.outcome === 'rejected') return workflowStatus === 'rejected';
  return decision.releasePublication.status === 'succeeded'
    ? workflowStatus === 'published'
    : workflowStatus === 'approved';
}

export async function projectPersistedReviewSubmission(
  transaction: WorkshopDatabaseTransaction,
  context: ReviewSubmissionContextRows,
): Promise<ReviewSubmissionRead | null> {
  const row = context.submission;
  const lineage = submissionLineage(row);
  if (!lineage || context.packageDeletedAt !== null) return null;
  try {
    if (row.contentEnvelope === null || row.payloadBytes === null) return null;
    const persistedContent = sha256CanonicalJson(row.contentEnvelope);
    if (
      persistedContent.sha256 !== row.contentHash
      || Buffer.byteLength(persistedContent.canonicalJson, 'utf8') !== row.payloadBytes
    ) {
      return null;
    }
    const content = submissionContentCodec.decode(row.contentEnvelope).data;
    if (
      content.package.id !== row.packageId
      || content.package.version !== row.version
      || content.package.type !== context.packageType
    ) {
      return null;
    }
    const contentEnvelope = submissionContentCodec.encode(content);

    if (
      !row.reportEnvelope
      || !row.reportHash
      || row.validationStatus !== 'completed'
    ) {
      return null;
    }
    const report = decodeValidationExecutionReport(
      row.reportEnvelope,
      row.reportHash,
    ).envelope.data;
    if (
      report.status !== 'completed'
      || report.summary.gate !== 'passed'
      || report.validationRunId !== row.validationRunId
      || report.snapshotId !== row.snapshotId
      || report.snapshotHash !== row.snapshotHash
      || report.rulesetVersion !== row.rulesetVersion
    ) {
      return null;
    }
    const validationSnapshot = decodeValidationSnapshotWithLineage(
      row.snapshotEnvelope,
      {
        snapshotHash: row.snapshotHash,
        payloadBytes: row.snapshotPayloadBytes,
        packageRecordId: row.snapshotPackageRecordId,
        workItemId: row.snapshotWorkItemId,
        draftId: row.snapshotDraftId,
        revision: row.snapshotRevision,
        sourceDraftHash: row.snapshotSourceDraftHash,
      },
    ).envelope.data;
    if (
      validationSnapshot.packageRecordId !== row.packageRecordId
      || validationSnapshot.workItemId !== row.workItemId
      || validationSnapshot.packageId !== row.packageId
      || validationSnapshot.packageType !== context.packageType
      || validationSnapshot.draftId !== report.draftId
      || validationSnapshot.revision !== report.revision
      || validationSnapshot.sourceDraftHash !== report.sourceDraftHash
      || validationSnapshot.catalogHash !== report.catalogHash
    ) {
      return null;
    }
    const validationReportEnvelope = validationExecutionReportCodec.encode(report) as
      ReviewSubmissionRead['validationReportEnvelope'];

    const queueItem = reviewQueueItemSchemaV1.parse({
      ...lineage,
      packageType: context.packageType,
      displayName: content.package.displayName,
      ownerProfileId: context.ownerProfileId,
      submittedAt: context.submittedAt,
    });
    const decision = await readPersistedReviewDecision(
      transaction,
      lineage,
      context.baseReleaseId,
    );
    if (decision === undefined) return null;
    if (decision !== null && !decisionMatchesWorkflow(
      decision,
      context.workflowStatus,
      context.packageType,
    )) {
      return null;
    }

    return Object.freeze({
      queueItem,
      baseReleaseId: context.baseReleaseId,
      workflowStatus: context.workflowStatus,
      contentEnvelope,
      content,
      validationSnapshot,
      validationReportEnvelope,
      decision,
    });
  } catch {
    return null;
  }
}

function queueCursorCondition(cursor: Readonly<{
  submittedAt: string;
  submissionId: string;
}> | null) {
  if (cursor === null) return undefined;
  const submittedAt = sql`${cursor.submittedAt}::timestamptz`;
  return or(
    lt(workshopSubmissions.submittedAt, submittedAt),
    and(
      eq(workshopSubmissions.submittedAt, submittedAt),
      lt(workshopSubmissions.submissionId, cursor.submissionId),
    ),
  );
}

async function listQueue(
  transaction: WorkshopDatabaseTransaction,
  query: Parameters<WorkshopReviewReadPersistence<WorkshopDatabaseTransaction>['listQueue']>[1],
): Promise<ReviewPersistenceResult<ReturnType<
  typeof reviewQueueReadModelSchemaV1.parse
>>> {
  const requestedTypes = query.packageType === 'all'
    ? query.allowedPackageTypes
    : query.allowedPackageTypes.filter((type) => type === query.packageType);
  if (requestedTypes.length === 0) return reviewPersistenceFailure('REVIEW_FORBIDDEN');

  const cursorCondition = queueCursorCondition(query.cursor);
  const rows = await transaction.select({
    submissionId: workshopSubmissions.submissionId,
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
    snapshotId: workshopValidationSnapshots.snapshotId,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    validationRunId: workshopSubmissions.validationRunId,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    reportHash: workshopValidationRuns.reportHash,
    contentHash: workshopSubmissions.contentHash,
    packageId: workshopSubmissions.packageId,
    version: workshopSubmissions.version,
    submittedAt: sql<string>`to_char(
      ${workshopSubmissions.submittedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    reviewQueueSummaryEnvelope: workshopSubmissions.reviewQueueSummaryEnvelope,
  }).from(workshopSubmissions).innerJoin(
    workshopValidationRuns,
    eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId),
  ).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopSubmissions.packageRecordId,
      ),
    ),
  ).where(and(
    isNull(workshopPackages.deletedAt),
    eq(workshopPackageVersionWorkflows.status, 'awaiting_review'),
    inArray(workshopPackages.type, requestedTypes),
    cursorCondition,
  )).orderBy(
    desc(workshopSubmissions.submittedAt),
    desc(workshopSubmissions.submissionId),
  ).limit(query.limit + 1);

  try {
    const items = rows.slice(0, query.limit).map((row): ReviewQueueItemV1 => {
      const summary = submissionReviewQueueSummaryCodec.decode(
        row.reviewQueueSummaryEnvelope,
      ).data;
      if (
        summary.packageId !== row.packageId
        || summary.version !== row.version
        || summary.packageType !== row.packageType
      ) {
        throw new TypeError('Queue submission summary identity is inconsistent');
      }
      const lineage = reviewSubmissionLineageSchemaV1.parse({
        submissionId: row.submissionId,
        packageRecordId: row.packageRecordId,
        workItemId: row.workItemId,
        snapshotId: row.snapshotId,
        snapshotHash: row.snapshotHash,
        validationRunId: row.validationRunId,
        rulesetVersion: row.rulesetVersion,
        reportHash: row.reportHash,
        contentHash: row.contentHash,
        packageId: row.packageId,
        version: row.version,
      });
      return reviewQueueItemSchemaV1.parse({
        ...lineage,
        packageType: row.packageType,
        displayName: summary.displayName,
        ownerProfileId: row.ownerProfileId,
        submittedAt: row.submittedAt,
      });
    });
    const last = items.at(-1);
    return reviewPersistenceSuccess(reviewQueueReadModelSchemaV1.parse({
      items,
      nextCursor: rows.length > query.limit && last
        ? { submittedAt: last.submittedAt, submissionId: last.submissionId }
        : null,
    }));
  } catch {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
}

export function createDrizzleWorkshopReviewReadPersistence():
WorkshopReviewReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    listQueue,
    async readSubmission(
      transaction: WorkshopDatabaseTransaction,
      submissionId: string,
    ) {
      const context = await readReviewSubmissionContextRows(transaction, submissionId);
      if (!context || context.packageDeletedAt !== null) {
        return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
      }
      const projected = await projectPersistedReviewSubmission(transaction, context);
      return projected
        ? reviewPersistenceSuccess(projected)
        : reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    },
  });
}
