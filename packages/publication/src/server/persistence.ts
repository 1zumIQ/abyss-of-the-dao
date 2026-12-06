import 'server-only';

import type { WorkshopTransactionRunner } from '@daoyuan/database/workshop/contract';
import type { NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

import type {
  FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import type {
  PublicationBuildData,
  PublicationObjectDescriptor,
  PublicationObjectDestination,
  PublicationObjectLedger,
  VerifiedPublicationObjectLedger,
} from '@daoyuan/publication/domain';
import type {
  PublicationAttemptDataV1,
  PublicationExecutionFenceV1,
} from '@daoyuan/publication/domain/attempt';
import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import type {
  ReleasePublicationStatus,
} from '@daoyuan/publication/domain/release-publication';
import type {
  WorkshopPublicationOperationsData,
  WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';

export type PublicationFence = PublicationExecutionFenceV1;

export type PublicationPersistenceFailureCode =
  | 'not_found'
  | 'fence_lost'
  | 'state_conflict'
  | 'data_integrity'
  | 'object_conflict'
  | 'infrastructure';

export type PublicationPersistenceResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: PublicationPersistenceFailureCode; cause?: unknown }>;

export type PublicationStatusRead = Readonly<{
  releasePublicationId: string;
  packageId: string;
  version: string;
  status: ReleasePublicationStatus;
  canRetry: boolean;
  releaseId: string | null;
  attemptCount: number;
  attempts: readonly PublicationAttemptDataV1[];
  createdAt: string;
  updatedAt: string;
}>;

export type PublicationOperationsReadQuery = Readonly<{
  allowedPackageTypes: readonly WorkshopPackageType[];
  query: WorkshopPublicationOperationsQuery;
}>;

export type PublicationOperationsRead = WorkshopPublicationOperationsData;

export type RegisterManualPublicationRetryResult = Readonly<{
  changed: boolean;
}>;

export type ClaimPublicationAttemptResult =
  | Readonly<{ status: 'acquired' }>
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
  buildPlan: VerifiedPublicationEnvelope<FrozenPublicationPlan>;
  submissionContent: VerifiedSizedPublicationEnvelope<StoredSubmissionContentData>;
  trustedCatalog: TrustedCatalogSnapshotDataV2;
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

export type PublicationObjectPublicationRecord = Readonly<{
  fence: PublicationFence;
  objectId: string;
  destination: PublicationObjectDestination;
}>;

export type SealPublicationBuildRecord = Readonly<{
  fence: PublicationFence;
  build: VerifiedPublicationEnvelope<PublicationBuildData>;
  objectInventoryHash: string;
  objects: readonly PublicationPlannedObjectInput[];
}>;

export type SealedPublicationBuildResult = Readonly<{
  build: VerifiedPublicationEnvelope<PublicationBuildData>;
  artifact: PublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'artifact' }>;
  }>;
  assets: readonly (PublicationObjectLedger & Readonly<{
    object: Extract<PublicationObjectDescriptor, { kind: 'asset' }>;
  }>)[];
}>;

export type PublicationBuildState = SealedPublicationBuildResult | null;

export type PublicationFinalizationRead = Readonly<{
  build: VerifiedPublicationEnvelope<PublicationBuildData>;
  submissionContent: VerifiedSizedPublicationEnvelope<StoredSubmissionContentData>;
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

/**
 * Build facts that locked rechecks and eligibility need; never the envelope or
 * the frozen catalog. Only a readFinalization of the same invocation (or its
 * checkpoint) produces them.
 */
export type PublicationBuildFacts = Readonly<{
  hash: string;
  data: Readonly<Pick<PublicationBuildData,
    | 'buildId'
    | 'buildPlanHash'
    | 'objectInventoryHash'
    | 'artifactObjectId'
    | 'assetObjectIds'
    | 'artifact'
  > & {
    buildPlan: Readonly<{
      data: Pick<PublicationBuildData['buildPlan']['data'], 'plannedReleaseId' | 'sourceLineage'>;
    }>;
    signedManifest: Readonly<{
      manifest: Readonly<{
        payload: Pick<
          PublicationBuildData['signedManifest']['manifest']['payload'],
          'package' | 'dependencies' | 'conflicts'
        >;
      }>;
    }>;
  }>;
}>;

export type PublicationFinalizationFacts = Readonly<{
  build: PublicationBuildFacts;
  relationPackageRecords: PublicationFinalizationRead['relationPackageRecords'];
}>;

/** What publicationFinalizationIdentity hashes. */
export type PublicationFinalizationIdentityFacts = Readonly<{
  build: Readonly<{ hash: string }>;
  submissionContent: Readonly<{ hash: string; payloadBytes: number }>;
  artifact: PublicationFinalizationRead['artifact'];
  assets: PublicationFinalizationRead['assets'];
  relationPackageRecords: PublicationFinalizationRead['relationPackageRecords'];
}>;

/**
 * In-memory only: the immutable identity a projection read, plus the facts its
 * rechecks need. It never holds a frozen payload, so it can cross awaits.
 */
export type PublicationFinalizationCheckpoint = PublicationFinalizationFacts
  & Readonly<{ identity: string }>;

export type PublicationFinalizationLock = Readonly<{
  publishedAt: string;
}>;

export type PublicationCurrentEligibilityLock = Readonly<{
  state: 'eligible';
}>;

/**
 * `finalization` is the readFinalization result of the same transaction (it
 * holds the package/publication/build locks). Immutable identities are
 * rechecked under lock; the PackageRelease is projected from it here.
 */
export type MaterializeReleaseRecord = Readonly<{
  fence: PublicationFence;
  finalization: PublicationFinalizationRead;
  publishedAt: string;
}>;

export type MaterializeReleaseResult = Readonly<{
  releaseId: string;
  changed: boolean;
}>;

/** Completes the mutable success state after an exact release exists. */
export type CompletePublicationFinalizationResult = MaterializeReleaseResult & Readonly<{
  cleanupOutboxIds: readonly string[];
}>;

export type RecordPublicationFailureRecord = Readonly<{
  releasePublicationId: string;
  attemptId: string;
  attemptStatus: 'pending' | 'running';
  failure: PublicationFailureV1;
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
  claimAttempt(
    transaction: Transaction,
    record: PublicationFence,
  ): Promise<PublicationPersistenceResult<ClaimPublicationAttemptResult>>;
  readRegistryHandoffFence(
    transaction: Transaction,
    attempt: PublicationFence,
  ): Promise<PublicationPersistenceResult<PublicationFence>>;
  assertCurrentAttempt(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<void>>;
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
  /**
   * Marks each planned package-shared image verified when another publication
   * of the same package and environment already stored and verified that
   * exact object, adopting its stored identity. It reads and writes no Blob:
   * the earlier byte-level verification stands for the immutable object.
   */
  reuseVerifiedSharedAssets(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<Readonly<{ reusedCount: number }>>>;
  /** Checks the current attempt while locking its sealed inventory once. */
  listUnverifiedAssetObjectIds(
    transaction: Transaction,
    fence: PublicationFence,
  ): Promise<PublicationPersistenceResult<string[]>>;
  /** Renews the fence and reads only the immutable source binding of each task. */
  listAssetTasks(
    transaction: Transaction,
    fence: PublicationFence,
    objectIds?: readonly string[],
  ): Promise<PublicationPersistenceResult<readonly PublicationAssetTask[]>>;
  /** Records the verified Blob write through both ledger states atomically. */
  recordPublishedObject(
    transaction: Transaction,
    record: PublicationObjectPublicationRecord,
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
    read: PublicationFinalizationFacts,
  ): Promise<PublicationPersistenceResult<PublicationCurrentEligibilityLock>>;
  /**
   * Locks source and dependency packages before renewing the publication
   * fence, preserving the global package -> publication -> attempt order.
   */
  lockFinalization(
    transaction: Transaction,
    fence: PublicationFence,
    read: PublicationFinalizationFacts,
  ): Promise<PublicationPersistenceResult<PublicationFinalizationLock>>;
  /**
   * Re-takes readFinalization's locks in the same order and rechecks the fence
   * and every immutable identity with narrow locked reads. It never transfers a
   * frozen payload. `build` must come from a readFinalization of this
   * invocation (or its checkpoint). Callers compare
   * publicationFinalizationIdentity(result) with the identity they hold.
   */
  relockFinalization(
    transaction: Transaction,
    fence: PublicationFence,
    build: PublicationBuildFacts,
  ): Promise<PublicationPersistenceResult<PublicationFinalizationIdentityFacts>>;
  /** Internal: call only after the exact public Registry CAS has committed. */
  /**
   * Materialize core -> finalize Registry -> complete core under one transaction.
   * The callback only mutates Registry ledgers. Unwrap failures to roll back.
   * The PackageRelease is projected from `record.finalization` inside the call;
   * a projection failure is thrown, not returned as a result.
   */
  finalizeReleasePostCas<RegistryResult>(
    transaction: Transaction,
    record: MaterializeReleaseRecord,
    finalizeRegistry: () => Promise<RegistryResult>,
  ): Promise<PublicationPersistenceResult<Readonly<{
    materialized: MaterializeReleaseResult;
    registry: RegistryResult;
    completed: CompletePublicationFinalizationResult;
  }>>>;
  recordFailure(
    transaction: Transaction,
    record: RecordPublicationFailureRecord,
  ): Promise<PublicationPersistenceResult<Readonly<{ changed: boolean }>>>;
}

export type WorkshopPublicationTransactionRunner<Transaction> = WorkshopTransactionRunner<Transaction>;
