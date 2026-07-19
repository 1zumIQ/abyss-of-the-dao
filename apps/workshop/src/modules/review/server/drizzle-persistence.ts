import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  hasWorkshopCapability,
  workshopActorSchema,
  type WorkshopActor,
  type WorkshopRole,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { publicationBuildPlanReadCodec } from '@/modules/publication/domain';
import { decodePersistedPublicationBuildPlan } from '@/modules/publication/server';
import {
  REVIEW_CLAIM_LEASE_MILLISECONDS,
  reviewClaimAuditCodec,
  reviewClaimReadModelSchemaV1,
  reviewDecisionDetailsCodec,
  reviewDecisionReadModelSchemaV1,
  reviewFeedbackCodec,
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
  validationExecutionReportCodec,
} from '@/modules/validation/domain';
import {
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
} from '@/modules/validation/server';
import {
  workshopPackageAuditEvents,
  workshopPackageReleaseAssets,
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopPublicationAttempts,
  workshopPublisherProfiles,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopReviewFeedback,
  workshopRoleGrants,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissionReviewClaims,
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import { buildPrivateImageBlobPathname } from '@/platform/blob';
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
} from 'drizzle-orm';

import { hashPersistedReviewEnvelope } from './canonical';
import type {
  LockedReviewDecisionTarget,
  PersistReviewDecisionRecord,
  ReviewPersistenceResult,
  ReviewSubmissionAssetRead,
  ReviewSubmissionRead,
  WorkshopReviewPersistence,
} from './persistence';
import { projectInheritedReviewAssetStorageSource } from './release-asset-source';

const failure = <Value = never>(
  code: WorkshopReviewErrorCode,
): ReviewPersistenceResult<Value> => ({ ok: false, code });

const success = <Value>(value: Value): ReviewPersistenceResult<Value> => ({
  ok: true,
  value,
});

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function reviewerRoleFor(
  actor: WorkshopActor,
  packageType: 'dlc' | 'mod',
): WorkshopRole | null {
  if (packageType === 'dlc') {
    return hasWorkshopCapability(actor, 'manage_dlc') ? 'admin' : null;
  }
  if (!hasWorkshopCapability(actor, 'review_mod')) return null;
  return actor.roles.includes('admin') ? 'admin' : 'moderator';
}

async function lockCurrentReviewer(
  transaction: WorkshopDatabaseTransaction,
  expectedActor: WorkshopActor,
  packageType: 'dlc' | 'mod',
): Promise<ReviewPersistenceResult<Readonly<{
  actor: WorkshopActor;
  effectiveRole: WorkshopRole;
}>>> {
  const [profile] = await transaction.select({
    profileId: workshopPublisherProfiles.profileId,
    publisherId: workshopPublisherProfiles.publisherId,
    status: workshopPublisherProfiles.status,
  }).from(workshopPublisherProfiles).where(eq(
    workshopPublisherProfiles.profileId,
    expectedActor.profileId,
  )).for('update');
  if (!profile || profile.publisherId !== expectedActor.publisherId) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  const grants = await transaction.select({
    role: workshopRoleGrants.role,
  }).from(workshopRoleGrants).where(and(
    eq(workshopRoleGrants.profileId, profile.profileId),
    isNull(workshopRoleGrants.revokedAt),
  )).orderBy(asc(workshopRoleGrants.role)).for('update');

  const parsed = workshopActorSchema.safeParse({
    ...profile,
    roles: grants.map(({ role }) => role),
  });
  if (!parsed.success) return failure('REVIEW_DATA_INTEGRITY_FAILED');
  const effectiveRole = reviewerRoleFor(parsed.data, packageType);
  if (effectiveRole === null) return failure('SUBMISSION_NOT_FOUND');
  return success(Object.freeze({ actor: parsed.data, effectiveRole }));
}

type SubmissionRow = typeof workshopSubmissions.$inferSelect;

type SubmissionContextRows = Readonly<{
  submission: SubmissionRow;
  submittedAt: string;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  packageDeletedAt: Date | null;
  workflowStatus: string;
  baseReleaseId: string | null;
}>;

async function readSubmissionContextRows(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Promise<SubmissionContextRows | null> {
  const [row] = await transaction.select({
    submission: workshopSubmissions,
    submittedAt: sql<string>`to_char(
      ${workshopSubmissions.submittedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageDeletedAt: workshopPackages.deletedAt,
    workflowStatus: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopSubmissions).innerJoin(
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
  ).where(eq(workshopSubmissions.submissionId, submissionId));
  return row ?? null;
}

type LockedSubmissionContext = SubmissionContextRows & Readonly<{
  reviewerProfileId: string;
  reviewerEffectiveRole: WorkshopRole;
}>;

async function lockSubmissionContext(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  submissionId: string,
): Promise<ReviewPersistenceResult<LockedSubmissionContext>> {
  const [address] = await transaction.select({
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopSubmissions).where(eq(
    workshopSubmissions.submissionId,
    submissionId,
  ));
  if (!address) return failure('SUBMISSION_NOT_FOUND');

  const [packageHint] = await transaction.select({
    packageType: workshopPackages.type,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    address.packageRecordId,
  ));
  if (!packageHint) return failure('SUBMISSION_NOT_FOUND');

  // Identity/Profile first, then package -> work item -> submission. RBAC writes
  // acquire the same profile lock, so a revoke/ban cannot race a decision.
  const reviewer = await lockCurrentReviewer(transaction, actor, packageHint.packageType);
  if (!reviewer.ok) return reviewer;

  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    address.packageRecordId,
  )).for('update');
  if (!packageRow || packageRow.deletedAt !== null || packageRow.packageId === null) {
    return failure('SUBMISSION_NOT_FOUND');
  }
  const effectiveRole = reviewerRoleFor(reviewer.value.actor, packageRow.packageType);
  if (effectiveRole === null) return failure('SUBMISSION_NOT_FOUND');

  const [workflow] = await transaction.select({
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, address.workItemId),
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      packageRow.packageRecordId,
    ),
  )).for('update');
  if (!workflow) return failure('SUBMISSION_NOT_FOUND');

  const [submissionRow] = await transaction.select({
    submission: workshopSubmissions,
    submittedAt: sql<string>`to_char(
      ${workshopSubmissions.submittedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
  }).from(workshopSubmissions).where(and(
    eq(workshopSubmissions.submissionId, submissionId),
    eq(workshopSubmissions.packageRecordId, packageRow.packageRecordId),
    eq(workshopSubmissions.workItemId, address.workItemId),
  )).for('update');
  const submission = submissionRow?.submission;
  if (!submission || submission.packageId !== packageRow.packageId) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  return success(Object.freeze({
    submission,
    submittedAt: submissionRow.submittedAt,
    packageType: packageRow.packageType,
    ownerProfileId: packageRow.ownerProfileId,
    packageDeletedAt: packageRow.deletedAt,
    workflowStatus: workflow.status,
    baseReleaseId: workflow.baseReleaseId,
    reviewerProfileId: reviewer.value.actor.profileId,
    reviewerEffectiveRole: effectiveRole,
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
    rulesetManifestHash: row.rulesetManifestHash,
    reportHash: row.reportHash,
    contentHash: row.contentHash,
    packageId: row.packageId,
    version: row.version,
  });
  return parsed.success ? parsed.data : null;
}

type ReviewClaimLineageRow = Readonly<{
  submissionId: string | null;
  packageRecordId: string | null;
  workItemId: string | null;
  snapshotId: string | null;
  snapshotHash: string | null;
  packageId: string | null;
  version: string | null;
}>;

function claimLineageMatches(
  row: ReviewClaimLineageRow,
  lineage: ReviewSubmissionLineageV1,
): boolean {
  return row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version;
}

function activeClaimFromRow(
  row: typeof workshopSubmissionReviewClaims.$inferSelect | null,
  lineage: ReviewSubmissionLineageV1,
) {
  if (row === null) return null;
  if (!claimLineageMatches(row, lineage)) return undefined;
  const parsed = reviewClaimReadModelSchemaV1.safeParse({
    claimId: row.claimId,
    claimedByProfileId: row.claimedByProfileId,
    claimGeneration: row.claimGeneration,
    claimedAt: row.claimedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  });
  return parsed.success ? parsed.data : undefined;
}

async function readActiveClaim(
  transaction: WorkshopDatabaseTransaction,
  lineage: ReviewSubmissionLineageV1,
): Promise<ReturnType<typeof activeClaimFromRow>> {
  const [row] = await transaction.select().from(
    workshopSubmissionReviewClaims,
  ).where(and(
    eq(workshopSubmissionReviewClaims.submissionId, lineage.submissionId),
    gt(workshopSubmissionReviewClaims.expiresAt, sql`statement_timestamp()`),
  ));
  return activeClaimFromRow(row ?? null, lineage);
}

async function readDecision(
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
      || decision.workItemId !== lineage.workItemId
      || decision.snapshotId !== lineage.snapshotId
      || decision.snapshotHash !== lineage.snapshotHash
      || decision.validationRunId !== lineage.validationRunId
      || decision.rulesetVersion !== lineage.rulesetVersion
      || decision.rulesetManifestHash !== lineage.rulesetManifestHash
      || decision.reportHash !== lineage.reportHash
      || decision.contentHash !== lineage.contentHash
      || decision.packageId !== lineage.packageId
      || decision.version !== lineage.version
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
      || !canonicalEqual(audit.detailsEnvelope, decision.detailsEnvelope)
    ) {
      return undefined;
    }

    const feedbackRows = await transaction.select().from(
      workshopReviewFeedback,
    ).where(eq(
      workshopReviewFeedback.reviewDecisionId,
      decision.decisionId,
    )).orderBy(asc(workshopReviewFeedback.ordinal));
    const feedback = feedbackRows.map((row, ordinal) => {
      if (
        row.ordinal !== ordinal
        || row.decisionOutcome !== 'rejected'
        || row.feedbackHash !== hashPersistedReviewEnvelope(row.feedbackEnvelope)
      ) {
        throw new TypeError('Persisted review feedback identity is inconsistent');
      }
      const decoded = reviewFeedbackCodec.decode(row.feedbackEnvelope).data;
      if (decoded.feedbackId !== row.feedbackId) {
        throw new TypeError('Persisted review feedback ID is inconsistent');
      }
      return decoded;
    });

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
      if (
        publication
        || !canonicalEqual(detailsEnvelope.data.feedback, feedback)
      ) {
        return undefined;
      }
      return reviewDecisionReadModelSchemaV1.parse({
        ...identity,
        outcome: 'rejected',
        reason: detailsEnvelope.data.reason,
        feedback,
      });
    }

    if (!publication || feedback.length !== 0) return undefined;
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
    if (input.configuration === 'configured' ? (
      publication.executionSchemaVersion !== 2
      || publication.plannedReleaseId !== input.plannedReleaseId
      || input.sourceLineage.baseReleaseId !== baseReleaseId
    ) : (
      publication.executionSchemaVersion !== null
      || publication.plannedReleaseId !== null
    )) {
      return undefined;
    }
    const sourceLineage = input.sourceLineage;
    if (!canonicalEqual({
      releasePublicationId: sourceLineage.releasePublicationId,
      approvalDecisionId: sourceLineage.approvalDecisionId,
      submissionId: sourceLineage.submissionId,
      packageRecordId: sourceLineage.packageRecordId,
      workItemId: sourceLineage.workItemId,
      snapshotId: sourceLineage.snapshotId,
      snapshotHash: sourceLineage.snapshotHash,
      validationRunId: sourceLineage.validationRunId,
      rulesetVersion: sourceLineage.rulesetVersion,
      rulesetManifestHash: sourceLineage.rulesetManifestHash,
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

  switch (workflowStatus) {
    case 'approved':
      return decision.releasePublication.status === 'pending';
    case 'publishing':
      return decision.releasePublication.status === 'running';
    case 'publish_failed':
      return decision.releasePublication.status === 'failed';
    case 'published':
      return decision.releasePublication.status === 'succeeded';
    default:
      return false;
  }
}

async function projectSubmissionRead(
  transaction: WorkshopDatabaseTransaction,
  context: SubmissionContextRows,
): Promise<ReviewSubmissionRead | null> {
  const row = context.submission;
  const lineage = submissionLineage(row);
  if (!lineage || context.packageDeletedAt !== null) return null;
  try {
    const canonicalContent = requireCanonicalJson(row.contentEnvelope);
    if (
      hashPersistedReviewEnvelope(row.contentEnvelope) !== row.contentHash
      || Buffer.byteLength(canonicalContent, 'utf8') !== row.payloadBytes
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

    const [run] = await transaction.select({
      reportEnvelope: workshopValidationRuns.reportEnvelope,
      reportHash: workshopValidationRuns.reportHash,
      status: workshopValidationRuns.status,
    }).from(workshopValidationRuns).where(eq(
      workshopValidationRuns.validationRunId,
      row.validationRunId,
    ));
    if (
      !run?.reportEnvelope
      || run.reportHash !== row.reportHash
      || run.status !== 'completed'
    ) {
      return null;
    }
    const report = decodeValidationExecutionReport(
      run.reportEnvelope,
      row.reportHash,
    ).envelope.data;
    if (
      report.status !== 'completed'
      || report.summary.gate !== 'passed'
      || report.validationRunId !== row.validationRunId
      || report.snapshotId !== row.snapshotId
      || report.snapshotHash !== row.snapshotHash
      || report.rulesetVersion !== row.rulesetVersion
      || report.rulesetManifestHash !== row.rulesetManifestHash
    ) {
      return null;
    }
    const [snapshotRow] = await transaction.select({
      contentEnvelope: workshopValidationSnapshots.contentEnvelope,
      snapshotHash: workshopValidationSnapshots.snapshotHash,
      payloadBytes: workshopValidationSnapshots.payloadBytes,
    }).from(workshopValidationSnapshots).where(eq(
      workshopValidationSnapshots.snapshotId,
      row.snapshotId,
    ));
    if (!snapshotRow || snapshotRow.snapshotHash !== row.snapshotHash) return null;
    const validationSnapshot = decodeValidationSnapshot(
      snapshotRow.contentEnvelope,
      {
        snapshotHash: row.snapshotHash,
        payloadBytes: snapshotRow.payloadBytes,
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

    const advisoryClaim = await readActiveClaim(transaction, lineage);
    if (advisoryClaim === undefined) return null;
    const queueItem = reviewQueueItemSchemaV1.parse({
      ...lineage,
      packageType: context.packageType,
      displayName: content.package.displayName,
      ownerProfileId: context.ownerProfileId,
      submittedAt: context.submittedAt,
      advisoryClaim,
    });
    const decision = await readDecision(transaction, lineage, context.baseReleaseId);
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
  query: Parameters<WorkshopReviewPersistence<WorkshopDatabaseTransaction>['listQueue']>[1],
): Promise<ReviewPersistenceResult<ReturnType<
  typeof reviewQueueReadModelSchemaV1.parse
>>> {
  const requestedTypes = query.packageType === 'all'
    ? query.allowedPackageTypes
    : query.allowedPackageTypes.filter((type) => type === query.packageType);
  if (requestedTypes.length === 0) return failure('REVIEW_FORBIDDEN');

  const cursorCondition = queueCursorCondition(query.cursor);
  const rows = await transaction.select({
    submissionId: workshopSubmissions.submissionId,
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
    snapshotId: workshopSubmissions.snapshotId,
    snapshotHash: workshopSubmissions.snapshotHash,
    validationRunId: workshopSubmissions.validationRunId,
    rulesetVersion: workshopSubmissions.rulesetVersion,
    rulesetManifestHash: workshopSubmissions.rulesetManifestHash,
    reportHash: workshopSubmissions.reportHash,
    contentHash: workshopSubmissions.contentHash,
    payloadBytes: workshopSubmissions.payloadBytes,
    packageId: workshopSubmissions.packageId,
    version: workshopSubmissions.version,
    submittedAt: sql<string>`to_char(
      ${workshopSubmissions.submittedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    contentEnvelope: workshopSubmissions.contentEnvelope,
    claimId: workshopSubmissionReviewClaims.claimId,
    claimSubmissionId: workshopSubmissionReviewClaims.submissionId,
    claimPackageRecordId: workshopSubmissionReviewClaims.packageRecordId,
    claimWorkItemId: workshopSubmissionReviewClaims.workItemId,
    claimSnapshotId: workshopSubmissionReviewClaims.snapshotId,
    claimSnapshotHash: workshopSubmissionReviewClaims.snapshotHash,
    claimPackageId: workshopSubmissionReviewClaims.packageId,
    claimVersion: workshopSubmissionReviewClaims.version,
    claimedByProfileId: workshopSubmissionReviewClaims.claimedByProfileId,
    claimGeneration: workshopSubmissionReviewClaims.claimGeneration,
    claimedAt: workshopSubmissionReviewClaims.claimedAt,
    expiresAt: workshopSubmissionReviewClaims.expiresAt,
  }).from(workshopSubmissions).innerJoin(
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
  ).leftJoin(
    workshopSubmissionReviewClaims,
    and(
      eq(
        workshopSubmissionReviewClaims.submissionId,
        workshopSubmissions.submissionId,
      ),
      gt(workshopSubmissionReviewClaims.expiresAt, sql`statement_timestamp()`),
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
      if (hashPersistedReviewEnvelope(row.contentEnvelope) !== row.contentHash) {
        throw new TypeError('Queue submission content hash is inconsistent');
      }
      if (
        Buffer.byteLength(requireCanonicalJson(row.contentEnvelope), 'utf8')
        !== row.payloadBytes
      ) {
        throw new TypeError('Queue submission payload byte length is inconsistent');
      }
      const content = submissionContentCodec.decode(row.contentEnvelope).data;
      if (
        content.package.id !== row.packageId
        || content.package.version !== row.version
        || content.package.type !== row.packageType
      ) {
        throw new TypeError('Queue submission package identity is inconsistent');
      }
      const lineage = reviewSubmissionLineageSchemaV1.parse({
        submissionId: row.submissionId,
        packageRecordId: row.packageRecordId,
        workItemId: row.workItemId,
        snapshotId: row.snapshotId,
        snapshotHash: row.snapshotHash,
        validationRunId: row.validationRunId,
        rulesetVersion: row.rulesetVersion,
        rulesetManifestHash: row.rulesetManifestHash,
        reportHash: row.reportHash,
        contentHash: row.contentHash,
        packageId: row.packageId,
        version: row.version,
      });
      if (
        row.claimId !== null
        && !claimLineageMatches({
          submissionId: row.claimSubmissionId,
          packageRecordId: row.claimPackageRecordId,
          workItemId: row.claimWorkItemId,
          snapshotId: row.claimSnapshotId,
          snapshotHash: row.claimSnapshotHash,
          packageId: row.claimPackageId,
          version: row.claimVersion,
        }, lineage)
      ) {
        throw new TypeError('Queue review claim lineage is inconsistent');
      }
      return reviewQueueItemSchemaV1.parse({
        ...lineage,
        packageType: row.packageType,
        displayName: content.package.displayName,
        ownerProfileId: row.ownerProfileId,
        submittedAt: row.submittedAt,
        advisoryClaim: row.claimId === null ? null : {
          claimId: row.claimId,
          claimedByProfileId: row.claimedByProfileId,
          claimGeneration: row.claimGeneration,
          claimedAt: row.claimedAt?.toISOString(),
          expiresAt: row.expiresAt?.toISOString(),
        },
      });
    });
    const last = items.at(-1);
    return success(reviewQueueReadModelSchemaV1.parse({
      items,
      nextCursor: rows.length > query.limit && last
        ? { submittedAt: last.submittedAt, submissionId: last.submissionId }
        : null,
    }));
  } catch {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }
}

async function acquireClaim(
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<
    WorkshopReviewPersistence<WorkshopDatabaseTransaction>['acquireClaim']
  >[1],
) {
  const locked = await lockSubmissionContext(
    transaction,
    record.actor,
    record.submissionId,
  );
  if (!locked.ok) return locked;
  const context = locked.value;
  if (
    context.submission.snapshotHash !== record.expectedSnapshotHash
    || context.workflowStatus !== 'awaiting_review'
  ) {
    return failure(context.submission.snapshotHash !== record.expectedSnapshotHash
      ? 'SUBMISSION_SNAPSHOT_CONFLICT'
      : 'SUBMISSION_NOT_REVIEWABLE');
  }
  const lineage = submissionLineage(context.submission);
  if (!lineage) return failure('REVIEW_DATA_INTEGRITY_FAILED');
  const existingDecision = await readDecision(
    transaction,
    lineage,
    context.baseReleaseId,
  );
  if (existingDecision === undefined) return failure('REVIEW_DATA_INTEGRITY_FAILED');
  if (existingDecision !== null) return failure('SUBMISSION_ALREADY_DECIDED');

  const [existing] = await transaction.select().from(
    workshopSubmissionReviewClaims,
  ).where(eq(
    workshopSubmissionReviewClaims.submissionId,
    record.submissionId,
  )).for('update');

  const expiry = sql`statement_timestamp()
    + ${REVIEW_CLAIM_LEASE_MILLISECONDS} * interval '1 millisecond'`;
  if (!existing) {
    const [inserted] = await transaction.insert(
      workshopSubmissionReviewClaims,
    ).values({
      submissionId: context.submission.submissionId,
      claimId: record.claimId,
      packageRecordId: context.submission.packageRecordId,
      workItemId: context.submission.workItemId,
      snapshotId: context.submission.snapshotId,
      snapshotHash: context.submission.snapshotHash,
      packageId: context.submission.packageId,
      version: context.submission.version,
      claimedByProfileId: record.actor.profileId,
      claimGeneration: 1,
      claimedAt: sql`statement_timestamp()`,
      expiresAt: expiry,
      updatedAt: sql`statement_timestamp()`,
    }).returning();
    const claim = activeClaimFromRow(inserted ?? null, lineage);
    if (claim) {
      await transaction.insert(workshopPackageAuditEvents).values({
        eventId: record.auditEventId,
        packageRecordId: context.submission.packageRecordId,
        eventType: 'submission_review_claim_acquire',
        actorProfileId: record.actor.profileId,
        detailsEnvelope: reviewClaimAuditCodec.encode({
          action: 'acquire',
          submissionId: record.submissionId,
          claimId: claim.claimId,
          generation: claim.claimGeneration,
          reviewerProfileId: record.actor.profileId,
        }),
        occurredAt: sql`statement_timestamp()`,
      });
    }
    return claim
      ? success({ submissionId: record.submissionId, advisoryClaim: claim, changed: true })
      : failure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  if (!claimLineageMatches(existing, lineage)) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  const [updated] = await transaction.update(workshopSubmissionReviewClaims).set({
    claimId: record.claimId,
    claimedByProfileId: record.actor.profileId,
    claimGeneration: existing.claimGeneration + 1,
    claimedAt: sql`statement_timestamp()`,
    expiresAt: expiry,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopSubmissionReviewClaims.submissionId, record.submissionId),
    eq(workshopSubmissionReviewClaims.claimId, existing.claimId),
    eq(workshopSubmissionReviewClaims.claimGeneration, existing.claimGeneration),
    or(
      eq(workshopSubmissionReviewClaims.claimedByProfileId, record.actor.profileId),
      sql`${workshopSubmissionReviewClaims.expiresAt} <= statement_timestamp()`,
    ),
  )).returning();
  const claim = activeClaimFromRow(updated ?? null, lineage);
  if (claim) {
    const action = existing.claimedByProfileId === record.actor.profileId
      ? 'renew' as const
      : 'takeover' as const;
    await transaction.insert(workshopPackageAuditEvents).values({
      eventId: record.auditEventId,
      packageRecordId: context.submission.packageRecordId,
      eventType: `submission_review_claim_${action}`,
      actorProfileId: record.actor.profileId,
      detailsEnvelope: reviewClaimAuditCodec.encode({
        action,
        submissionId: record.submissionId,
        claimId: claim.claimId,
        generation: claim.claimGeneration,
        reviewerProfileId: record.actor.profileId,
      }),
      occurredAt: sql`statement_timestamp()`,
    });
  }
  return claim
    ? success({ submissionId: record.submissionId, advisoryClaim: claim, changed: true })
    : failure('REVIEW_CLAIM_CONFLICT');
}

async function releaseClaim(
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<
    WorkshopReviewPersistence<WorkshopDatabaseTransaction>['releaseClaim']
  >[1],
) {
  const locked = await lockSubmissionContext(
    transaction,
    record.actor,
    record.submissionId,
  );
  if (!locked.ok) return locked;
  if (!submissionLineage(locked.value.submission)) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  if (locked.value.workflowStatus !== 'awaiting_review') {
    return failure('SUBMISSION_NOT_REVIEWABLE');
  }
  const [released] = await transaction.delete(workshopSubmissionReviewClaims).where(and(
    eq(workshopSubmissionReviewClaims.submissionId, record.submissionId),
    eq(workshopSubmissionReviewClaims.claimId, record.claimId),
    eq(workshopSubmissionReviewClaims.claimGeneration, record.claimGeneration),
    eq(workshopSubmissionReviewClaims.claimedByProfileId, record.actor.profileId),
  )).returning({ submissionId: workshopSubmissionReviewClaims.submissionId });
  if (released) {
    await transaction.insert(workshopPackageAuditEvents).values({
      eventId: record.auditEventId,
      packageRecordId: locked.value.submission.packageRecordId,
      eventType: 'submission_review_claim_release',
      actorProfileId: record.actor.profileId,
      detailsEnvelope: reviewClaimAuditCodec.encode({
        action: 'release',
        submissionId: record.submissionId,
        claimId: record.claimId,
        generation: record.claimGeneration,
        reviewerProfileId: record.actor.profileId,
      }),
      occurredAt: sql`statement_timestamp()`,
    });
  }
  return released
    ? success({
        submissionId: record.submissionId,
        advisoryClaim: null,
        changed: true,
      })
    : failure('REVIEW_CLAIM_CONFLICT');
}

async function persistDecision(
  transaction: WorkshopDatabaseTransaction,
  record: PersistReviewDecisionRecord,
): Promise<ReviewPersistenceResult<ReviewDecisionReadModelV1>> {
  const lineage = record.target.queueItem;
  if (
    record.target.decision !== null
    || record.target.workflowStatus !== 'awaiting_review'
    || ((record.details.outcome === 'approved') !== (record.publication !== null))
    || (record.details.outcome === 'approved' && record.feedback.length !== 0)
    || (
      record.details.outcome === 'rejected'
      && !canonicalEqual(record.details.feedback, record.feedback.map(({ value }) => value))
    )
  ) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  try {
    if (
      record.detailsHash !== hashPersistedReviewEnvelope(record.detailsEnvelope)
      || !canonicalEqual(
        reviewDecisionDetailsCodec.decode(record.detailsEnvelope).data,
        record.details,
      )
      || record.feedback.some((feedback) => (
        feedback.hash !== hashPersistedReviewEnvelope(feedback.envelope)
        || !canonicalEqual(
          reviewFeedbackCodec.decode(feedback.envelope).data,
          feedback.value,
        )
      ))
      || (record.publication !== null && (
        record.publication.buildPlanHash
          !== hashPersistedReviewEnvelope(record.publication.buildPlanEnvelope)
        || !canonicalEqual(
          publicationBuildPlanReadCodec.decode(
            record.publication.buildPlanEnvelope,
          ).data,
          record.publication.buildPlan,
        )
        || record.publication.buildPlan.configuration !== 'configured'
        || record.publication.buildPlan.sourceLineage.releasePublicationId
          !== record.publication.releasePublicationId
        || record.publication.buildPlan.sourceLineage.approvalDecisionId
          !== record.decisionId
        || record.publication.buildPlan.sourceLineage.baseReleaseId
          !== record.target.baseReleaseId
        || hashPersistedReviewEnvelope(
          record.publication.buildPlan.approvalCatalog,
        ) !== record.publication.buildPlan.approvalCatalogHash
        || !canonicalEqual({
          submissionId: record.publication.buildPlan.sourceLineage.submissionId,
          packageRecordId: record.publication.buildPlan.sourceLineage.packageRecordId,
          workItemId: record.publication.buildPlan.sourceLineage.workItemId,
          snapshotId: record.publication.buildPlan.sourceLineage.snapshotId,
          snapshotHash: record.publication.buildPlan.sourceLineage.snapshotHash,
          validationRunId: record.publication.buildPlan.sourceLineage.validationRunId,
          rulesetVersion: record.publication.buildPlan.sourceLineage.rulesetVersion,
          rulesetManifestHash:
            record.publication.buildPlan.sourceLineage.rulesetManifestHash,
          reportHash: record.publication.buildPlan.sourceLineage.reportHash,
          contentHash: record.publication.buildPlan.sourceLineage.contentHash,
          packageId: record.publication.buildPlan.sourceLineage.packageId,
          version: record.publication.buildPlan.sourceLineage.version,
        }, {
          submissionId: lineage.submissionId,
          packageRecordId: lineage.packageRecordId,
          workItemId: lineage.workItemId,
          snapshotId: lineage.snapshotId,
          snapshotHash: lineage.snapshotHash,
          validationRunId: lineage.validationRunId,
          rulesetVersion: lineage.rulesetVersion,
          rulesetManifestHash: lineage.rulesetManifestHash,
          reportHash: lineage.reportHash,
          contentHash: lineage.contentHash,
          packageId: lineage.packageId,
          version: lineage.version,
        })
      ))
    ) {
      return failure('REVIEW_DATA_INTEGRITY_FAILED');
    }
  } catch {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  await transaction.insert(workshopPackageAuditEvents).values({
    eventId: record.auditEventId,
    packageRecordId: lineage.packageRecordId,
    eventType: record.details.outcome === 'approved'
      ? 'submission_review_approved'
      : 'submission_review_rejected',
    actorProfileId: record.target.reviewerProfileId,
    detailsEnvelope: record.detailsEnvelope,
    occurredAt: sql`statement_timestamp()`,
  });

  await transaction.insert(workshopReviewDecisions).values({
    decisionId: record.decisionId,
    submissionId: lineage.submissionId,
    packageRecordId: lineage.packageRecordId,
    workItemId: lineage.workItemId,
    snapshotId: lineage.snapshotId,
    snapshotHash: lineage.snapshotHash,
    validationRunId: lineage.validationRunId,
    rulesetVersion: lineage.rulesetVersion,
    rulesetManifestHash: lineage.rulesetManifestHash,
    reportHash: lineage.reportHash,
    contentHash: lineage.contentHash,
    packageId: lineage.packageId,
    version: lineage.version,
    outcome: record.details.outcome,
    reviewerProfileId: record.target.reviewerProfileId,
    reviewerEffectiveRole: record.target.reviewerEffectiveRole,
    detailsEnvelope: record.detailsEnvelope,
    detailsHash: record.detailsHash,
    auditEventId: record.auditEventId,
    decidedAt: sql`statement_timestamp()`,
  });

  if (record.details.outcome === 'rejected') {
    for (const [ordinal, feedback] of record.feedback.entries()) {
      await transaction.insert(workshopReviewFeedback).values({
        feedbackId: feedback.value.feedbackId,
        reviewDecisionId: record.decisionId,
        decisionOutcome: 'rejected',
        ordinal,
        feedbackEnvelope: feedback.envelope,
        feedbackHash: feedback.hash,
        createdAt: sql`statement_timestamp()`,
      });
    }
  } else {
    const publication = record.publication;
    if (publication === null) return failure('REVIEW_DATA_INTEGRITY_FAILED');
    await transaction.insert(workshopReleasePublications).values({
      releasePublicationId: publication.releasePublicationId,
      approvalDecisionId: record.decisionId,
      decisionOutcome: 'approved',
      submissionId: lineage.submissionId,
      packageRecordId: lineage.packageRecordId,
      workItemId: lineage.workItemId,
      snapshotId: lineage.snapshotId,
      snapshotHash: lineage.snapshotHash,
      validationRunId: lineage.validationRunId,
      rulesetVersion: lineage.rulesetVersion,
      rulesetManifestHash: lineage.rulesetManifestHash,
      reportHash: lineage.reportHash,
      contentHash: lineage.contentHash,
      packageId: lineage.packageId,
      version: lineage.version,
      plannedReleaseId: publication.buildPlan.plannedReleaseId,
      status: 'pending',
      executionSchemaVersion: 2,
      inputEnvelope: publication.buildPlanEnvelope,
      inputHash: publication.buildPlanHash,
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    });
    await transaction.insert(workshopPublicationAttempts).values({
      attemptId: publication.initialAttemptId,
      releasePublicationId: publication.releasePublicationId,
      reason: 'initial',
      initiatedByProfileId: record.target.reviewerProfileId,
      status: 'pending',
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    });
  }

  await transaction.delete(workshopSubmissionReviewClaims).where(eq(
    workshopSubmissionReviewClaims.submissionId,
    lineage.submissionId,
  ));

  const [transitioned] = await transaction.update(
    workshopPackageVersionWorkflows,
  ).set(record.details.outcome === 'approved' ? {
    status: 'approved',
    updatedAt: sql`statement_timestamp()`,
  } : {
    status: 'rejected',
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, lineage.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lineage.packageRecordId),
    eq(workshopPackageVersionWorkflows.status, 'awaiting_review'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  if (!transitioned) return failure('SUBMISSION_NOT_REVIEWABLE');
  const persisted = await readDecision(transaction, reviewSubmissionLineageSchemaV1.parse({
    submissionId: lineage.submissionId,
    packageRecordId: lineage.packageRecordId,
    workItemId: lineage.workItemId,
    snapshotId: lineage.snapshotId,
    snapshotHash: lineage.snapshotHash,
    validationRunId: lineage.validationRunId,
    rulesetVersion: lineage.rulesetVersion,
    rulesetManifestHash: lineage.rulesetManifestHash,
    reportHash: lineage.reportHash,
    contentHash: lineage.contentHash,
    packageId: lineage.packageId,
    version: lineage.version,
  }), record.target.baseReleaseId);
  return persisted
    ? success(persisted)
    : failure('REVIEW_DATA_INTEGRITY_FAILED');
}

async function readSubmissionAsset(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  assetId: string,
): Promise<ReviewPersistenceResult<ReviewSubmissionAssetRead>> {
  const context = await readSubmissionContextRows(transaction, submissionId);
  if (!context || context.packageDeletedAt !== null) return failure('SUBMISSION_NOT_FOUND');
  const submission = await projectSubmissionRead(transaction, context);
  if (!submission) return failure('REVIEW_DATA_INTEGRITY_FAILED');
  const asset = submission.content.assets[assetId];
  if (!asset) return failure('SUBMISSION_NOT_FOUND');
  const source = asset.source;
  if (source.kind === 'inherited_release') {
    if (
      source.assetId !== assetId
      || context.baseReleaseId !== source.releaseId
    ) {
      return failure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const [releaseAsset] = await transaction.select({
      packageRecordId: workshopPackageReleaseAssets.packageRecordId,
      releaseId: workshopPackageReleaseAssets.releaseId,
      assetId: workshopPackageReleaseAssets.assetId,
      blobId: workshopPackageReleaseAssets.blobId,
      sha256: workshopPackageReleaseAssets.sha256,
      mimeType: workshopPackageReleaseAssets.mimeType,
      width: workshopPackageReleaseAssets.width,
      height: workshopPackageReleaseAssets.height,
      byteLength: workshopPackageReleaseAssets.byteLength,
      storeIdentity: workshopPackageReleaseAssets.storeIdentity,
      pathname: workshopPackageReleaseAssets.pathname,
      url: workshopPackageReleaseAssets.url,
      downloadUrl: workshopPackageReleaseAssets.downloadUrl,
      etag: workshopPackageReleaseAssets.etag,
      environment: workshopPackageReleases.environment,
      version: workshopPackageReleases.version,
      buildPlanEnvelope: workshopPackageReleases.buildPlanEnvelope,
      buildPlanHash: workshopPackageReleases.buildPlanHash,
    }).from(workshopPackageReleaseAssets).innerJoin(
      workshopPackageReleases,
      and(
        eq(
          workshopPackageReleases.releaseId,
          workshopPackageReleaseAssets.releaseId,
        ),
        eq(
          workshopPackageReleases.packageRecordId,
          workshopPackageReleaseAssets.packageRecordId,
        ),
      ),
    ).where(and(
      eq(
        workshopPackageReleaseAssets.packageRecordId,
        context.submission.packageRecordId,
      ),
      eq(workshopPackageReleaseAssets.releaseId, source.releaseId),
      eq(workshopPackageReleaseAssets.assetId, source.assetId.slice('asset_'.length)),
    ));
    if (!releaseAsset) return failure('REVIEW_DATA_INTEGRITY_FAILED');
    let expectedPublicOrigin: string;
    try {
      if (
        releaseAsset.buildPlanHash
          !== hashPersistedReviewEnvelope(releaseAsset.buildPlanEnvelope)
      ) {
        return failure('REVIEW_DATA_INTEGRITY_FAILED');
      }
      const buildPlan = decodePersistedPublicationBuildPlan(
        releaseAsset.buildPlanEnvelope,
        releaseAsset.buildPlanHash,
      ).data;
      if (
        buildPlan.configuration !== 'configured'
        || buildPlan.plannedReleaseId !== releaseAsset.releaseId
        || buildPlan.sourceLineage.packageRecordId
          !== context.submission.packageRecordId
        || buildPlan.environment !== releaseAsset.environment
        || buildPlan.publicStoreIdentity !== releaseAsset.storeIdentity
      ) {
        return failure('REVIEW_DATA_INTEGRITY_FAILED');
      }
      expectedPublicOrigin = buildPlan.publicOrigin;
    } catch {
      return failure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const storageSource = projectInheritedReviewAssetStorageSource({
      expectedPackageRecordId: context.submission.packageRecordId,
      expectedAssetId: assetId,
      expectedPublicOrigin,
      frozen: source,
      persisted: releaseAsset,
    });
    if (storageSource === null) return failure('REVIEW_DATA_INTEGRITY_FAILED');
    return success(Object.freeze({
      submissionId,
      assetId,
      source: storageSource,
    }));
  }

  const assetRecordId = assetId.slice('asset_'.length);
  const [storage] = await transaction.select({
    referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    pathname: workshopPrivateImageObjects.pathname,
    blobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    etag: workshopPrivateImageObjects.etag,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(and(
    eq(workshopSubmissionPrivateImageReferences.submissionId, submissionId),
    eq(workshopSubmissionPrivateImageReferences.assetId, assetRecordId),
    eq(
      workshopSubmissionPrivateImageReferences.packageRecordId,
      context.submission.packageRecordId,
    ),
  ));
  if (!storage || storage.etag === null || storage.packageRecordId === null) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const expectedPathname = buildPrivateImageBlobPathname({
    packageRecordId: context.submission.packageRecordId,
    draftId: context.submission.draftId,
    privateObjectId: source.privateObjectId,
    sha256: source.sha256,
  });
  if (
    storage.privateObjectId !== source.privateObjectId
    || storage.packageRecordId !== context.submission.packageRecordId
    || storage.environment !== source.environment
    || storage.state !== 'active'
    || storage.pathname !== expectedPathname
    || storage.referenceBlobId !== source.blobId
    || storage.blobId !== source.blobId
    || storage.sha256 !== source.sha256
    || storage.mimeType !== source.mimeType
    || storage.normalizerVersion !== source.normalizerVersion
    || storage.width !== source.width
    || storage.height !== source.height
    || storage.byteLength !== source.byteLength
  ) {
    return failure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  return success(Object.freeze({
    submissionId,
    assetId,
    source: Object.freeze({
      kind: source.kind,
      environment: source.environment,
      privateObjectId: source.privateObjectId,
      access: 'private' as const,
      pathname: expectedPathname,
      etag: storage.etag,
      blobId: source.blobId,
      sha256: source.sha256,
      mimeType: source.mimeType,
      byteLength: source.byteLength,
      width: source.width,
      height: source.height,
    }),
  }));
}

export function createDrizzleWorkshopReviewPersistence():
WorkshopReviewPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopReviewPersistence<WorkshopDatabaseTransaction> = {
    listQueue,

    async readSubmission(transaction, submissionId) {
      const context = await readSubmissionContextRows(transaction, submissionId);
      if (!context || context.packageDeletedAt !== null) {
        return failure('SUBMISSION_NOT_FOUND');
      }
      const projected = await projectSubmissionRead(transaction, context);
      return projected
        ? success(projected)
        : failure('REVIEW_DATA_INTEGRITY_FAILED');
    },

    readSubmissionAsset,
    acquireClaim,
    releaseClaim,

    async lockDecisionTarget(transaction, record) {
      const locked = await lockSubmissionContext(
        transaction,
        record.actor,
        record.submissionId,
      );
      if (!locked.ok) return locked;
      if (locked.value.submission.snapshotHash !== record.expectedSnapshotHash) {
        return failure('SUBMISSION_SNAPSHOT_CONFLICT');
      }
      const submission = await projectSubmissionRead(transaction, locked.value);
      if (!submission) return failure('REVIEW_DATA_INTEGRITY_FAILED');
      if (
        submission.decision === null
        && submission.workflowStatus !== 'awaiting_review'
      ) {
        return failure('SUBMISSION_NOT_REVIEWABLE');
      }
      const target: LockedReviewDecisionTarget = Object.freeze({
        ...submission,
        reviewerProfileId: locked.value.reviewerProfileId,
        reviewerEffectiveRole: locked.value.reviewerEffectiveRole,
      });
      return success(target);
    },

    persistDecision,
  };
  return Object.freeze(persistence);
}
