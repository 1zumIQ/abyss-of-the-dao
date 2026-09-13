import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import type {
  RegistryAvailablePackageReleaseV2,
  RegistrySnapshotDescriptorWireV1,
  RegistrySnapshotPublicationSourceReadData,
} from '@/modules/registry/domain';

export const RegistryPublicationFailureSchemaVersion = 1 as const;

export const registryPublicationFailureDataSchemaV1 = z.object({
  code: z.string().trim().min(1).max(96).regex(/^[A-Z][A-Z0-9_]*$/u),
  phase: z.enum([
    'prepare',
    'compose',
    'publish_objects',
    'sign',
    'switch_pointer',
    'reconcile',
  ]),
  retryable: z.boolean(),
});

export const registryPublicationFailureEnvelopeSchemaV1 = createEnvelopeSchema(
  RegistryPublicationFailureSchemaVersion,
  registryPublicationFailureDataSchemaV1,
);

/**
 * Registry failures are durable operational facts. Writers always emit V1;
 * readers reject unknown future versions while allowing additive V1 fields.
 */
export const registryPublicationFailureCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistryPublicationFailureSchemaVersion,
  dataSchema: registryPublicationFailureDataSchemaV1,
  persistedSchema: registryPublicationFailureEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type RegistryPublicationFailureDataV1 = z.infer<
  typeof registryPublicationFailureDataSchemaV1
>;
export type RegistryPublicationFailureEnvelopeV1 = z.infer<
  typeof registryPublicationFailureEnvelopeSchemaV1
>;

export type RegistryPublicationEnvironment = 'preview' | 'production';
export type RegistryPublicationRequestKind =
  | 'release_published'
  | 'package_withdrawn'
  | 'package_restored'
  | 'release_yanked'
  | 'release_restored'
  | 'publisher_profile_changed'
  | 'card_manifests_changed'
  | 'snapshot_renewal';
export type RegistryPublicationRequestStatus =
  | 'pending'
  | 'running'
  | 'failed'
  | 'succeeded';
export type RegistryPublicationObjectKind = 'index' | 'release_document' | 'opening_directory';
export type RegistryPublicationObjectStatus = 'planned' | 'written' | 'verified';
export type RegistryPublicationSnapshotStatus =
  | 'building'
  | 'ready'
  | 'published'
  | 'failed';

export type RegistryPublicationPersistenceErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'fence_lost'
  | 'state_conflict'
  | 'object_conflict'
  | 'data_integrity'
  | 'post_cas_reconciliation_required'
  | 'infrastructure';

/** Stable, non-sensitive error boundary for Registry persistence operations. */
export class RegistryPublicationPersistenceError extends Error {
  constructor(
    readonly code: RegistryPublicationPersistenceErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RegistryPublicationPersistenceError';
  }
}

export type RegistryPublicationFailureRead = Readonly<{
  /** Exact persisted envelope whose canonical identity was verified. */
  envelope: unknown;
  data: RegistryPublicationFailureDataV1;
  hash: string;
}>;

export type RegistryPublicationRequestRead = Readonly<{
  requestId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  kind: RegistryPublicationRequestKind;
  idempotencyKey: string;
  packageRecordId: string | null;
  releaseId: string | null;
  releasePublicationId: string | null;
  plannedReleaseId: string | null;
  sourceAvailabilityRevision: number | null;
  sourceChangedAt: string;
  /** Exact persisted envelope whose canonical identity was verified. */
  sourceEnvelope: unknown;
  source: RegistrySnapshotPublicationSourceReadData;
  sourceHash: string;
  /** Positive decimal FIFO identity allocated after the writer lock. */
  queueOrdinal: string;
  status: RegistryPublicationRequestStatus;
  allocatedGeneration: string | null;
  attemptCount: number;
  claimToken: string | null;
  claimedBy: string | null;
  leaseExpiresAt: string | null;
  failure: RegistryPublicationFailureRead | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type RegistryPublicationObjectRead = Readonly<{
  objectId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
  kind: RegistryPublicationObjectKind;
  releasePublicationId: string | null;
  plannedReleaseId: string | null;
  pathname: string;
  canonicalSha256: string;
  canonicalByteLength: number;
  representationSha256: string;
  representationByteLength: number;
  mediaType: 'application/json';
  contentEncoding: 'br' | null;
  status: RegistryPublicationObjectStatus;
  url: string | null;
  etag: string | null;
  writtenAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type RegistryPublicationSnapshotRead = Readonly<{
  snapshotId: string;
  requestId: string;
  previousSnapshotId: string | null;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  generation: string;
  sourceHash: string;
  indexObjectId: string;
  openingDirectoryObjectId: string | null;
  indexPathname: string;
  indexSha256: string;
  indexByteLength: number;
  status: RegistryPublicationSnapshotStatus;
  descriptor: RegistrySnapshotDescriptorWireV1 | null;
  descriptorHash: string | null;
  expectedCurrentEtag: string | null;
  expectedHeadRevision: number | null;
  publishedPointerEtag: string | null;
  objectsVerifiedAt: string | null;
  publishedAt: string | null;
  failedAt: string | null;
  failure: RegistryPublicationFailureRead | null;
  recordedAt: string;
  updatedAt: string;
}>;

export type RegistryPublicationHeadRead = Readonly<{
  trustDomain: RegistryPublicationEnvironment;
  environment: RegistryPublicationEnvironment;
  snapshotId: string;
  generation: string;
  indexPathname: string;
  indexSha256: string;
  descriptorHash: string;
  currentEtag: string;
  revision: number;
  updatedAt: string;
}>;

export type PrepareRegistryPublicationRequestInput = Readonly<{
  /** Candidate UUIDv7 used only when no idempotent request exists yet. */
  requestId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  idempotencyKey: string;
  sourceChangedAt: string;
  sourceEnvelope: unknown;
  /**
   * Optional owner-side CAS for maintenance producers. `null` means that no
   * durable head may exist; a hash requires that exact finalized descriptor.
   */
  expectedHeadDescriptorHash?: string | null;
  /** Required only for release availability mutations. */
  packageRecordId?: string | null;
  /**
   * Frozen public package ID -> immutable package record ID for every package
   * relation in a release publication. This is transaction-only lock input;
   * the immutable source envelope remains the durable public fact.
   */
  relatedPackageRecords?: Readonly<Record<string, string>>;
  /** Candidate UUIDv7 for a release_published ReleaseDocument ledger. */
  releaseDocumentObjectId?: string | null;
}>;

export type PrepareRegistryPublicationRequestResult = Readonly<{
  changed: boolean;
  request: RegistryPublicationRequestRead;
  releaseDocumentObject: RegistryPublicationObjectRead | null;
}>;

export type LockNonterminalRegistryReleaseRequestInput = Readonly<{
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  releasePublicationId: string;
}>;

export type LockNonterminalRegistryReleaseRequestResult =
  | Readonly<{ status: 'none' }>
  | Readonly<{
      status: 'found';
      request: RegistryPublicationRequestRead & Readonly<{
        kind: 'release_published';
        status: 'pending' | 'running';
        releasePublicationId: string;
        plannedReleaseId: string;
      }>;
    }>
  | Readonly<{
      /** Historical duplicate nonterminal requests require explicit repair. */
      status: 'reconciliation_required';
      requestIds: readonly string[];
    }>;

type ClaimRegistryPublicationRequestBase = Readonly<{
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  claimedBy: string;
  claimToken: string;
  leaseSeconds: number;
}>;

export type ClaimRegistryPublicationRequestInput =
  | Readonly<ClaimRegistryPublicationRequestBase & {
      claimScope: 'release';
      /** Workflow retries may claim only their own exact durable request. */
      expectedRequestId: string;
    }>
  | Readonly<ClaimRegistryPublicationRequestBase & {
      /**
       * Descriptor renewal may overtake pending mutations, but never another
       * active writer. Mutations retain their relative FIFO order.
       */
      claimScope: 'renewal';
      expectedRequestId: string;
    }>
  | Readonly<ClaimRegistryPublicationRequestBase & {
  /**
   * Metadata drainers preserve strict FIFO but leave a release publication at
   * the head of the queue for its owning Workflow, which alone can finalize
   * the ReleasePublication and Registry ledgers atomically.
   */
      claimScope: 'metadata';
      expectedRequestId?: never;
    }>;

export type RegistryPublicationClaim = Readonly<{
  recovery: 'new' | 'resumed' | 'taken_over';
  request: RegistryPublicationRequestRead & Readonly<{
    status: 'running';
    allocatedGeneration: string;
    claimToken: string;
    claimedBy: string;
    leaseExpiresAt: string;
  }>;
}>;

export type ClaimRegistryPublicationRequestResult =
  | Readonly<{ status: 'claimed'; claim: RegistryPublicationClaim }>
  | Readonly<{
      status: 'busy';
      requestId: string;
      kind: RegistryPublicationRequestKind;
      requestStatus: 'pending' | 'running';
      /** Pending FIFO blockers do not own a lease yet. */
      leaseExpiresAt: string | null;
    }>
  | Readonly<{
      /** A legacy successor cannot silently strand an expired release owner. */
      status: 'reconciliation_required';
      requestId: string;
      expectedRequestId: string;
      kind: 'release_published';
      requestStatus: 'pending' | 'running';
      leaseExpiresAt: string | null;
    }>
  | Readonly<{ status: 'empty' }>;

export type RegistryPublicationFence = Readonly<{
  requestId: string;
  claimToken: string;
}>;

export type PlanRegistryIndexSnapshotInput = Readonly<{
  fence: RegistryPublicationFence;
  /** Candidate UUIDv7, ignored on exact content-addressed replay. */
  indexObjectId: string;
  /** Candidate UUIDv7, ignored when this request already owns a snapshot. */
  snapshotId: string;
  indexSha256: string;
  indexByteLength: number;
  openingDirectory?: Readonly<{ objectId: string; pathname: string; sha256: string; byteLength: number }> | null;
}>;

export type PlanRegistryIndexSnapshotResult = Readonly<{
  changed: boolean;
  request: RegistryPublicationRequestRead;
  head: RegistryPublicationHeadRead | null;
  indexObject: RegistryPublicationObjectRead;
  openingDirectoryObject: RegistryPublicationObjectRead | null;
  snapshot: RegistryPublicationSnapshotRead;
}>;

export type RecordRegistryObjectWrittenInput = Readonly<{
  fence: RegistryPublicationFence;
  objectId: string;
  url: string;
  etag: string;
}>;

export type RecordRegistryObjectVerifiedInput = Readonly<{
  fence: RegistryPublicationFence;
  objectId: string;
}>;

export type RecordRegistrySnapshotReadyInput = Readonly<{
  fence: RegistryPublicationFence;
  snapshotId: string;
  descriptorEnvelope: unknown;
}>;

export type RecordRegistryPreCasFailureInput = Readonly<{
  requestId: string;
  claimToken: string;
  failureEnvelope: unknown;
}>;

export type RegistryPostCasReconciliationState = Readonly<{
  state: 'ready_for_finalize' | 'already_finalized';
  request: RegistryPublicationRequestRead;
  snapshot: RegistryPublicationSnapshotRead;
  expectedPreviousSnapshot: RegistryPublicationSnapshotRead | null;
  head: RegistryPublicationHeadRead | null;
  indexObject: RegistryPublicationObjectRead;
  releaseDocumentObject: RegistryPublicationObjectRead | null;
}>;

export type RegistryReleasePackageProjectionRead =
  | Readonly<{
    packageRecordId: string;
    packageId: string;
    type: 'dlc';
    publisher: null;
    releases: readonly RegistryAvailablePackageReleaseV2[];
    availability: 'available' | 'withdrawn';
    availabilityRevision: number;
    availabilityUpdatedAt: string;
    publisherAuthority: Readonly<{ type: 'dlc'; publisher: null }>;
  }>
  | Readonly<{
    packageRecordId: string;
    packageId: string;
    type: 'mod';
    publisher: Readonly<{
      publisherId: string;
      currentDisplayName: string;
      /** Discord CDN URL generated from a verified author session. */
      currentAvatarUrl: string | null;
    }>;
    releases: readonly RegistryAvailablePackageReleaseV2[];
    availability: 'available' | 'withdrawn';
    availabilityRevision: number;
    availabilityUpdatedAt: string;
    publisherAuthority: Readonly<{
      type: 'mod';
      publisher: Readonly<{
        publisherId: string;
        publicProjectionRevision: number;
        publicProjectionChangedAt: string;
      }>;
    }>;
  }>;

export type FinalizeRegistryPostCasInput = Readonly<{
  fence: RegistryPublicationFence;
  snapshotId: string;
  /** Strong provider ETag returned by the committed current-pointer write. */
  currentEtag: string;
}>;

export type FinalizeRegistryPostCasResult = Readonly<{
  changed: boolean;
  generation: string;
}>;

export type RegistryPackageWithdrawalReservationRead =
  | Readonly<{ status: 'clear' }>
  | Readonly<{
    status: 'blocked';
    requestId: string;
    requestStatus: RegistryPublicationRequestStatus;
    snapshotStatus: RegistryPublicationSnapshotStatus | null;
  }>
  | Readonly<{
    status: 'integrity';
    requestId: string;
    requestStatus: RegistryPublicationRequestStatus;
    snapshotStatus: RegistryPublicationSnapshotStatus | null;
  }>;

/**
 * Transaction-scoped package withdrawal fence owned by Registry publication.
 *
 * Callers must enter through their normal identity/profile transaction first.
 * The implementation then follows package -> ReleasePublication -> Registry
 * request -> snapshot lock order, matching finalization so a source
 * reservation cannot appear after moderation has checked it.
 */
export type RegistryPackageWithdrawalReservationPersistence<Transaction> = Readonly<{
  lockPackageWithdrawalReservation(
    transaction: Transaction,
    input: Readonly<{
      packageRecordId: string;
      environment: RegistryPublicationEnvironment;
      trustDomain: RegistryPublicationEnvironment;
    }>,
  ): Promise<RegistryPackageWithdrawalReservationRead>;
}>;

/**
 * Transaction-scoped persistence port. Callers own transaction boundaries;
 * every mutating method is idempotent or throws a stable typed error.
 */
export interface RegistryPublicationPersistence<Transaction> {
  /**
   * Acquires the Registry writer lock and returns the sole nonterminal request
   * for one core ReleasePublication. Manual Workflow retries reuse that durable
   * request and replace only its execution fence.
   */
  lockNonterminalReleaseRequest(
    transaction: Transaction,
    input: LockNonterminalRegistryReleaseRequestInput,
  ): Promise<LockNonterminalRegistryReleaseRequestResult>;
  prepareRequest(
    transaction: Transaction,
    input: PrepareRegistryPublicationRequestInput,
  ): Promise<PrepareRegistryPublicationRequestResult>;
  claimNextRequest(
    transaction: Transaction,
    input: ClaimRegistryPublicationRequestInput,
  ): Promise<ClaimRegistryPublicationRequestResult>;
  hasQueuedRequests(
    transaction: Transaction,
    input: Readonly<{
      environment: RegistryPublicationEnvironment;
      trustDomain: RegistryPublicationEnvironment;
    }>,
  ): Promise<boolean>;
  renewClaim(
    transaction: Transaction,
    input: Readonly<RegistryPublicationFence & {
      claimedBy: string;
      leaseSeconds: number;
    }>,
  ): Promise<RegistryPublicationRequestRead>;
  readRequest(
    transaction: Transaction,
    requestId: string,
  ): Promise<RegistryPublicationRequestRead | null>;
  readRequestByIdempotencyKey(
    transaction: Transaction,
    input: Readonly<{
      environment: RegistryPublicationEnvironment;
      idempotencyKey: string;
    }>,
  ): Promise<RegistryPublicationRequestRead | null>;
  readHead(
    transaction: Transaction,
    environment: RegistryPublicationEnvironment,
  ): Promise<RegistryPublicationHeadRead | null>;
  readSnapshotByRequest(
    transaction: Transaction,
    requestId: string,
  ): Promise<RegistryPublicationSnapshotRead | null>;
  readSnapshot(
    transaction: Transaction,
    snapshotId: string,
  ): Promise<RegistryPublicationSnapshotRead | null>;
  readObject(
    transaction: Transaction,
    objectId: string,
  ): Promise<RegistryPublicationObjectRead | null>;
  /**
   * Reads the immutable ReleaseDocument object prepared for one request.
   * Keeping this lookup request-scoped prevents orchestration from guessing a
   * durable object ID after a workflow retry.
   */
  readReleaseDocumentObject(
    transaction: Transaction,
    fence: RegistryPublicationFence,
  ): Promise<RegistryPublicationObjectRead>;
  planIndexSnapshot(
    transaction: Transaction,
    input: PlanRegistryIndexSnapshotInput,
  ): Promise<PlanRegistryIndexSnapshotResult>;
  recordObjectWritten(
    transaction: Transaction,
    input: RecordRegistryObjectWrittenInput,
  ): Promise<RegistryPublicationObjectRead>;
  recordObjectVerified(
    transaction: Transaction,
    input: RecordRegistryObjectVerifiedInput,
  ): Promise<RegistryPublicationObjectRead>;
  recordSnapshotReady(
    transaction: Transaction,
    input: RecordRegistrySnapshotReadyInput,
  ): Promise<RegistryPublicationSnapshotRead>;
  recordPreCasFailure(
    transaction: Transaction,
    input: RecordRegistryPreCasFailureInput,
  ): Promise<Readonly<{ changed: boolean }>>;
  readPostCasReconciliationState(
    transaction: Transaction,
    fence: RegistryPublicationFence,
  ): Promise<RegistryPostCasReconciliationState>;
  /** Reads only a fully finalized request; no live claim is accepted or invented. */
  readFinalizedPostCasReconciliationState(
    transaction: Transaction,
    requestId: string,
  ): Promise<RegistryPostCasReconciliationState & Readonly<{
    state: 'already_finalized';
  }>>;
  readReleasePackageProjection(
    transaction: Transaction,
    input: Readonly<{
      packageRecordId: string;
      environment: RegistryPublicationEnvironment;
    }>,
  ): Promise<RegistryReleasePackageProjectionRead | null>;
  lockPackageWithdrawalReservation(
    transaction: Transaction,
    input: Readonly<{
      packageRecordId: string;
      environment: RegistryPublicationEnvironment;
      trustDomain: RegistryPublicationEnvironment;
    }>,
  ): Promise<RegistryPackageWithdrawalReservationRead>;
  hasPublishedReleases(transaction: Transaction): Promise<boolean>;
  /**
   * Advances snapshot/head/request facts after the exact descriptor is proven
   * at the private origin. The caller must compose this in the same transaction
   * as PackageRelease materialization and core publication completion.
   */
  finalizePostCas(
    transaction: Transaction,
    input: FinalizeRegistryPostCasInput,
  ): Promise<FinalizeRegistryPostCasResult>;
}
