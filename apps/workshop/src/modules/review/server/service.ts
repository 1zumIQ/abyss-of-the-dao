import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { assetIdSchema, reviewFeedbackSchemaV1 } from '@/modules/content/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import {
  acquireReviewClaimCommandSchemaV1,
  approveSubmissionCommandSchemaV1,
  createRejectedRevisionCommandSchemaV1,
  listReviewQueueQuerySchemaV1,
  rejectedRevisionReadModelSchemaV1,
  rejectSubmissionCommandSchemaV1,
  requirePublicationRetryCapability,
  releaseReviewClaimCommandSchemaV1,
  reviewSubmissionDetailReadModelSchemaV1,
  reviewSubmissionIdSchema,
  submissionRejectionReadModelSchemaV1,
  WorkshopReviewError,
  type AcquireReviewClaimCommandV1,
  type ApproveSubmissionCommandV1,
  type CreateRejectedRevisionCommandV1,
  type ListReviewQueueQueryV1,
  type RejectSubmissionCommandV1,
  type RejectedRevisionReadModelV1,
  type ReleaseReviewClaimCommandV1,
  type ReviewDecisionReadModelV1,
  type ReviewDiffDataV1,
  type ReviewQueueReadModelV1,
  type ReviewSubmissionDetailReadModelV1,
  type SubmissionRejectionReadModelV1,
  type WorkshopReviewErrorCode,
} from '@/modules/review/domain';
import { submissionContentDataSchemaV1 } from '@/modules/validation/domain';
import type {
  FrozenWorkshopValidationCatalog,
  WorkshopValidationCatalogPort,
} from '@/modules/validation/server';
import { v7 as uuidV7 } from 'uuid';

import {
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  encodePublicationBuildPlan,
  hashPersistedReviewEnvelope,
} from './canonical';
import {
  isSubmissionCurrentlyPublishable,
  resolveSubmissionPublicationCandidate,
} from './current-publication-policy';
import { createReviewDiff } from './diff-engine';
import { resolveReviewFeedbackLocator } from './feedback-locator';
import type {
  WorkshopApprovalPublicationPlanFactory,
} from './approval-publication';
import type {
  ReviewAssetPreviewPort,
  ReviewAssetPreviewStream,
  ReviewBaselinePort,
  ReviewClaimMutation,
  ReviewPersistenceResult,
  ReviewSubmissionAssetRead,
  ReviewSubmissionRead,
  WorkshopReviewPersistence,
} from './persistence';

const failureMessages: Readonly<Record<WorkshopReviewErrorCode, string>> = {
  SUBMISSION_NOT_FOUND: 'The requested Workshop submission does not exist',
  SUBMISSION_NOT_REVIEWABLE: 'The Workshop submission is not awaiting review',
  SUBMISSION_ALREADY_DECIDED: 'The Workshop submission already has a different decision',
  SUBMISSION_SNAPSHOT_CONFLICT: 'The Workshop submission snapshot is stale',
  REVIEW_FORBIDDEN: 'The Workshop reviewer does not have the required permission',
  REVIEW_CLAIM_CONFLICT: 'The Workshop review claim is owned by another lease',
  REVIEW_DEPENDENCY_INVALID: 'The Workshop submission is no longer publishable',
  REVIEW_FEEDBACK_LOCATOR_INVALID: 'The Workshop review feedback locator is invalid',
  REVIEW_REVISION_CONFLICT: 'The rejected Workshop revision conflicts with current state',
  REVIEW_DATA_INTEGRITY_FAILED: 'Persisted Workshop review data is inconsistent',
  REVIEW_INFRASTRUCTURE_FAILED: 'Workshop review could not complete',
};

function unwrap<Value>(result: ReviewPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new WorkshopReviewError(result.code, failureMessages[result.code]);
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function canReviewPackageType(actor: WorkshopActor, packageType: 'dlc' | 'mod'): boolean {
  try {
    requirePublicationRetryCapability(actor, packageType);
    return true;
  } catch {
    return false;
  }
}

function allowedReviewPackageTypes(actor: WorkshopActor): readonly ('dlc' | 'mod')[] {
  return (['dlc', 'mod'] as const).filter((packageType) => (
    canReviewPackageType(actor, packageType)
  ));
}

function canReviewSubmission(actor: WorkshopActor, submission: ReviewSubmissionRead): boolean {
  return canReviewPackageType(actor, submission.queueItem.packageType);
}

function canReadSubmissionDiff(actor: WorkshopActor, submission: ReviewSubmissionRead): boolean {
  if (actor.status !== 'active') return false;
  return submission.queueItem.packageType === 'mod'
    && submission.queueItem.ownerProfileId === actor.profileId
    || canReviewSubmission(actor, submission);
}

function canReadSubmissionRejection(
  actor: WorkshopActor,
  submission: ReviewSubmissionRead,
): boolean {
  if (actor.status !== 'active') return false;
  return submission.queueItem.packageType === 'mod'
    && submission.queueItem.ownerProfileId === actor.profileId
    || canReviewSubmission(actor, submission);
}

function requireVisibleReviewAccess(
  actor: WorkshopActor,
  submission: ReviewSubmissionRead,
): void {
  if (!canReviewSubmission(actor, submission)) {
    throw new WorkshopReviewError(
      'SUBMISSION_NOT_FOUND',
      failureMessages.SUBMISSION_NOT_FOUND,
    );
  }
}

async function readDiff<Transaction>(
  transaction: Transaction,
  submission: ReviewSubmissionRead,
  baseline: ReviewBaselinePort<Transaction>,
): Promise<ReviewDiffDataV1> {
  let baselineContent = null;
  if (submission.baseReleaseId !== null) {
    const persisted = await baseline.readBaseline(transaction, {
      packageRecordId: submission.queueItem.packageRecordId,
      baseReleaseId: submission.baseReleaseId,
    });
    if (persisted === null) {
      throw new WorkshopReviewError(
        'REVIEW_DATA_INTEGRITY_FAILED',
        failureMessages.REVIEW_DATA_INTEGRITY_FAILED,
      );
    }
    baselineContent = submissionContentDataSchemaV1.parse(persisted);
  }
  return createReviewDiff({ baseline: baselineContent, current: submission.content });
}

function replayMatches(
  existing: ReviewDecisionReadModelV1,
  command: ApproveSubmissionCommandV1 | RejectSubmissionCommandV1,
): boolean {
  if ('note' in command.data) {
    return existing.outcome === 'approved' && existing.note === command.data.note;
  }
  return existing.outcome === 'rejected'
    && existing.reason === command.data.reason
    && canonicalEqual(
      existing.feedback.map(({ message, locator, relatedLocators }) => ({
        message,
        locator,
        relatedLocators,
      })),
      command.data.feedback,
    );
}

export type ReviewDecisionMutation = Readonly<{
  decision: ReviewDecisionReadModelV1;
  changed: boolean;
}>;

export type ReviewAssetPreviewRead = ReviewAssetPreviewStream;

export type WorkshopReviewIdGenerator = () => string;

export type CreateRejectedRevisionDraftPort<Transaction> = (
  transaction: Transaction,
  record: Readonly<{
    actor: WorkshopActor;
    submissionId: string;
    expectedSnapshotHash: string;
    workItemId: string;
    draftId: string;
  }>,
) => Promise<
  | Readonly<{
      ok: true;
      value: Readonly<{
        revisedFromSubmissionId: string;
        packageRecordId: string;
        workItemId: string;
        draftId: string;
        revision: 0;
        createdAt: string;
      }>;
      changed: boolean;
    }>
  | Readonly<{ ok: false; code: string }>
>;

export type WorkshopReviewService<Transaction> = Readonly<{
  listQueue: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: unknown,
  ) => Promise<ReviewQueueReadModelV1>;
  getSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<ReviewSubmissionDetailReadModelV1>;
  getDiff: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<ReviewDiffDataV1>;
  getRejection: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<SubmissionRejectionReadModelV1>;
  acquireClaim: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<ReviewClaimMutation>;
  releaseClaim: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<ReviewClaimMutation>;
  decide: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<ReviewDecisionMutation>;
  approveSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<ReviewDecisionMutation>;
  rejectSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<ReviewDecisionMutation>;
  createRejectedRevision: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<Readonly<{ value: RejectedRevisionReadModelV1; changed: boolean }>>;
  prepareAssetPreview: (
    actor: WorkshopActor,
    transaction: Transaction,
    input: Readonly<{ submissionId: unknown; assetId: unknown }>,
  ) => Promise<ReviewSubmissionAssetRead>;
  openAssetPreview: (
    asset: ReviewSubmissionAssetRead,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<ReviewAssetPreviewRead>;
}>;

export type CreateWorkshopReviewServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopReviewPersistence<Transaction>;
  baseline: ReviewBaselinePort<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  assetPreview: ReviewAssetPreviewPort;
  createRejectedRevisionDraft: CreateRejectedRevisionDraftPort<Transaction>;
  approvalPublicationPlan: WorkshopApprovalPublicationPlanFactory;
  currentRuleset: Readonly<{
    rulesetVersion: string;
    manifestHash: string;
  }>;
  generateId?: WorkshopReviewIdGenerator;
  now?: () => string;
}>;

export function createWorkshopReviewService<Transaction>(
  options: CreateWorkshopReviewServiceOptions<Transaction>,
): WorkshopReviewService<Transaction> {
  const generateId = options.generateId ?? uuidV7;
  const now = options.now ?? (() => new Date().toISOString());

  async function readSubmission(
    transaction: Transaction,
    rawSubmissionId: unknown,
  ): Promise<ReviewSubmissionRead> {
    const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
    return unwrap(await options.persistence.readSubmission(transaction, submissionId));
  }

  async function decide(
    actor: WorkshopActor,
    transaction: Transaction,
    command: ApproveSubmissionCommandV1 | RejectSubmissionCommandV1,
  ): Promise<ReviewDecisionMutation> {
    const target = unwrap(await options.persistence.lockDecisionTarget(transaction, {
      actor,
      submissionId: command.data.submissionId,
      expectedSnapshotHash: command.data.expectedSnapshotHash,
    }));
    if (target.decision !== null) {
      if (!replayMatches(target.decision, command)) {
        throw new WorkshopReviewError(
          'SUBMISSION_ALREADY_DECIDED',
          failureMessages.SUBMISSION_ALREADY_DECIDED,
        );
      }
      return Object.freeze({ decision: target.decision, changed: false });
    }

    const approved = 'note' in command.data;
    let approvalCatalog: FrozenWorkshopValidationCatalog | null = null;
    if (approved) {
      const catalog = await options.catalog.readCurrent(transaction);
      if (
        hashPersistedReviewEnvelope(catalog.envelope) !== catalog.catalogHash
        || !isSubmissionCurrentlyPublishable(target.content, catalog)
      ) {
        throw new WorkshopReviewError(
          'REVIEW_DEPENDENCY_INVALID',
          failureMessages.REVIEW_DEPENDENCY_INVALID,
        );
      }
      approvalCatalog = catalog;
    }

    let feedback: ReturnType<typeof reviewFeedbackSchemaV1.parse>[];
    let details: Parameters<typeof encodeReviewDecisionDetails>[0];
    if ('note' in command.data) {
      feedback = [];
      details = { outcome: 'approved', note: command.data.note };
    } else {
      const locators = command.data.feedback.flatMap((item) => [
        item.locator,
        ...item.relatedLocators,
      ]);
      if (locators.some((locator) => (
        !resolveReviewFeedbackLocator(target.content, locator).ok
      ))) {
        throw new WorkshopReviewError(
          'REVIEW_FEEDBACK_LOCATOR_INVALID',
          failureMessages.REVIEW_FEEDBACK_LOCATOR_INVALID,
        );
      }
      feedback = command.data.feedback.map((input) => reviewFeedbackSchemaV1.parse({
        source: 'review',
        feedbackId: generateId(),
        code: 'review_feedback',
        message: input.message,
        locator: input.locator,
        relatedLocators: input.relatedLocators,
      }));
      details = {
        outcome: 'rejected',
        reason: command.data.reason,
        feedback,
      };
    }
    const encodedDetails = encodeReviewDecisionDetails(details);
    const encodedFeedback = feedback.map((value) => {
      const encoded = encodeReviewFeedback(value);
      return Object.freeze({
        value,
        envelope: encoded.envelope,
        hash: encoded.sha256,
      });
    });
    const decisionId = generateId();
    const auditEventId = generateId();
    const publication = approved && approvalCatalog !== null
      ? (() => {
          const releasePublicationId = generateId();
          const plannedReleaseId = generateId();
          const initialAttemptId = generateId();
          const lineage = target.queueItem;
          const buildPlan = options.approvalPublicationPlan.createPlan({
            plannedReleaseId,
            sourceLineage: {
              releasePublicationId,
              approvalDecisionId: decisionId,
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
              baseReleaseId: target.baseReleaseId,
            },
            approvalCatalog: approvalCatalog.envelope,
            approvalCatalogHash: approvalCatalog.catalogHash,
            frozenAt: now(),
          });
          const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);
          return Object.freeze({
            releasePublicationId,
            initialAttemptId,
            buildPlan,
            buildPlanEnvelope: encodedBuildPlan.envelope,
            buildPlanHash: encodedBuildPlan.sha256,
          });
        })()
      : null;
    const decision = unwrap(await options.persistence.persistDecision(transaction, {
      target,
      decisionId,
      auditEventId,
      publication,
      details,
      detailsEnvelope: encodedDetails.envelope,
      detailsHash: encodedDetails.sha256,
      feedback: encodedFeedback,
    }));
    return Object.freeze({ decision, changed: true });
  }

  async function prepareAssetPreview(
    actor: WorkshopActor,
    transaction: Transaction,
    rawInput: Readonly<{ submissionId: unknown; assetId: unknown }>,
  ): Promise<ReviewSubmissionAssetRead> {
    const submissionId = reviewSubmissionIdSchema.parse(rawInput.submissionId);
    const assetId = assetIdSchema.parse(rawInput.assetId);
    const submission = await readSubmission(transaction, submissionId);
    requireVisibleReviewAccess(actor, submission);
    return unwrap(await options.persistence.readSubmissionAsset(
      transaction,
      submissionId,
      assetId,
    ));
  }

  async function openAssetPreview(
    asset: ReviewSubmissionAssetRead,
    operationOptions?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ReviewAssetPreviewRead> {
    return options.assetPreview.open(asset.source, operationOptions);
  }

  return Object.freeze({
    async listQueue(actor, transaction, rawQuery) {
      const query: ListReviewQueueQueryV1 = listReviewQueueQuerySchemaV1.parse(rawQuery);
      const allowedPackageTypes = allowedReviewPackageTypes(actor);
      if (allowedPackageTypes.length === 0) {
        throw new WorkshopReviewError('REVIEW_FORBIDDEN', failureMessages.REVIEW_FORBIDDEN);
      }
      return unwrap(await options.persistence.listQueue(transaction, {
        ...query.data,
        allowedPackageTypes,
      }));
    },

    async getSubmission(actor, transaction, submissionId) {
      const submission = await readSubmission(transaction, submissionId);
      requireVisibleReviewAccess(actor, submission);
      const currentCatalog = await options.catalog.readCurrent(transaction);
      if (
        hashPersistedReviewEnvelope(currentCatalog.envelope) !== currentCatalog.catalogHash
      ) {
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          failureMessages.REVIEW_DATA_INTEGRITY_FAILED,
        );
      }
      let resolutionEvidence;
      try {
        resolutionEvidence = resolveSubmissionPublicationCandidate(
          submission.content,
          submission.validationSnapshot.trustedCatalog.data,
        );
      } catch {
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          failureMessages.REVIEW_DATA_INTEGRITY_FAILED,
        );
      }
      const report = submission.validationReportEnvelope.data;
      const staleReasons: Array<'ruleset_changed' | 'catalog_changed'> = [];
      if (
        report.rulesetVersion !== options.currentRuleset.rulesetVersion
        || report.rulesetManifestHash !== options.currentRuleset.manifestHash
      ) {
        staleReasons.push('ruleset_changed');
      }
      if (report.catalogHash !== currentCatalog.catalogHash) {
        staleReasons.push('catalog_changed');
      }
      return reviewSubmissionDetailReadModelSchemaV1.parse({
        submission: submission.queueItem,
        content: submission.contentEnvelope,
        validationReport: submission.validationReportEnvelope,
        decision: submission.decision,
        diff: await readDiff(transaction, submission, options.baseline),
        resolutionEvidence,
        validationEvidence: {
          isStale: staleReasons.length > 0,
          staleReasons,
        },
      });
    },

    async getDiff(actor, transaction, submissionId) {
      const submission = await readSubmission(transaction, submissionId);
      if (!canReadSubmissionDiff(actor, submission)) {
        throw new WorkshopReviewError(
          'SUBMISSION_NOT_FOUND',
          failureMessages.SUBMISSION_NOT_FOUND,
        );
      }
      return readDiff(transaction, submission, options.baseline);
    },

    async getRejection(actor, transaction, submissionId) {
      const submission = await readSubmission(transaction, submissionId);
      if (!canReadSubmissionRejection(actor, submission)) {
        throw new WorkshopReviewError(
          'SUBMISSION_NOT_FOUND',
          failureMessages.SUBMISSION_NOT_FOUND,
        );
      }
      const decision = submission.decision;
      if (decision?.outcome !== 'rejected') {
        throw new WorkshopReviewError(
          'SUBMISSION_NOT_REVIEWABLE',
          failureMessages.SUBMISSION_NOT_REVIEWABLE,
        );
      }
      return submissionRejectionReadModelSchemaV1.parse({
        decisionId: decision.decisionId,
        submissionId: decision.submissionId,
        packageRecordId: decision.packageRecordId,
        workItemId: decision.workItemId,
        snapshotId: decision.snapshotId,
        snapshotHash: decision.snapshotHash,
        validationRunId: decision.validationRunId,
        rulesetVersion: decision.rulesetVersion,
        rulesetManifestHash: decision.rulesetManifestHash,
        reportHash: decision.reportHash,
        contentHash: decision.contentHash,
        packageId: decision.packageId,
        version: decision.version,
        reason: decision.reason,
        feedback: decision.feedback,
        decidedAt: decision.decidedAt,
      });
    },

    async acquireClaim(actor, transaction, rawCommand) {
      const command: AcquireReviewClaimCommandV1 =
        acquireReviewClaimCommandSchemaV1.parse(rawCommand);
      return unwrap(await options.persistence.acquireClaim(transaction, {
        actor,
        submissionId: command.data.submissionId,
        expectedSnapshotHash: command.data.expectedSnapshotHash,
        claimId: generateId(),
        auditEventId: generateId(),
      }));
    },

    async releaseClaim(actor, transaction, rawCommand) {
      const command: ReleaseReviewClaimCommandV1 =
        releaseReviewClaimCommandSchemaV1.parse(rawCommand);
      return unwrap(await options.persistence.releaseClaim(transaction, {
        actor,
        submissionId: command.data.submissionId,
        claimId: command.data.claimId,
        claimGeneration: command.data.claimGeneration,
        auditEventId: generateId(),
      }));
    },

    async decide(actor, transaction, rawCommand) {
      const rejected = rejectSubmissionCommandSchemaV1.safeParse(rawCommand);
      if (rejected.success) return decide(actor, transaction, rejected.data);
      return decide(actor, transaction, approveSubmissionCommandSchemaV1.parse(rawCommand));
    },

    async approveSubmission(actor, transaction, rawCommand) {
      return decide(
        actor,
        transaction,
        approveSubmissionCommandSchemaV1.parse(rawCommand),
      );
    },

    async rejectSubmission(actor, transaction, rawCommand) {
      return decide(
        actor,
        transaction,
        rejectSubmissionCommandSchemaV1.parse(rawCommand),
      );
    },

    async createRejectedRevision(actor, transaction, rawCommand) {
      const command: CreateRejectedRevisionCommandV1 =
        createRejectedRevisionCommandSchemaV1.parse(rawCommand);
      const created = await options.createRejectedRevisionDraft(transaction, {
        actor,
        submissionId: command.data.submissionId,
        expectedSnapshotHash: command.data.expectedSnapshotHash,
        workItemId: generateId(),
        draftId: generateId(),
      });
      if (!created.ok) {
        const code = created.code;
        if (code === 'SUBMISSION_NOT_FOUND') {
          throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', failureMessages.SUBMISSION_NOT_FOUND);
        }
        if (code === 'SUBMISSION_SNAPSHOT_CONFLICT') {
          throw new WorkshopReviewError(
            'SUBMISSION_SNAPSHOT_CONFLICT',
            failureMessages.SUBMISSION_SNAPSHOT_CONFLICT,
          );
        }
        if (code === 'REJECTED_REVISION_FORBIDDEN') {
          throw new WorkshopReviewError(
            'SUBMISSION_NOT_FOUND',
            failureMessages.SUBMISSION_NOT_FOUND,
          );
        }
        if (
          code === 'SUBMISSION_NOT_REJECTED'
          || code === 'REJECTED_REVISION_CONFLICT'
          || code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED'
          || code === 'PRIVATE_BLOB_QUOTA_EXCEEDED'
        ) {
          throw new WorkshopReviewError(
            'REVIEW_REVISION_CONFLICT',
            failureMessages.REVIEW_REVISION_CONFLICT,
          );
        }
        throw new WorkshopReviewError(
          code === 'SUBMISSION_DATA_INVALID'
            ? 'REVIEW_DATA_INTEGRITY_FAILED'
            : 'REVIEW_INFRASTRUCTURE_FAILED',
          code === 'SUBMISSION_DATA_INVALID'
            ? failureMessages.REVIEW_DATA_INTEGRITY_FAILED
            : failureMessages.REVIEW_INFRASTRUCTURE_FAILED,
        );
      }
      const source = await readSubmission(transaction, command.data.submissionId);
      if (source.decision?.outcome !== 'rejected') {
        throw new WorkshopReviewError(
          'REVIEW_DATA_INTEGRITY_FAILED',
          failureMessages.REVIEW_DATA_INTEGRITY_FAILED,
        );
      }
      return Object.freeze({
        value: rejectedRevisionReadModelSchemaV1.parse({
          ...created.value,
          reason: source.decision.reason,
          feedback: source.decision.feedback,
        }),
        changed: created.changed,
      });
    },

    prepareAssetPreview,
    openAssetPreview,
  });
}
