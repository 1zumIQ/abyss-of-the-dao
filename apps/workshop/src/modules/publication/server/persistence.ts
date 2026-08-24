import 'server-only';

import type { NormalizedPrivateImageMetadataV1 } from '@/modules/assets/domain';
import type { TrustedCatalogSnapshotDataV1 } from '@/modules/resolution/domain';
import type { SubmissionContentDataV1 } from '@/modules/validation/domain';
import type { ServerOwnedBlobPathname } from '@/platform/blob';

import type {
  BlobCleanupBatchDataV1,
  BlobCleanupItemDataV1,
  FrozenPublicationPlanV1,
  PackageReleaseAuthoringSnapshotDataV1,
  PackageReleasePrivateDataV1,
  PublicationAttemptDataV1,
  PublicationBuildDataV1,
  PublicationExecutionFenceV1,
  PublicationExecutionLeaseDataV1,
  PublicationFailureV1,
  PublicationObjectDescriptor,
  PublicationObjectDestination,
  PublicationObjectLedger,
  ReleasePublicationStatus,
  VerifiedPublicationObjectLedger,
  WorkshopPublicationOperationsData,
  WorkshopPublicationOperationsQuery,
} from '@/modules/publication/domain';

export type PublicationFence = PublicationExecutionFenceV1;
export type PublicationLease = PublicationExecutionLeaseDataV1;

export type PublicationPersistenceFailureCode =
  | 'not_found'
  | 'fence_lost'
  | 'state_conflict'
  | 'data_integrity'
  | 'object_conflict'
  | 'infrastructure';

export type PublicationPersistenceResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: PublicationPersistenceFailureCode }>;

export type PublicationDispatchPreparation =
  | Readonly<{
      status: 'ready';
      releasePublicationId: string;
      attemptId: string;
    }>
  | Readonly<{ status: 'terminal' }>;

export type PublicationStatusRead = Readonly<{
  releasePublicationId: string;
  packageId: string;
  version: string;
  status: ReleasePublicationStatus;
  executable: boolean;
  retryAvailableAt: string | null;
  releaseId: string | null;
  attemptCount: number;
  attempts: readonly PublicationAttemptDataV1[];
  createdAt: string;
  updatedAt: string;
}>;

export type PublicationOperationsReadQuery = Readonly<{
  allowedPackageTypes: readonly ('dlc' | 'mod')[];
  query: WorkshopPublicationOperationsQuery;
}>;

export type PublicationOperationsRead = WorkshopPublicationOperationsData;

export type RegisterManualPublicationRetryResult = Readonly<{
  changed: boolean;
  preparation: PublicationDispatchPreparation;
}>;

export type RegisterManualPublicationRetryRecord = Readonly<{
  releasePublicationId: string;
  attemptId: string;
  initiatedByProfileId: string;
}>;

export type ClaimPublicationAttemptRecord = Readonly<{
  releasePublicationId: string;
  attemptId: string;
  workflowRunId: string;
}>;

export type ClaimPublicationAttemptResult =
  | Readonly<{ status: 'acquired'; lease: PublicationLease }>
  | Readonly<{
      status: 'terminal';
      publicationStatus: 'succeeded' | 'terminated';
    }>;

export type PublicationResolvedAssetSource = Readonly<{
  assetId: string;
  sourceKind: 'draft_private' | 'inherited_release';
  environment: 'preview' | 'production';
  access: 'private' | 'public';
  pathname: ServerOwnedBlobPathname;
  etag: string;
  metadata: NormalizedPrivateImageMetadataV1;
}>;

/**
 * A persisted envelope whose canonical identity was checked against the
 * original wire before its normalized domain value was decoded.
 *
 * Keep the wire and its stored identity together: normalized values are for
 * business decisions, while immutable publication lineage must retain the
 * exact verified wire (including same-version additive fields).
 */
export type VerifiedPublicationEnvelope<Data> = Readonly<{
  data: Data;
  envelope: unknown;
  hash: string;
}>;

export type VerifiedSizedPublicationEnvelope<Data> = Readonly<
  VerifiedPublicationEnvelope<Data> & {
    payloadBytes: number;
  }
>;

type PublicationFrozenInputsRead = Readonly<{
  buildPlan: VerifiedPublicationEnvelope<FrozenPublicationPlanV1>;
  submissionContent: VerifiedSizedPublicationEnvelope<SubmissionContentDataV1>;
  trustedCatalog: TrustedCatalogSnapshotDataV1;
}>;

/** Frozen DB data required to seal the complete object inventory. */
export type PublicationPlanningRead = Readonly<PublicationFrozenInputsRead & {
  assets: readonly PublicationResolvedAssetSource[];
}>;

export type PublicationPlannedObjectInput = Readonly<{
  objectId: string;
  ordinal: number;
  pathname: ServerOwnedBlobPathname;
  object: PublicationObjectDescriptor;
}>;

export type PublicationAssetTask = Readonly<{
  ledger: PublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'asset' }>;
  }>;
  source: PublicationResolvedAssetSource;
}>;

export type PublicationAssetWorkInventory = Readonly<{
  assetObjectCount: number;
  objectIds: readonly string[];
}>;

export type PublicationObjectWriteRecord = Readonly<{
  fence: PublicationFence;
  objectId: string;
  destination: PublicationObjectDestination;
  writtenAt: string;
}>;

export type PublicationObjectVerificationRecord = Readonly<{
  fence: PublicationFence;
  objectId: string;
  destination: PublicationObjectDestination;
  verifiedAt: string;
}>;

export type SealPublicationBuildRecord = Readonly<{
  fence: PublicationFence;
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
  objectInventoryHash: string;
  objects: readonly PublicationPlannedObjectInput[];
}>;

export type SealedPublicationBuildResult = Readonly<{
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
  artifact: PublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'artifact' }>;
  }>;
  assets: readonly (PublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'asset' }>;
  }>)[];
}>;

export type PublicationBuildState = SealedPublicationBuildResult | null;

export type PublicationFinalizationRead = Readonly<{
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
  submissionContent: VerifiedSizedPublicationEnvelope<SubmissionContentDataV1>;
  artifact: VerifiedPublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'artifact' }> & Readonly<{
      sha256: string;
      byteLength: number;
    }>;
  }>;
  assets: readonly (VerifiedPublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'asset' }>;
  }>)[];
  /** package target ID -> immutable packageRecordId; components are absent. */
  relationPackageRecords: Readonly<Record<string, string>>;
}>;

export type PublicationFinalizationLock = Readonly<{
  publishedAt: string;
}>;

export type PublicationCurrentEligibilityLock = Readonly<{
  state: 'eligible';
}>;

export type MaterializeReleaseRecord = Readonly<{
  fence: PublicationFence;
  release: PackageReleasePrivateDataV1;
}>;

export type MaterializeReleaseResult = Readonly<{
  releaseId: string;
  changed: boolean;
}>;

/**
 * Internal post-Registry-CAS ledger repair boundary.
 *
 * Once the public Registry pointer commits, the immutable PackageRelease must
 * be materialized even when the execution lease expires before Neon catches
 * up. Callers must prove the exact frozen publication/attempt/build binding;
 * this operation deliberately does not complete any workflow state.
 */
/** Completes the mutable success state after an exact release exists. */
export type CompletePublicationFinalizationRecord = MaterializeReleaseRecord;
export type CompletePublicationFinalizationResult = MaterializeReleaseResult;

export type RecordPublicationFailureRecord = Readonly<{
  releasePublicationId: string;
  attemptId: string;
  generation: number | null;
  workflowRunId: string | null;
  failure: PublicationFailureV1;
  failedAt: string;
}>;

/** Database correctness boundary; every execution mutation is fenced. */
export interface WorkshopPublicationPersistence<Transaction> {
  /** Returns PostgreSQL's current statement timestamp as canonical ISO-8601. */
  readStatementTimestamp(transaction: Transaction): Promise<string>;
  readStatus(
    transaction: Transaction,
    releasePublicationId: string,
  ): Promise<PublicationPersistenceResult<PublicationStatusRead>>;
  listOperations(
    transaction: Transaction,
    query: PublicationOperationsReadQuery,
  ): Promise<PublicationPersistenceResult<PublicationOperationsRead>>;
  prepareWorkflowDispatch(
    transaction: Transaction,
    releasePublicationId: string,
  ): Promise<PublicationPersistenceResult<PublicationDispatchPreparation>>;
  registerManualRetry(
    transaction: Transaction,
    record: RegisterManualPublicationRetryRecord,
  ): Promise<PublicationPersistenceResult<RegisterManualPublicationRetryResult>>;
  recordStartFailure(
    transaction: Transaction,
    record: Omit<RecordPublicationFailureRecord, 'generation' | 'workflowRunId'>,
  ): Promise<PublicationPersistenceResult<Readonly<{ changed: boolean }>>>;
  recordWorkflowStarted(
    transaction: Transaction,
    record: Readonly<{
      releasePublicationId: string;
      attemptId: string;
      workflowRunId: string;
      recordedAt: string;
    }>,
  ): Promise<PublicationPersistenceResult<Readonly<{ changed: boolean }>>>;
  claimAttempt(
    transaction: Transaction,
    record: ClaimPublicationAttemptRecord,
  ): Promise<PublicationPersistenceResult<ClaimPublicationAttemptResult>>;
  renewLease(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationLease>>;
  readPlanning(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationPlanningRead>>;
  /** Returns the immutable build when it has already been sealed. */
  readSealedBuild(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationBuildState>>;
  sealBuild(
    transaction: Transaction,
    record: SealPublicationBuildRecord,
  ): Promise<PublicationPersistenceResult<SealedPublicationBuildResult>>;
  listUnverifiedAssetObjectIds(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationAssetWorkInventory>>;
  listAssetTasks(
    transaction: Transaction,
    fence: PublicationFence,
    objectIds?: readonly string[],
  ): Promise<PublicationPersistenceResult<readonly PublicationAssetTask[]>>;
  recordObjectWritten(
    transaction: Transaction,
    record: PublicationObjectWriteRecord,
  ): Promise<PublicationPersistenceResult<PublicationObjectLedger>>;
  recordObjectVerified(
    transaction: Transaction,
    record: PublicationObjectVerificationRecord,
  ): Promise<PublicationPersistenceResult<PublicationObjectLedger>>;
  readFinalization(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationFinalizationRead>>;
  /**
   * Rechecks mutable publication facts under the global
   * profile -> packages -> releases lock order.
   *
   * This is a pre-publication gate. It must run while preparing a Registry
   * request and again in the transaction that seals its snapshot ready, but
   * never after the external current-pointer CAS has committed.
   */
  lockCurrentEligibility(
    transaction: Transaction,
    fence: PublicationFence,
    read: PublicationFinalizationRead,
  ): Promise<PublicationPersistenceResult<PublicationCurrentEligibilityLock>>;
  /**
   * Locks source and dependency packages before renewing the publication
   * fence, preserving the global package -> publication -> attempt order.
   */
  lockFinalization(
    transaction: Transaction,
    fence: PublicationFence,
    read: PublicationFinalizationRead,
  ): Promise<PublicationPersistenceResult<PublicationFinalizationLock>>;
  /** Internal: call only after the exact public Registry CAS has committed. */
  materializeRelease(
    transaction: Transaction,
    record: MaterializeReleaseRecord,
  ): Promise<PublicationPersistenceResult<MaterializeReleaseResult>>;
  completeFinalization(
    transaction: Transaction,
    record: CompletePublicationFinalizationRecord,
  ): Promise<PublicationPersistenceResult<CompletePublicationFinalizationResult>>;
  recordFailure(
    transaction: Transaction,
    record: RecordPublicationFailureRecord,
  ): Promise<PublicationPersistenceResult<Readonly<{ changed: boolean }>>>;
}

export type WorkshopPublicationTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

/** Single PackageRelease projection boundary shared by review and validation. */
export interface WorkshopPackageReleaseReadPort<Transaction> {
  loadTrustedPackages(transaction: Transaction): Promise<readonly unknown[]>;
  readAuthoringSnapshot(
    transaction: Transaction,
    address: Readonly<{ packageRecordId: string; releaseId: string }>,
  ): Promise<PackageReleaseAuthoringSnapshotDataV1 | null>;
}

export type PublicationCleanupHandoffRecord = Readonly<{
  packageRecordId: string;
  cleanupBatchId: string;
  requestedAt: string;
}>;

export type PublicationCleanupHandoffResult = Readonly<{
  cleanupBatchId: string | null;
  sourcePublicationIds: readonly string[];
  itemCount: number;
  workflowRunCount: number;
  changed: boolean;
}>;

export interface WorkshopPublicationCleanupHandoffPort<Transaction> {
  handoffUnpublishedPackageCleanup(
    transaction: Transaction,
    record: PublicationCleanupHandoffRecord,
  ): Promise<PublicationPersistenceResult<PublicationCleanupHandoffResult>>;
}

export type ClaimPublicationCleanupResult =
  | Readonly<{ status: 'waiting' | 'terminal'; batch: BlobCleanupBatchDataV1 }>
  | Readonly<{ status: 'acquired'; batch: BlobCleanupBatchDataV1 }>;

export interface WorkshopPublicationCleanupPersistence<Transaction> {
  claimBatch(
    transaction: Transaction,
    record: Readonly<{
      cleanupBatchId: string;
      claimedAt: string;
      staleBefore: string;
    }>,
  ): Promise<PublicationPersistenceResult<ClaimPublicationCleanupResult>>;
  listItems(
    transaction: Transaction,
    cleanupBatchId: string,
  ): Promise<PublicationPersistenceResult<readonly BlobCleanupItemDataV1[]>>;
  freezeItemDestination(
    transaction: Transaction,
    record: Readonly<{
      cleanupBatchId: string;
      cleanupItemId: string;
      destination: PublicationObjectDestination;
      updatedAt: string;
    }>,
  ): Promise<PublicationPersistenceResult<BlobCleanupItemDataV1>>;
  recordItemDeleted(
    transaction: Transaction,
    record: Readonly<{
      cleanupBatchId: string;
      cleanupItemId: string;
      deletedAt: string;
    }>,
  ): Promise<PublicationPersistenceResult<BlobCleanupItemDataV1>>;
  recordItemFailure(
    transaction: Transaction,
    record: Readonly<{
      cleanupBatchId: string;
      cleanupItemId: string;
      failure: PublicationFailureV1;
      failedAt: string;
      nextAttemptAt: string;
    }>,
  ): Promise<PublicationPersistenceResult<BlobCleanupItemDataV1>>;
  completeBatch(
    transaction: Transaction,
    record: Readonly<{ cleanupBatchId: string; completedAt: string }>,
  ): Promise<PublicationPersistenceResult<BlobCleanupBatchDataV1>>;
}
