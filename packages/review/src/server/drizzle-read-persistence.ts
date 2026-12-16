import 'server-only';

import { runPromise } from '@daoyuan/effect-kit/run';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  reviewDecisionDetailsCodec,
  reviewDecisionReadModelSchemaV1,
  reviewQueueItemSchemaV1,
  REVIEW_DECIDED_WINDOW_DAYS,
  REVIEW_QUEUE_OVERDUE_HOURS,
  reviewDecidedItemSchemaV1,
  reviewDecisionsReadModelSchemaV1,
  reviewPublicationApprovalSchemaV1,
  reviewQueueReadModelSchemaV1,
  reviewQueueRowSchemaV1,
  reviewSubmissionLineageSchemaV1,
  type ReviewDecidedItemV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionsReadModelV1,
  type ReviewPublicationApprovalV1,
  type ReviewQueueLaneV1,
  type ReviewQueueRowV1,
  type ReviewSubmissionLineageV1,
  type ReviewUnavailableDecisionV1,
  type ReviewUnavailableQueueItemV1,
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
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopSubmissionEntryContentReferences,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias, type SelectedFields } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { hashPersistedReviewEnvelope } from './canonical';
import { presentReviewersSql } from './presence';
import { waitingSubmissionCondition, waitingSubmissionWorkflowJoin } from './waiting-submissions';
import type {
  ReviewPersistenceResult,
  ReviewSubmissionAccessRead,
  ReviewSubmissionContentRead,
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
  /** The MOD owner's profile as the page names it; official DLC has none. */
  owner: ReviewSubmissionRead['owner'];
  packageDeletedAt: Date | null;
  workflowStatus: string;
  baseReleaseId: string | null;
}>;

const submissionOwnerProfile = alias(workshopPublisherProfiles, 'review_submission_owner');

const readReviewSubmissionContextRows = Effect.fn('review.read-review-submission-context-rows')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Effect.fn.Return<ReviewSubmissionContextRows | null, unknown> {
  const submission = yield* loadWorkshopSubmissionLineage(transaction, submissionId);
  if (!submission) return null;
  const [row] = yield* awaitPort(transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageDeletedAt: workshopPackages.deletedAt,
    workflowStatus: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    ownerPublisherId: submissionOwnerProfile.publisherId,
    ownerDisplayName: submissionOwnerProfile.lastKnownDisplayName,
    ownerUsername: submissionOwnerProfile.lastKnownUsername,
  }).from(workshopPackages).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(workshopPackageVersionWorkflows.workItemId, submission.workItemId),
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopPackages.packageRecordId,
      ),
    ),
  ).leftJoin(
    submissionOwnerProfile,
    eq(submissionOwnerProfile.profileId, workshopPackages.ownerProfileId),
  ).where(eq(workshopPackages.packageRecordId, submission.packageRecordId)));
  if (row === undefined) return null;
  const { ownerPublisherId, ownerDisplayName, ownerUsername, ...context } = row;
  return {
    submission,
    submittedAt: submission.submittedAt.toISOString(),
    ...context,
    owner: ownerPublisherId === null || ownerDisplayName === null || ownerUsername === null
      ? null
      : { publisherId: ownerPublisherId, displayName: ownerDisplayName, username: ownerUsername },
  };
});

const reviewSubmissionAccessIdentitySchema = reviewSubmissionLineageSchemaV1.pick({
  submissionId: true,
  snapshotHash: true,
});

/**
 * Joins the same rows as `readReviewSubmissionContextRows` (lineage, live
 * package and its version workflow) but selects only the visibility facts,
 * never the content, report or snapshot envelopes.
 */
const readSubmissionAccess = Effect.fn('review.read-submission-access')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Effect.fn.Return<ReviewPersistenceResult<ReviewSubmissionAccessRead>, unknown> {
  const [row] = yield* awaitPort(transaction.select({
    submissionId: workshopSubmissions.submissionId,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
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
  )));
  if (!row) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  const identity = reviewSubmissionAccessIdentitySchema.safeParse({
    submissionId: row.submissionId,
    snapshotHash: row.snapshotHash,
  });
  if (!identity.success) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', identity.error);
  }
  return reviewPersistenceSuccess(Object.freeze({
    queueItem: Object.freeze({
      ...identity.data,
      packageType: row.packageType,
      ownerProfileId: row.ownerProfileId,
    }),
  }));
});

/** A submission's relational lineage, as every review read binds its sources to it. */
const reviewSubmissionLineageColumns = {
  submissionId: workshopSubmissions.submissionId,
  packageRecordId: workshopSubmissions.packageRecordId,
  workItemId: workshopSubmissions.workItemId,
  snapshotId: workshopValidationRuns.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  validationRunId: workshopSubmissions.validationRunId,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  reportHash: workshopValidationRuns.reportHash,
  contentHash: workshopSubmissions.contentHash,
  packageId: workshopSubmissions.packageId,
  version: workshopSubmissions.version,
};

/**
 * One submission's lineage with the source columns one scoped read serves,
 * over the same validation run, snapshot and version workflow rows the full
 * read and `readSubmissionAccess` join.
 */
const readSubmissionSource = Effect.fn('review.read-submission-source')(function* <Fields extends SelectedFields>(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  fields: Fields,
) {
  const [row] = yield* awaitPort(transaction.select({
    ...reviewSubmissionLineageColumns,
    ...fields,
  }).from(workshopSubmissions).innerJoin(
    workshopValidationRuns,
    eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId),
  ).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopSubmissions.packageRecordId,
      ),
    ),
  ).where(eq(workshopSubmissions.submissionId, submissionId)));
  return row;
});

function submissionLineage(
  row: Pick<SubmissionRow, keyof typeof reviewSubmissionLineageColumns>,
): ReviewSubmissionLineageV1 | null {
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

export const readPersistedReviewDecision = Effect.fn('review.read-persisted-review-decision')(function* (
  transaction: WorkshopDatabaseTransaction,
  lineage: ReviewSubmissionLineageV1,
): Effect.fn.Return<ReviewPersistenceResult<ReviewDecisionReadModelV1 | null>, unknown> {
  const [decision] = yield* awaitPort(transaction.select().from(
    workshopReviewDecisions,
  ).where(eq(workshopReviewDecisions.submissionId, lineage.submissionId)));
  if (!decision) return reviewPersistenceSuccess(null);

  const [audit] = yield* awaitPort(transaction.select({
    eventType: workshopPackageAuditEvents.eventType,
    packageRecordId: workshopPackageAuditEvents.packageRecordId,
    actorProfileId: workshopPackageAuditEvents.actorProfileId,
    detailsEnvelope: workshopPackageAuditEvents.detailsEnvelope,
  }).from(workshopPackageAuditEvents).where(eq(
    workshopPackageAuditEvents.eventId,
    decision.auditEventId,
  )));
  // The decision exposes the publication's identity and status only. Its
  // frozen plan stays with the execution steps that verify and use it.
  const [publication] = yield* awaitPort(transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    approvalDecisionId: workshopReleasePublications.approvalDecisionId,
    decisionOutcome: workshopReleasePublications.decisionOutcome,
    status: workshopReleasePublications.status,
  }).from(workshopReleasePublications).where(eq(
    workshopReleasePublications.submissionId,
    lineage.submissionId,
  )));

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
});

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

/**
 * Verifies the frozen submission content against its recorded identity and
 * its package. Decoding throws; the caller maps that to an integrity failure.
 */
function verifyFrozenSubmissionContent(
  row: Pick<SubmissionRow, 'contentEnvelope' | 'payloadBytes' | 'contentHash' | 'packageId' | 'version'>,
  packageType: WorkshopPackageType,
): ReviewPersistenceResult<Pick<ReviewSubmissionRead, 'contentEnvelope' | 'content' | 'storedContent'>> {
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
    || content.package.type !== packageType
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  return reviewPersistenceSuccess({
    contentEnvelope,
    content,
    storedContent: Object.freeze({
      envelope: row.contentEnvelope,
      sha256: row.contentHash,
      payloadBytes: row.payloadBytes,
    }),
  });
}

/**
 * Verifies a completed, passing validation report against its run and the
 * relational identity of the snapshot it validated. Decoding throws; the
 * caller maps that to an integrity failure.
 */
function verifyCompletedValidationReport(
  row: Pick<
    SubmissionRow,
    | 'reportEnvelope'
    | 'reportHash'
    | 'validationStatus'
    | 'validationRunId'
    | 'snapshotId'
    | 'snapshotHash'
    | 'rulesetVersion'
    | 'snapshotDraftId'
    | 'snapshotRevision'
    | 'snapshotSourceDraftHash'
    | 'packageRecordId'
    | 'workItemId'
    | 'snapshotPackageRecordId'
    | 'snapshotWorkItemId'
  >,
): ReviewPersistenceResult<ReviewSubmissionRead['validationReportEnvelope']> {
  // The report carries no package identity, so the snapshot's relational
  // columns bind it to this submission's package and work item.
  if (
    !row.reportEnvelope
    || !row.reportHash
    || row.validationStatus !== 'completed'
    || row.snapshotPackageRecordId !== row.packageRecordId
    || row.snapshotWorkItemId !== row.workItemId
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
    || report.draftId !== row.snapshotDraftId
    || report.revision !== row.snapshotRevision
    || report.sourceDraftHash !== row.snapshotSourceDraftHash
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  return reviewPersistenceSuccess(
    validationReportEnvelope as ReviewSubmissionRead['validationReportEnvelope'],
  );
}

export const projectPersistedReviewSubmission = Effect.fn('review.project-persisted-review-submission')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: ReviewSubmissionContextRows,
): Effect.fn.Return<ReviewPersistenceResult<ReviewSubmissionRead>, unknown> {
  const row = context.submission;
  const lineage = submissionLineage(row);
  if (
    !lineage
    || context.packageDeletedAt !== null
    || (context.packageType === 'dlc') !== (context.owner === null)
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const decisionResult = yield* readPersistedReviewDecision(transaction, lineage);
  if (!decisionResult.ok) return decisionResult;
  const decision = decisionResult.value;

  try {
    const verifiedContent = verifyFrozenSubmissionContent(row, context.packageType);
    if (!verifiedContent.ok) return verifiedContent;
    const { contentEnvelope, content, storedContent } = verifiedContent.value;
    const verifiedReport = verifyCompletedValidationReport(row);
    if (!verifiedReport.ok) return verifiedReport;
    const validationReportEnvelope = verifiedReport.value;
    const report = validationReportEnvelope.data;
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
      owner: context.owner,
      baseReleaseId: context.baseReleaseId,
      workflowStatus: context.workflowStatus,
      contentEnvelope,
      content,
      storedContent,
      validationSnapshot,
      validationReportEnvelope,
      decision,
    }));
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }
});

function queueCursorCondition(cursor: Readonly<{
  submittedAt: string;
  submissionId: string;
}> | null) {
  if (cursor === null) return undefined;
  const submittedAt = sql`${cursor.submittedAt}::timestamptz`;
  return or(
    gt(workshopSubmissions.submittedAt, submittedAt),
    and(
      eq(workshopSubmissions.submittedAt, submittedAt),
      gt(workshopSubmissions.submissionId, cursor.submissionId),
    ),
  );
}

const queueOwnerProfile = alias(workshopPublisherProfiles, 'review_queue_owner');
const queueBaseRelease = alias(workshopPackageReleases, 'review_queue_base_release');

/** The trusted catalog a submission's report was validated against. */
const queueReportCatalogHash = sql<string | null>`(
  ${workshopValidationRuns.reportEnvelope} #>> '{data,catalogHash}'
)`;

/**
 * The JSON path of a submission's in-place replacements of one kind in its
 * frozen content. A replacement is stored inline as its target and patch, so no
 * resource row counts it.
 */
const QUEUE_REPLACEMENT_PATHS = {
  regex_entry: '$.data.entries.* ? (@.type == "regex" && @.operation == "replace")',
  script_entry: '$.data.entries.* ? (@.type == "script" && @.operation == "replace")',
} as const;

/** Counts a submission's in-place replacements of one kind. */
function queueEntryReplacementCount(kind: keyof typeof QUEUE_REPLACEMENT_PATHS) {
  return sql<number>`(
    select count(*)::int
    from jsonb_path_query(${workshopValidationRuns.submissionCandidateEnvelope}, ${QUEUE_REPLACEMENT_PATHS[kind]}::jsonpath)
  )`;
}

/**
 * Counts a submission's entries of one kind, both operations: its retained
 * entry resources, by the references' primary key, and its replacements.
 */
function queueEntryCount(kind: 'regex_entry' | 'script_entry') {
  return sql<number>`((
    select count(*)::int from ${workshopSubmissionEntryContentReferences}
    where ${workshopSubmissionEntryContentReferences.submissionId} = ${workshopSubmissions.submissionId}
      and ${workshopSubmissionEntryContentReferences.resourceKind} = ${kind}
  ) + ${queueEntryReplacementCount(kind)})`;
}

const queueImageCount = sql<number>`(
  select count(*)::int from ${workshopSubmissionPrivateImageReferences}
  where ${workshopSubmissionPrivateImageReferences.submissionId} = ${workshopSubmissions.submissionId}
)`;

type QueueLaneQuery = Readonly<{
  currentRulesetVersion: string;
  currentCatalogHash: string;
}>;

/** The SQL test of each triage lane, over the queue's joined submission and validation run. */
function queueLaneConditions(query: QueueLaneQuery): Readonly<Record<
  Exclude<ReviewQueueLaneV1, 'all'>,
  SQL
>> {
  return {
    overdue: sql`${workshopSubmissions.submittedAt}
      <= now() - (${REVIEW_QUEUE_OVERDUE_HOURS} * interval '1 hour')`,
    stale: sql`(${workshopValidationRuns.rulesetVersion} <> ${query.currentRulesetVersion}
      or ${queueReportCatalogHash} is distinct from ${query.currentCatalogHash})`,
    // A script replacement is reviewed as its patched code, so it needs Script Review too.
    scripts: sql`(exists (
      select 1 from ${workshopSubmissionEntryContentReferences}
      where ${workshopSubmissionEntryContentReferences.submissionId} = ${workshopSubmissions.submissionId}
        and ${workshopSubmissionEntryContentReferences.resourceKind} = 'script_entry'
    ) or jsonb_path_exists(
      ${workshopValidationRuns.submissionCandidateEnvelope},
      ${QUEUE_REPLACEMENT_PATHS.script_entry}::jsonpath
    ))`,
  };
}

/**
 * Waiting submissions oldest first, a queue being served in order, filtered to one triage lane,
 * with every lane's count under the same type filter. Each row joins its publisher and base
 * release, counts its retained resources and names the reviewers who have it open; full
 * submission content stays out of this read.
 */
const listQueue = Effect.fn('review.list-queue')(function* (
  transaction: WorkshopDatabaseTransaction,
  query: Parameters<WorkshopReviewReadPersistence<WorkshopDatabaseTransaction>['listQueue']>[1],
): Effect.fn.Return<ReviewPersistenceResult<ReturnType<
  typeof reviewQueueReadModelSchemaV1.parse
>>, unknown> {
  const requestedTypes = query.packageType === 'all'
    ? query.allowedPackageTypes
    : query.allowedPackageTypes.filter((type) => type === query.packageType);
  if (requestedTypes.length === 0) return reviewPersistenceFailure('REVIEW_FORBIDDEN');

  const lanes = queueLaneConditions(query);
  const waiting = waitingSubmissionCondition(requestedTypes);
  const [laneCounts] = yield* awaitPort(transaction.select({
    waiting: sql<number>`count(*)::int`,
    overdue: sql<number>`(count(*) filter (where ${lanes.overdue}))::int`,
    stale: sql<number>`(count(*) filter (where ${lanes.stale}))::int`,
    scripts: sql<number>`(count(*) filter (where ${lanes.scripts}))::int`,
  }).from(workshopSubmissions).innerJoin(
    workshopValidationRuns,
    eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
  ).innerJoin(workshopPackageVersionWorkflows, waitingSubmissionWorkflowJoin).where(waiting));

  const rows = yield* awaitPort(transaction.select({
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
    ownerPublisherId: queueOwnerProfile.publisherId,
    ownerDisplayName: queueOwnerProfile.lastKnownDisplayName,
    ownerUsername: queueOwnerProfile.lastKnownUsername,
    baseVersion: queueBaseRelease.version,
    warningCount: workshopValidationRuns.warningCount,
    infoCount: workshopValidationRuns.infoCount,
    reportCatalogHash: queueReportCatalogHash,
    imageCount: queueImageCount,
    scriptCount: queueEntryCount('script_entry'),
    regexCount: queueEntryCount('regex_entry'),
    reviewers: presentReviewersSql(),
  }).from(workshopSubmissions).innerJoin(
    workshopValidationRuns,
    eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId),
  ).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
  ).innerJoin(workshopPackageVersionWorkflows, waitingSubmissionWorkflowJoin).leftJoin(
    queueOwnerProfile,
    eq(queueOwnerProfile.profileId, workshopPackages.ownerProfileId),
  ).leftJoin(
    queueBaseRelease,
    and(
      eq(queueBaseRelease.releaseId, workshopPackageVersionWorkflows.baseReleaseId),
      eq(queueBaseRelease.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
    ),
  ).where(and(
    waiting,
    query.lane === 'all' ? undefined : lanes[query.lane],
    queueCursorCondition(query.cursor),
  )).orderBy(
    asc(workshopSubmissions.submittedAt),
    asc(workshopSubmissions.submissionId),
  ).limit(query.limit + 1));

  const page = rows.slice(0, query.limit);
  const items: ReviewQueueRowV1[] = [];
  const unavailable: ReviewUnavailableQueueItemV1[] = [];
  for (const row of page) {
    const item = verifyQueueRow(row, query);
    if (item) items.push(item);
    else unavailable.push({ submissionId: row.submissionId, submittedAt: row.submittedAt });
  }
  const last = page.at(-1);
  // Each row was decoded once above. The page keeps an unverifiable row by its identity and
  // fails only when that identity, the lane counts or the cursor cannot be trusted.
  const verified = reviewQueuePageSchemaV1.safeParse({
    lanes: laneCounts,
    unavailable,
    nextCursor: rows.length > query.limit && last
      ? { submittedAt: last.submittedAt, submissionId: last.submissionId }
      : null,
  });
  if (!verified.success) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', verified.error);
  return reviewPersistenceSuccess({ ...verified.data, items });
});

/** Everything of a queue page but its verified rows, which each decode on their own. */
const reviewQueuePageSchemaV1 = z.strictObject({
  lanes: reviewQueueReadModelSchemaV1.shape.lanes,
  unavailable: reviewQueueReadModelSchemaV1.shape.unavailable,
  nextCursor: reviewQueueReadModelSchemaV1.shape.nextCursor,
});

type QueueRow = Readonly<{
  submissionId: string;
  packageRecordId: string;
  workItemId: string;
  snapshotId: string;
  snapshotHash: string;
  validationRunId: string;
  rulesetVersion: string;
  reportHash: string | null;
  contentHash: string;
  packageId: string;
  version: string;
  submittedAt: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  reviewQueueSummaryEnvelope: unknown;
  ownerPublisherId: string | null;
  ownerDisplayName: string | null;
  ownerUsername: string | null;
  baseVersion: string | null;
  warningCount: number | null;
  infoCount: number | null;
  reportCatalogHash: string | null;
  imageCount: number;
  scriptCount: number;
  regexCount: number;
  reviewers: unknown;
}>;

/** One queue row decoded and bound to its summary, or null when either fails verification. */
function verifyQueueRow(row: QueueRow, query: QueueLaneQuery): ReviewQueueRowV1 | null {
  const summary = submissionReviewQueueSummaryCodec.safeDecode(row.reviewQueueSummaryEnvelope);
  if (
    !summary.success
    || summary.data.data.packageId !== row.packageId
    || summary.data.data.version !== row.version
    || summary.data.data.packageType !== row.packageType
  ) {
    return null;
  }
  const parsed = reviewQueueRowSchemaV1.safeParse({
    submission: {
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
      packageType: row.packageType,
      displayName: summary.data.data.displayName,
      ownerProfileId: row.ownerProfileId,
      submittedAt: row.submittedAt,
    },
    publisher: reviewAccountReference({
      publisherId: row.ownerPublisherId,
      displayName: row.ownerDisplayName,
      username: row.ownerUsername,
    }),
    baseVersion: row.baseVersion,
    checks: {
      warningCount: row.warningCount,
      infoCount: row.infoCount,
      staleReasons: [
        ...(row.rulesetVersion === query.currentRulesetVersion ? [] : ['ruleset_changed']),
        ...(row.reportCatalogHash === query.currentCatalogHash ? [] : ['catalog_changed']),
      ],
    },
    contents: {
      imageCount: row.imageCount,
      scriptCount: row.scriptCount,
      regexCount: row.regexCount,
    },
    reviewers: row.reviewers,
  });
  return parsed.success ? parsed.data : null;
}

const decisionOwnerProfile = alias(workshopPublisherProfiles, 'review_decision_owner');
const decisionReviewerProfile = alias(workshopPublisherProfiles, 'review_decision_reviewer');

function decisionsCursorCondition(cursor: Readonly<{
  decidedAt: string;
  decisionId: string;
}> | null) {
  if (cursor === null) return undefined;
  const decidedAt = sql`${cursor.decidedAt}::timestamptz`;
  return or(
    lt(workshopReviewDecisions.decidedAt, decidedAt),
    and(
      eq(workshopReviewDecisions.decidedAt, decidedAt),
      lt(workshopReviewDecisions.decisionId, cursor.decisionId),
    ),
  );
}

/**
 * Decisions of the Decided window on live packages, newest first, each named by the decided
 * submission's queue summary, its publisher and its reviewer.
 */
const listDecisions = Effect.fn('review.list-decisions')(function* (
  transaction: WorkshopDatabaseTransaction,
  query: Parameters<WorkshopReviewReadPersistence<WorkshopDatabaseTransaction>['listDecisions']>[1],
): Effect.fn.Return<ReviewPersistenceResult<ReviewDecisionsReadModelV1>, unknown> {
  const requestedTypes = query.packageType === 'all'
    ? query.allowedPackageTypes
    : query.allowedPackageTypes.filter((type) => type === query.packageType);
  if (requestedTypes.length === 0) return reviewPersistenceFailure('REVIEW_FORBIDDEN');

  const rows = yield* awaitPort(transaction.select({
    decisionId: workshopReviewDecisions.decisionId,
    submissionId: workshopReviewDecisions.submissionId,
    outcome: workshopReviewDecisions.outcome,
    decidedAt: sql<string>`to_char(
      ${workshopReviewDecisions.decidedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    packageId: workshopSubmissions.packageId,
    version: workshopSubmissions.version,
    reviewQueueSummaryEnvelope: workshopSubmissions.reviewQueueSummaryEnvelope,
    packageType: workshopPackages.type,
    ownerPublisherId: decisionOwnerProfile.publisherId,
    ownerDisplayName: decisionOwnerProfile.lastKnownDisplayName,
    ownerUsername: decisionOwnerProfile.lastKnownUsername,
    reviewerPublisherId: decisionReviewerProfile.publisherId,
    reviewerDisplayName: decisionReviewerProfile.lastKnownDisplayName,
    reviewerUsername: decisionReviewerProfile.lastKnownUsername,
  }).from(workshopReviewDecisions).innerJoin(
    workshopSubmissions,
    and(
      eq(workshopSubmissions.submissionId, workshopReviewDecisions.submissionId),
      eq(workshopSubmissions.packageRecordId, workshopReviewDecisions.packageRecordId),
    ),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopReviewDecisions.packageRecordId),
  ).innerJoin(
    decisionReviewerProfile,
    eq(decisionReviewerProfile.profileId, workshopReviewDecisions.reviewerProfileId),
  ).leftJoin(
    decisionOwnerProfile,
    eq(decisionOwnerProfile.profileId, workshopPackages.ownerProfileId),
  ).where(and(
    isNull(workshopPackages.deletedAt),
    inArray(workshopPackages.type, requestedTypes),
    sql`${workshopReviewDecisions.decidedAt}
      >= now() - (${REVIEW_DECIDED_WINDOW_DAYS} * interval '1 day')`,
    decisionsCursorCondition(query.cursor),
  )).orderBy(
    desc(workshopReviewDecisions.decidedAt),
    desc(workshopReviewDecisions.decisionId),
  ).limit(query.limit + 1));

  const page = rows.slice(0, query.limit);
  const items: ReviewDecidedItemV1[] = [];
  const unavailable: ReviewUnavailableDecisionV1[] = [];
  for (const row of page) {
    const item = verifyDecidedRow(row);
    if (item) items.push(item);
    else {
      unavailable.push({
        decisionId: row.decisionId,
        submissionId: row.submissionId,
        decidedAt: row.decidedAt,
      });
    }
  }
  const last = page.at(-1);
  // Each row was decoded once above; the rest of the page fails closed.
  const verified = reviewDecisionsPageSchemaV1.safeParse({
    unavailable,
    nextCursor: rows.length > query.limit && last
      ? { decidedAt: last.decidedAt, decisionId: last.decisionId }
      : null,
  });
  if (!verified.success) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', verified.error);
  return reviewPersistenceSuccess({ ...verified.data, items });
});

/** Everything of a Decided page but its verified rows, which each decode on their own. */
const reviewDecisionsPageSchemaV1 = z.strictObject({
  unavailable: reviewDecisionsReadModelSchemaV1.shape.unavailable,
  nextCursor: reviewDecisionsReadModelSchemaV1.shape.nextCursor,
});

/** One Decided row decoded and bound to its summary, or null when either fails verification. */
function verifyDecidedRow(row: Readonly<{
  decisionId: string;
  submissionId: string;
  outcome: string;
  decidedAt: string;
  packageId: string;
  version: string;
  reviewQueueSummaryEnvelope: unknown;
  packageType: WorkshopPackageType;
  ownerPublisherId: string | null;
  ownerDisplayName: string | null;
  ownerUsername: string | null;
  reviewerPublisherId: string;
  reviewerDisplayName: string;
  reviewerUsername: string;
}>): ReviewDecidedItemV1 | null {
  const summary = submissionReviewQueueSummaryCodec.safeDecode(row.reviewQueueSummaryEnvelope);
  if (
    !summary.success
    || summary.data.data.packageId !== row.packageId
    || summary.data.data.version !== row.version
  ) {
    return null;
  }
  const parsed = reviewDecidedItemSchemaV1.safeParse({
    decisionId: row.decisionId,
    submissionId: row.submissionId,
    packageId: row.packageId,
    packageType: row.packageType,
    version: row.version,
    displayName: summary.data.data.displayName,
    publisher: reviewAccountReference({
      publisherId: row.ownerPublisherId,
      displayName: row.ownerDisplayName,
      username: row.ownerUsername,
    }),
    outcome: row.outcome,
    decidedAt: row.decidedAt,
    reviewer: {
      publisherId: row.reviewerPublisherId,
      displayName: row.reviewerDisplayName,
      username: row.reviewerUsername,
    },
  });
  return parsed.success ? parsed.data : null;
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
export function readReviewPublicationApprovals(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationIds: readonly string[],
): Promise<readonly ReviewPublicationApprovalV1[]> {
  return runPromise(Effect.gen(function* () {
    if (releasePublicationIds.length === 0) return [];
    const rows = yield* awaitPort(transaction.select({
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
    ).where(inArray(workshopReleasePublications.releasePublicationId, [...releasePublicationIds])));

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
  }));
}

const readSubmissionContent = Effect.fn('review.read-submission-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  submission: ReviewSubmissionAccessRead,
): Effect.fn.Return<ReviewPersistenceResult<ReviewSubmissionContentRead>, unknown> {
  const row = yield* readSubmissionSource(transaction, submission.queueItem.submissionId, {
    contentEnvelope: workshopValidationRuns.submissionCandidateEnvelope,
    payloadBytes: workshopValidationRuns.submissionPayloadBytes,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  });
  // The caller found this submission in the same snapshot, so a missing row is drift.
  const lineage = row ? submissionLineage(row) : null;
  if (!row || !lineage) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  try {
    const verified = verifyFrozenSubmissionContent(row, submission.queueItem.packageType);
    if (!verified.ok) return verified;
    return reviewPersistenceSuccess(Object.freeze({
      queueItem: Object.freeze({
        submissionId: lineage.submissionId,
        packageRecordId: lineage.packageRecordId,
      }),
      baseReleaseId: row.baseReleaseId,
      ...verified.value,
    }));
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }
});

const readSubmissionValidationReport = Effect.fn('review.read-submission-validation-report')(function* (
  transaction: WorkshopDatabaseTransaction,
  submission: ReviewSubmissionAccessRead,
): Effect.fn.Return<ReviewPersistenceResult<ReviewSubmissionRead['validationReportEnvelope']>, unknown> {
  // The snapshot's relational identity, never its body.
  const row = yield* readSubmissionSource(transaction, submission.queueItem.submissionId, {
    reportEnvelope: workshopValidationRuns.reportEnvelope,
    validationStatus: workshopValidationRuns.status,
    snapshotPackageRecordId: workshopValidationSnapshots.packageRecordId,
    snapshotWorkItemId: workshopValidationSnapshots.workItemId,
    snapshotDraftId: workshopValidationSnapshots.draftId,
    snapshotRevision: workshopValidationSnapshots.revision,
    snapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
  });
  if (!row || !submissionLineage(row)) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  try {
    return verifyCompletedValidationReport(row);
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }
});

const readSubmissionDecision = Effect.fn('review.read-submission-decision')(function* (
  transaction: WorkshopDatabaseTransaction,
  submission: ReviewSubmissionAccessRead,
): Effect.fn.Return<ReviewPersistenceResult<ReviewDecisionReadModelV1 | null>, unknown> {
  const row = yield* readSubmissionSource(transaction, submission.queueItem.submissionId, {
    workflowStatus: workshopPackageVersionWorkflows.status,
  });
  const lineage = row ? submissionLineage(row) : null;
  if (!row || !lineage) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  const decision = yield* readPersistedReviewDecision(transaction, lineage);
  if (!decision.ok) return decision;
  if (decision.value !== null && !decisionMatchesWorkflow(
    decision.value,
    row.workflowStatus,
    submission.queueItem.packageType,
  )) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  return decision;
});

export function createDrizzleWorkshopReviewReadPersistence():
WorkshopReviewReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    listQueue: promiseFunction(listQueue),
    listDecisions: promiseFunction(listDecisions),
    readSubmission(
      transaction: WorkshopDatabaseTransaction,
      submissionId: string,
    ) {
      return runPromise(Effect.gen(function* () {
        const context = yield* readReviewSubmissionContextRows(transaction, submissionId);
        if (!context || context.packageDeletedAt !== null) {
          return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
        }
        return yield* projectPersistedReviewSubmission(transaction, context);
      }));
    },
    readSubmissionAccess: promiseFunction(readSubmissionAccess),
    readSubmissionContent: promiseFunction(readSubmissionContent),
    readSubmissionValidationReport: promiseFunction(readSubmissionValidationReport),
    readSubmissionDecision: promiseFunction(readSubmissionDecision),
  });
}
