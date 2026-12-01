import 'server-only';

import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import type { RegistryAvailablePackageReleaseV6 } from '@daoyuan/domain/registry/snapshot';
import type { RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';
import type {
  RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';

const RegistryPublicationFailureSchemaVersion = 1 as const;

const registryPublicationFailureDataSchemaV1 = z.object({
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

/**
 * Registry failures are durable operational facts. Writers always emit V1;
 * readers reject unknown future versions while allowing additive V1 fields.
 */
export const registryPublicationFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: RegistryPublicationFailureSchemaVersion,
  dataSchema: registryPublicationFailureDataSchemaV1,
});

type RegistryPublicationFailureDataV1 = z.infer<
  typeof registryPublicationFailureDataSchemaV1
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
type RegistryPublicationRequestStatus =
  | 'pending'
  | 'running'
  | 'failed'
  | 'succeeded';
type RegistryPublicationObjectKind = 'index' | 'release_document' | 'opening_directory';
type RegistryPublicationObjectStatus = 'planned' | 'written' | 'verified';
type RegistryPublicationSnapshotStatus =
  | 'building'
  | 'ready'
  | 'published'
  | 'failed';

type RegistryPublicationPersistenceErrorCode =
  | 'invalid_input'
  | 'not_found'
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
  status: RegistryPublicationRequestStatus;
  allocatedGeneration: string | null;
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

export type PlanRegistryIndexSnapshotInput = Readonly<{
  requestId: string;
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
  requestId: string;
  objectId: string;
  url: string;
  etag: string;
}>;

export type RecordRegistryObjectVerifiedInput = Readonly<{
  requestId: string;
  objectId: string;
}>;

export type RecordRegistrySnapshotReadyInput = Readonly<{
  requestId: string;
  snapshotId: string;
  descriptorEnvelope: unknown;
}>;

export type RecordRegistryPreCasFailureInput = Readonly<{
  requestId: string;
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
    releases: readonly RegistryAvailablePackageReleaseV6[];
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
    releases: readonly RegistryAvailablePackageReleaseV6[];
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

type ConsumerCacheRequestBase = Readonly<{
  requestId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  status: RegistryPublicationRequestStatus;
}>;

/**
 * The scope facts of one request: its kind and the identities its kind names.
 * Package kinds carry the package record's identity, yank and restore the
 * version of their release row, and a profile change its publisher.
 */
export type RegistryConsumerCacheRequestRead = ConsumerCacheRequestBase & (
  | Readonly<{ kind: 'card_manifests_changed' | 'snapshot_renewal' }>
  | Readonly<{ kind: 'publisher_profile_changed'; publisherId: string }>
  | Readonly<{
    kind: 'release_published' | 'package_withdrawn' | 'package_restored';
    packageRecordId: string;
    packageId: string;
  }>
  | Readonly<{
    kind: 'release_yanked' | 'release_restored';
    packageRecordId: string;
    packageId: string;
    version: string;
  }>
);

/** A package's identity and the versions of all its release rows in one environment. */
export type RegistryConsumerCachePackageRead = Readonly<{
  packageRecordId: string;
  packageId: string;
  versions: readonly string[];
}>;

export type FinalizeRegistryPostCasInput = Readonly<{
  requestId: string;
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
    cause?: unknown;
  }>;

/**
 * Transaction-scoped persistence port. Callers own transaction boundaries;
 * every mutating method is idempotent or throws a stable typed error.
 */
export interface RegistryPublicationPersistence<Transaction> {
  /**
   * Checks for an existing handoff under the owning Publication row lock.
   */
  lockNonterminalReleaseRequest(
    transaction: Transaction,
    input: LockNonterminalRegistryReleaseRequestInput,
  ): Promise<LockNonterminalRegistryReleaseRequestResult>;
  prepareRequest(
    transaction: Transaction,
    input: PrepareRegistryPublicationRequestInput,
  ): Promise<PrepareRegistryPublicationRequestResult>;
  startRequest(transaction: Transaction, requestId: string): Promise<RegistryPublicationRequestRead | null>;
  completeWithoutPublishing(transaction: Transaction, requestId: string): Promise<boolean>;
  readPendingRequestIds(
    transaction: Transaction,
    environment: RegistryPublicationEnvironment,
    afterRequestId?: string,
  ): Promise<readonly string[]>;
  readReadySnapshotRequestId(
    transaction: Transaction,
    environment: RegistryPublicationEnvironment,
  ): Promise<string | null>;
  isSuperseded(
    transaction: Transaction,
    request: RegistryPublicationRequestRead,
  ): Promise<boolean>;
  readCurrentPackageSource(
    transaction: Transaction,
    request: RegistryPublicationRequestRead,
  ): Promise<unknown | null>;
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
    requestId: string,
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
    requestId: string,
  ): Promise<RegistryPostCasReconciliationState>;
  readReleasePackageProjection(
    transaction: Transaction,
    input: Readonly<{
      packageRecordId: string;
      environment: RegistryPublicationEnvironment;
    }>,
  ): Promise<RegistryReleasePackageProjectionRead | null>;
  /**
   * Transaction-scoped package withdrawal fence owned by Registry publication.
   *
   * Callers must enter through their normal identity/profile transaction first.
   * The implementation then follows package -> ReleasePublication -> Registry
   * request -> snapshot lock order, matching finalization so a source
   * reservation cannot appear after moderation has checked it.
   */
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
   * Reads the consumer-cache scope facts of the named requests from their rows
   * and the package and release rows they reference, without decoding their
   * frozen sources. Rows for IDs that do not exist are absent.
   */
  readConsumerCacheRequests(
    transaction: Transaction,
    requestIds: readonly string[],
  ): Promise<readonly RegistryConsumerCacheRequestRead[]>;
  /**
   * Reads the named package records, plus every first-published MOD package of
   * the named publishers, withdrawn ones included. Versions are the release
   * rows of `environment`, yanked ones included.
   */
  readConsumerCachePackages(
    transaction: Transaction,
    input: Readonly<{
      environment: RegistryPublicationEnvironment;
      packageRecordIds: readonly string[];
      publisherIds: readonly string[];
    }>,
  ): Promise<readonly RegistryConsumerCachePackageRead[]>;
  /**
   * Advances snapshot/head/request facts after the exact descriptor is proven
   * at the private origin. The caller must compose this in the same transaction
   * as PackageRelease materialization and core publication completion.
   *
   * When the caller already read readPostCasReconciliationState in this
   * transaction (its request, snapshot and head rows stay locked), it passes
   * that state and the facts are not read again.
   */
  finalizePostCas(
    transaction: Transaction,
    input: FinalizeRegistryPostCasInput,
    lockedState?: RegistryPostCasReconciliationState,
  ): Promise<FinalizeRegistryPostCasResult>;
}
