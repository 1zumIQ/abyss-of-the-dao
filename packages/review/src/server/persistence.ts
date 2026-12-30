import 'server-only';

import type { FrozenRecordIdentity } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type {
  WorkshopActor,
  WorkshopProfileStatus,
  WorkshopPublisherReferenceV1,
  WorkshopRole,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  ListReviewDecisionsQueryV1,
  ListReviewQueueQueryV1,
  ReviewDecisionDetailsDataV1,
  ReviewDecisionsReadModelV1,
  ReviewDecisionReadModelV1,
  ReviewQueueReadModelV1,
  ReviewQueueItemV1,
  WorkshopReviewErrorCode,
} from '@daoyuan/review/domain';
import type {
  StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import type {
  ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import type {
  StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import type { ReleaseDiffBaseline } from '@daoyuan/validation/server/release-baseline';
import type { FrozenPublicationPlan } from '@daoyuan/publication/domain/build-plan';
import type { PublicationPublicStoreIdentity } from '@daoyuan/publication/domain/shared';
import type { ApprovalCardManifestRecord } from '@daoyuan/publication/server/approval-catalog';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import type { NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';

type ReviewPersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopReviewErrorCode;
  cause?: unknown;
}>;

type ReviewPersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type ReviewPersistenceResult<Value> =
  | ReviewPersistenceSuccess<Value>
  | ReviewPersistenceFailure;

/**
 * The visibility facts of one submission, without its content or decision.
 * A full submission read satisfies it.
 */
export type ReviewSubmissionAccessRead = Readonly<{
  queueItem: Readonly<Pick<
    ReviewQueueItemV1,
    'submissionId' | 'snapshotHash' | 'packageType' | 'ownerProfileId'
  >>;
}>;

export type ReviewSubmissionRead = Readonly<{
  queueItem: ReviewQueueItemV1;
  /** The MOD owner by publisher ID, name and @username; null for official DLC. */
  owner: WorkshopPublisherReferenceV1 | null;
  baseReleaseId: string | null;
  workflowStatus: string;
  contentEnvelope: Readonly<{ schemaVersion: 4; data: StoredSubmissionContentData }>;
  content: StoredSubmissionContentData;
  /**
   * The frozen content row as stored, with its recorded identity. A record
   * whose Regex/script bodies moved to resources keeps the identity of its
   * original value; full readers that fetch those resources verify it with
   * `verifyLegacyEntryContentRecord`.
   */
  storedContent: FrozenRecordIdentity & Readonly<{
    envelope: unknown;
    /** The bytes used here, including markers, which can differ from the recorded original. */
    storedSha256: string;
  }>;
  validationSnapshot: StoredValidationSnapshotData;
  validationReportEnvelope: Readonly<{
    schemaVersion: 1;
    data: ValidationExecutionReportDataV1 & Readonly<{
      status: 'completed';
      summary: Readonly<{ gate: 'passed' }>;
    }>;
  }>;
  decision: ReviewDecisionReadModelV1 | null;
}>;

/**
 * A visible submission's verified frozen content and the release its version workflow builds on,
 * without its snapshot, report or decision.
 */
export type ReviewSubmissionContentRead = Readonly<{
  queueItem: Readonly<Pick<ReviewQueueItemV1, 'submissionId' | 'packageRecordId'>>;
  baseReleaseId: ReviewSubmissionRead['baseReleaseId'];
  contentEnvelope: ReviewSubmissionRead['contentEnvelope'];
  content: ReviewSubmissionRead['content'];
  storedContent: ReviewSubmissionRead['storedContent'];
}>;

export type LockedReviewDecisionTarget = ReviewSubmissionRead & Readonly<{
  reviewerProfileId: string;
  reviewerEffectiveRole: WorkshopRole;
  modOwnerProfileStatus: WorkshopProfileStatus | null;
}>;

export type LockReviewDecisionRecord = Readonly<{
  actor: WorkshopActor;
  submissionId: string;
  expectedSnapshotHash: string;
}>;

export type PersistReviewDecisionRecord = Readonly<{
  target: LockedReviewDecisionTarget;
  decisionId: string;
  auditEventId: string;
  publication: Readonly<{
    releasePublicationId: string;
    initialAttemptId: string;
    buildPlan: FrozenPublicationPlan;
    buildPlanEnvelope: unknown;
    buildPlanHash: string;
    /** The CardManifests the plan's approval catalog names, stored with the publication. */
    approvalCardManifests: readonly ApprovalCardManifestRecord[];
  }> | null;
  details: ReviewDecisionDetailsDataV1;
  detailsEnvelope: unknown;
  detailsHash: string;
}>;

export type ReviewAssetStorageSource = Readonly<{
  environment: PackageReleaseEnvironment;
  blobId: string;
  sha256: string;
  mimeType: NormalizedPrivateImageMetadataV1['mimeType'];
  byteLength: number;
  width: number;
  height: number;
}> & (
  | Readonly<{
      kind: 'draft_private';
      privateObjectId: string;
      access: 'private';
      pathname: ServerOwnedBlobPathname;
      etag: string;
    }>
  | Readonly<{
      kind: 'release_asset';
      releaseId: string;
      assetId: string;
      access: 'public';
      storeIdentity: PublicationPublicStoreIdentity;
      pathname: ServerOwnedBlobPathname;
      url: string;
      downloadUrl: string;
      etag: string;
    }>
);

export type ReviewSubmissionAssetRead = Readonly<{
  submissionId: string;
  assetId: string;
  source: ReviewAssetStorageSource;
}>;
export type ReviewBaselinePort<Transaction> = Readonly<{
  /** Returns decoded content after persisted snapshot hash and lineage checks. */
  readBaseline: (
    transaction: Transaction,
    address: Readonly<{ packageRecordId: string; baseReleaseId: string }>,
  ) => Promise<ReleaseDiffBaseline | null>;
}>;

type ReviewAssetPreviewStream = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: Readonly<{
    size: number;
    contentType: NormalizedPrivateImageMetadataV1['mimeType'];
  }>;
}>;

/** Storage adapter only; authorization and immutable source binding stay in review. */
export type ReviewAssetPreviewPort = Readonly<{
  open: (
    source: ReviewAssetStorageSource,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<ReviewAssetPreviewStream>;
}>;

export interface WorkshopReviewReadPersistence<Transaction> {
  /**
   * One oldest-first page of a triage lane with every lane's count. Checks are stale when the
   * submission was validated under another rule set or trusted catalog than the current ones.
   */
  listQueue(
    transaction: Transaction,
    query: ListReviewQueueQueryV1['data'] & Readonly<{
      allowedPackageTypes: readonly WorkshopPackageType[];
      currentRulesetVersion: string;
      currentCatalogHash: string;
    }>,
  ): Promise<ReviewPersistenceResult<ReviewQueueReadModelV1>>;
  /** The decisions of the Decided window on live packages, newest first. */
  listDecisions(
    transaction: Transaction,
    query: ListReviewDecisionsQueryV1['data'] & Readonly<{
      allowedPackageTypes: readonly WorkshopPackageType[];
    }>,
  ): Promise<ReviewPersistenceResult<ReviewDecisionsReadModelV1>>;
  readSubmission(
    transaction: Transaction,
    submissionId: string,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionRead>>;
  /** Finds the same live submission as `readSubmission`, without reading or verifying its content. */
  readSubmissionAccess(
    transaction: Transaction,
    submissionId: string,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionAccessRead>>;
  /**
   * The three source reads each read and verify one source of a submission the
   * caller found visible in this transaction (`readSubmissionAccess` and
   * `requireVisibleReviewAccess`). None reads the validation snapshot body,
   * another source's envelope or a publication plan.
   *
   * This one serves the frozen content.
   */
  readSubmissionContent(
    transaction: Transaction,
    submission: ReviewSubmissionAccessRead,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionContentRead>>;
  /** Serves the validation report, as `readSubmissionContent` serves the content. */
  readSubmissionValidationReport(
    transaction: Transaction,
    submission: ReviewSubmissionAccessRead,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionRead['validationReportEnvelope']>>;
  /** Serves the decision, as `readSubmissionContent` serves the content. */
  readSubmissionDecision(
    transaction: Transaction,
    submission: ReviewSubmissionAccessRead,
  ): Promise<ReviewPersistenceResult<ReviewDecisionReadModelV1 | null>>;
}

export interface WorkshopReviewAssetPersistence<Transaction> {
  /**
   * Resolves one image of a submission the caller found visible in the same
   * transaction. Reads only that image's frozen entry and the rows that locate
   * its bytes, never the submission's content, snapshot or report.
   */
  readSubmissionAsset(
    transaction: Transaction,
    submission: ReviewSubmissionAccessRead,
    assetId: string,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionAssetRead>>;
}

export interface WorkshopReviewDecisionPersistence<Transaction> {
  lockDecisionTarget(
    transaction: Transaction,
    record: LockReviewDecisionRecord,
  ): Promise<ReviewPersistenceResult<LockedReviewDecisionTarget>>;
  persistDecision(
    transaction: Transaction,
    record: PersistReviewDecisionRecord,
  ): Promise<ReviewPersistenceResult<ReviewDecisionReadModelV1>>;
}
