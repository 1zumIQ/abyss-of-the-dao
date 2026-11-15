import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  decodePersistedPublicationBuildPlan,
} from '@daoyuan/publication/server/canonical';
import {
  reviewDecisionDetailsCodec,
  reviewDecisionReadModelSchemaV1,
  reviewQueueItemSchemaV1,
  reviewPublicationApprovalSchemaV1,
  reviewQueueReadModelSchemaV1,
  reviewSubmissionLineageSchemaV1,
  type ReviewDecisionReadModelV1,
  type ReviewPublicationApprovalV1,
  type ReviewQueueItemV1,
  type ReviewSubmissionLineageV1,
  type WorkshopReviewErrorCode,
} from '@daoyuan/review/domain';
import {
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
} from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  decodeValidationExecutionReport,
  decodeValidationSnapshotWithLineage,
  sha256CanonicalJson,
} from '@daoyuan/validation/server/canonical';
import {
  loadWorkshopSubmissionLineage,
  type WorkshopSubmissionLineage,
} from '@daoyuan/validation/server/drizzle-submission-lineage';
import {
  workshopPackageAuditEvents,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublisherProfiles,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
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
import { alias } from 'drizzle-orm/pg-core';

import { hashPersistedReviewEnvelope } from './canonical';
import type {
  ReviewPersistenceResult,
  ReviewSubmissionAccessRead,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';

export const reviewPersistenceFailure = <Value = never>(
  code: WorkshopReviewErrorCode,
  cause?: unknown,
): ReviewPersistenceResult<Value> => ({ ok: false, code, ...(cause === undefined ? {} : { cause }) });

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
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  packageDeletedAt: Date | null;
  workflowStatus: string;
  baseReleaseId: string | null;
}>;

async function readReviewSubmissionContextRows(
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

const reviewSubmissionAccessIdentitySchema = reviewSubmissionLineageSchemaV1.pick({
  submissionId: true,
  snapshotHash: true,
});

/**
 * Joins the same rows as `readReviewSubmissionContextRows` (lineage, live
 * package and its version workflow) but selects only the visibility facts,
 * never the content, report or snapshot envelopes.
 */
async function readSubmissionAccess(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Promise<ReviewPersistenceResult<ReviewSubmissionAccessRead>> {
  const [row] = await transaction.select({
    submissionId: workshopSubmissions.submissionId,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageType: workshopPackages.type,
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
        workshopPackages.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopSubmissions.submissionId, submissionId),
    isNull(workshopPackages.deletedAt),
  ));
  if (!row) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  const identity = reviewSubmissionAccessIdentitySchema.safeParse({
    submissionId: row.submissionId,
    snapshotHash: row.snapshotHash,
  });
  if (!identity.success) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', identity.error);
  }
  return reviewPersistenceSuccess(Object.freeze({
    queueItem: Object.freeze({ ...identity.data, packageType: row.packageType }),
  }));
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
): Promise<ReviewPersistenceResult<ReviewDecisionReadModelV1 | null>> {
  const [decision] = await transaction.select().from(
    workshopReviewDecisions,
  ).where(eq(workshopReviewDecisions.submissionId, lineage.submissionId));
  if (!decision) return reviewPersistenceSuccess(null);

  const [audit] = await transaction.select({
    eventType: workshopPackageAuditEvents.eventType,
    packageRecordId: workshopPackageAuditEvents.packageRecordId,
    actorProfileId: workshopPackageAuditEvents.actorProfileId,
    detailsEnvelope: workshopPackageAuditEvents.detailsEnvelope,
  }).from(workshopPackageAuditEvents).where(eq(
    workshopPackageAuditEvents.eventId,
    decision.auditEventId,
  ));
  const [publication] = await transaction.select().from(
    workshopReleasePublications,
  ).where(eq(
    workshopReleasePublications.submissionId,
    lineage.submissionId,
  ));

  try {
    if (decision.detailsHash !== hashPersistedReviewEnvelope(decision.detailsEnvelope)) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const detailsEnvelope = reviewDecisionDetailsCodec.decode(decision.detailsEnvelope);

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
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const feedback = detailsEnvelope.data.outcome === 'rejected'
      ? detailsEnvelope.data.feedback
      : [];

    const identity = {
      decisionId: decision.decisionId,
      ...lineage,
      reviewerProfileId: decision.reviewerProfileId,
      reviewerEffectiveRole: decision.reviewerEffectiveRole,
      detailsHash: decision.detailsHash,
      decidedAt: decision.decidedAt.toISOString(),
    };

    if (detailsEnvelope.data.outcome === 'rejected') {
      if (publication) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
      return reviewPersistenceSuccess(reviewDecisionReadModelSchemaV1.parse({
        ...identity,
        outcome: 'rejected',
        reason: detailsEnvelope.data.reason,
        feedback,
      }));
    }

    if (!publication) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    if (
      publication.approvalDecisionId !== decision.decisionId
      || publication.decisionOutcome !== 'approved'
    ) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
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
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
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
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    return reviewPersistenceSuccess(reviewDecisionReadModelSchemaV1.parse({
      ...identity,
      outcome: 'approved',
      note: detailsEnvelope.data.note,
      releasePublication: {
        releasePublicationId: publication.releasePublicationId,
        status: publication.status,
      },
    }));
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }
}

function decisionMatchesWorkflow(
  decision: ReviewDecisionReadModelV1,
  workflowStatus: string,
  packageType: WorkshopPackageType,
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
): Promise<ReviewPersistenceResult<ReviewSubmissionRead>> {
  const row = context.submission;
  const lineage = submissionLineage(row);
  if (!lineage || context.packageDeletedAt !== null) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  const decisionResult = await readPersistedReviewDecision(
    transaction,
    lineage,
    context.baseReleaseId,
  );
  if (!decisionResult.ok) return decisionResult;
  const decision = decisionResult.value;

  try {
    if (row.contentEnvelope === null || row.payloadBytes === null) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    const persistedContent = sha256CanonicalJson(row.contentEnvelope);
    if (!frozenRecordIdentityMatches(
      row.contentEnvelope,
      { sha256: persistedContent.sha256, payloadBytes: Buffer.byteLength(persistedContent.canonicalJson, 'utf8') },
      { sha256: row.contentHash, payloadBytes: row.payloadBytes },
    )) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const contentEnvelope = submissionContentCodec.decode(row.contentEnvelope);
    const content = contentEnvelope.data;
    if (
      content.package.id !== row.packageId
      || content.package.version !== row.version
      || content.package.type !== context.packageType
    ) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    if (
      !row.reportEnvelope
      || !row.reportHash
      || row.validationStatus !== 'completed'
    ) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const validationReportEnvelope = decodeValidationExecutionReport(
      row.reportEnvelope,
      row.reportHash,
    ).envelope;
    const report = validationReportEnvelope.data;
    if (
      report.status !== 'completed'
      || report.summary.gate !== 'passed'
      || report.validationRunId !== row.validationRunId
      || report.snapshotId !== row.snapshotId
      || report.snapshotHash !== row.snapshotHash
      || report.rulesetVersion !== row.rulesetVersion
    ) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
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
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const queueItem = reviewQueueItemSchemaV1.parse({
      ...lineage,
      packageType: context.packageType,
      displayName: content.package.displayName,
      ownerProfileId: context.ownerProfileId,
      submittedAt: context.submittedAt,
    });

    if (decision !== null && !decisionMatchesWorkflow(
      decision,
      context.workflowStatus,
      context.packageType,
    )) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }

    return reviewPersistenceSuccess(Object.freeze({
      queueItem,
      baseReleaseId: context.baseReleaseId,
      workflowStatus: context.workflowStatus,
      contentEnvelope,
      content,
      storedContent: Object.freeze({
        envelope: row.contentEnvelope,
        sha256: row.contentHash,
        payloadBytes: row.payloadBytes,
      }),
      validationSnapshot,
      validationReportEnvelope: validationReportEnvelope as
        ReviewSubmissionRead['validationReportEnvelope'],
      decision,
    }));
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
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
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }
}

const publicationOwnerProfile = alias(workshopPublisherProfiles, 'review_publication_owner');
const publicationReviewerProfile = alias(workshopPublisherProfiles, 'review_publication_reviewer');

/** An account a desk row names, or null when the joined profile is absent. */
function reviewAccountReference(profile: Readonly<{
  publisherId: string | null;
  displayName: string | null;
  username: string | null;
}>) {
  return profile.publisherId === null
    ? null
    : {
      publisherId: profile.publisherId,
      displayName: profile.displayName,
      username: profile.username,
    };
}

/**
 * The approvals that started the given publications: the approved submission, the work's title
 * from that submission's queue summary, the work's publisher and the approving reviewer, each
 * joined by the publication's own submission and approval decision IDs. A publication whose
 * package was deleted since is absent, as its rows leave with the package.
 */
export async function readReviewPublicationApprovals(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationIds: readonly string[],
): Promise<readonly ReviewPublicationApprovalV1[]> {
  if (releasePublicationIds.length === 0) return [];
  const rows = await transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    submissionId: workshopReleasePublications.submissionId,
    version: workshopReleasePublications.version,
    packageId: workshopSubmissions.packageId,
    reviewQueueSummaryEnvelope: workshopSubmissions.reviewQueueSummaryEnvelope,
    ownerPublisherId: publicationOwnerProfile.publisherId,
    ownerDisplayName: publicationOwnerProfile.lastKnownDisplayName,
    ownerUsername: publicationOwnerProfile.lastKnownUsername,
    decidedAt: workshopReviewDecisions.decidedAt,
    reviewerPublisherId: publicationReviewerProfile.publisherId,
    reviewerDisplayName: publicationReviewerProfile.lastKnownDisplayName,
    reviewerUsername: publicationReviewerProfile.lastKnownUsername,
  }).from(workshopReleasePublications).innerJoin(
    workshopSubmissions,
    and(
      eq(workshopSubmissions.submissionId, workshopReleasePublications.submissionId),
      eq(workshopSubmissions.packageRecordId, workshopReleasePublications.packageRecordId),
    ),
  ).innerJoin(
    workshopReviewDecisions,
    and(
      eq(workshopReviewDecisions.decisionId, workshopReleasePublications.approvalDecisionId),
      eq(workshopReviewDecisions.submissionId, workshopReleasePublications.submissionId),
    ),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopReleasePublications.packageRecordId),
  ).innerJoin(
    publicationReviewerProfile,
    eq(publicationReviewerProfile.profileId, workshopReviewDecisions.reviewerProfileId),
  ).leftJoin(
    publicationOwnerProfile,
    eq(publicationOwnerProfile.profileId, workshopPackages.ownerProfileId),
  ).where(inArray(workshopReleasePublications.releasePublicationId, [...releasePublicationIds]));

  return rows.map((row) => {
    const summary = submissionReviewQueueSummaryCodec.decode(row.reviewQueueSummaryEnvelope).data;
    if (summary.packageId !== row.packageId || summary.version !== row.version) {
      throw new TypeError('Publication submission summary identity is inconsistent');
    }
    return reviewPublicationApprovalSchemaV1.parse({
      releasePublicationId: row.releasePublicationId,
      submissionId: row.submissionId,
      displayName: summary.displayName,
      publisher: reviewAccountReference({
        publisherId: row.ownerPublisherId,
        displayName: row.ownerDisplayName,
        username: row.ownerUsername,
      }),
      decidedAt: row.decidedAt.toISOString(),
      reviewer: {
        publisherId: row.reviewerPublisherId,
        displayName: row.reviewerDisplayName,
        username: row.reviewerUsername,
      },
    });
  });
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
      return projectPersistedReviewSubmission(transaction, context);
    },
    readSubmissionAccess,
  });
}
