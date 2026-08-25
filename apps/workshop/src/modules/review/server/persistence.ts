import 'server-only';

import type {
  ContentDiffBaselineAddress,
  ContentDiffBaselinePort,
} from '@/modules/content-diff/server';
import type { ReviewFeedbackV1 } from '@/modules/content/domain';
import type { WorkshopActor, WorkshopRole } from '@/modules/identity/domain';
import type {
  ListReviewQueueQueryV1,
  ReviewClaimReadModelV1,
  ReviewDecisionDetailsDataV1,
  ReviewDecisionReadModelV1,
  ReviewQueueReadModelV1,
  ReviewQueueItemV1,
  WorkshopReviewErrorCode,
} from '@/modules/review/domain';
import type {
  SubmissionContentDataV1,
  ValidationExecutionReportDataV1,
  ValidationSnapshotDataV1,
} from '@/modules/validation/domain';
import type { FrozenPublicationPlanV1 } from '@/modules/publication/domain';
import type { ServerOwnedBlobPathname } from '@/platform/blob';

export type ReviewPersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopReviewErrorCode;
}>;

export type ReviewPersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type ReviewPersistenceResult<Value> =
  | ReviewPersistenceSuccess<Value>
  | ReviewPersistenceFailure;

export type ReviewSubmissionRead = Readonly<{
  queueItem: ReviewQueueItemV1;
  baseReleaseId: string | null;
  workflowStatus: string;
  contentEnvelope: Readonly<{ schemaVersion: 1; data: SubmissionContentDataV1 }>;
  content: SubmissionContentDataV1;
  validationSnapshot: ValidationSnapshotDataV1;
  validationReportEnvelope: Readonly<{
    schemaVersion: 1;
    data: ValidationExecutionReportDataV1 & Readonly<{
      status: 'completed';
      summary: Readonly<{ gate: 'passed' }>;
    }>;
  }>;
  decision: ReviewDecisionReadModelV1 | null;
}>;

export type LockedReviewDecisionTarget = ReviewSubmissionRead & Readonly<{
  reviewerProfileId: string;
  reviewerEffectiveRole: WorkshopRole;
}>;

export type AcquireReviewClaimRecord = Readonly<{
  actor: WorkshopActor;
  submissionId: string;
  expectedSnapshotHash: string;
  claimId: string;
  auditEventId: string;
}>;

export type ReleaseReviewClaimRecord = Readonly<{
  actor: WorkshopActor;
  submissionId: string;
  claimId: string;
  claimGeneration: number;
  auditEventId: string;
}>;

export type ReviewClaimMutation = Readonly<{
  submissionId: string;
  advisoryClaim: ReviewClaimReadModelV1 | null;
  changed: boolean;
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
    buildPlan: FrozenPublicationPlanV1;
    buildPlanEnvelope: unknown;
    buildPlanHash: string;
  }> | null;
  details: ReviewDecisionDetailsDataV1;
  detailsEnvelope: unknown;
  detailsHash: string;
  feedback: readonly Readonly<{
    value: ReviewFeedbackV1;
    envelope: unknown;
    hash: string;
  }>[];
}>;

export type ReviewAssetStorageSource = Readonly<{
  environment: 'preview' | 'production';
  blobId: string;
  sha256: string;
  mimeType: 'image/webp';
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
      kind: 'inherited_release';
      releaseId: string;
      assetId: string;
      access: 'public';
      storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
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

export type ReviewBaselineAddress = ContentDiffBaselineAddress;
export type ReviewBaselinePort<Transaction> = ContentDiffBaselinePort<Transaction>;

export type ReviewAssetPreviewStream = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: Readonly<{
    size: number;
    contentType: 'image/webp';
  }>;
}>;

/** Storage adapter only; authorization and immutable source binding stay in review. */
export type ReviewAssetPreviewPort = Readonly<{
  open: (
    source: ReviewAssetStorageSource,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<ReviewAssetPreviewStream>;
}>;

export interface WorkshopReviewPersistence<Transaction> {
  listQueue(
    transaction: Transaction,
    query: ListReviewQueueQueryV1['data'] & Readonly<{
      allowedPackageTypes: readonly ('dlc' | 'mod')[];
    }>,
  ): Promise<ReviewPersistenceResult<ReviewQueueReadModelV1>>;
  readSubmission(
    transaction: Transaction,
    submissionId: string,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionRead>>;
  readSubmissionAsset(
    transaction: Transaction,
    submissionId: string,
    assetId: string,
  ): Promise<ReviewPersistenceResult<ReviewSubmissionAssetRead>>;
  acquireClaim(
    transaction: Transaction,
    record: AcquireReviewClaimRecord,
  ): Promise<ReviewPersistenceResult<ReviewClaimMutation>>;
  releaseClaim(
    transaction: Transaction,
    record: ReleaseReviewClaimRecord,
  ): Promise<ReviewPersistenceResult<ReviewClaimMutation>>;
  lockDecisionTarget(
    transaction: Transaction,
    record: LockReviewDecisionRecord,
  ): Promise<ReviewPersistenceResult<LockedReviewDecisionTarget>>;
  persistDecision(
    transaction: Transaction,
    record: PersistReviewDecisionRecord,
  ): Promise<ReviewPersistenceResult<ReviewDecisionReadModelV1>>;
}
