import 'server-only';

import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import type {
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import type * as inputs from './persistence-inputs';

import type { PublicationPublicStoreIdentity } from '@daoyuan/publication/domain/shared';
import type { RegistryAvailablePackageReleaseV6 } from '@daoyuan/domain/registry/snapshot';
import type { RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';
import type {
  RegistrySnapshotPublicationSourceReadData,
  RegistryReleasePublishedMutationV5,
  RegistryReleasePublishedPackageV2,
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

export type RegistryPublicationFailureDataV1 = z.infer<
  typeof registryPublicationFailureDataSchemaV1
>;

export type RegistryPublicationEnvironment = z.output<typeof inputs.environmentSchema>;
export type RegistryPublicationRequestKind = RegistrySnapshotPublicationSourceReadData['kind'];
type RegistryPublicationRequestStatus = typeof workshopRegistryPublicationRequests.$inferSelect.status;
type RegistryPublicationObjectKind = typeof workshopRegistryObjects.$inferSelect.kind;
type RegistryPublicationObjectStatus = typeof workshopRegistryObjects.$inferSelect.status;
type RegistryPublicationSnapshotStatus = typeof workshopRegistrySnapshots.$inferSelect.status;

type RegistryPublicationPersistenceErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'state_conflict'
  | 'object_conflict'
  | 'data_integrity'
  | 'post_cas_reconciliation_required'
  | 'infrastructure';

/**
 * Stable, non-sensitive error boundary for Registry persistence operations. An
 * infrastructure failure is the store's: every operation that reaches it meets
 * the same fault, so it names its component and the driver's classification.
 * An error the driver classification does not know may be any defect, and
 * keeps its exception's own grouping.
 */
export class RegistryPublicationPersistenceError extends Error {
  readonly _tag = 'RegistryPublicationPersistenceError';
  readonly reason: string;
  readonly component?: 'registry_persistence';
  readonly #code: RegistryPublicationPersistenceErrorCode;

  constructor(
    code: RegistryPublicationPersistenceErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RegistryPublicationPersistenceError';
    this.#code = code;
    if (code === 'infrastructure') {
      const { classification } = readWorkshopFailurePhase(options?.cause);
      this.reason = classification === 'unknown' ? 'unexpected-error' : classification;
      this.component = 'registry_persistence';
    } else {
      this.reason = code;
    }
  }

  /** Not an own property: `reason` already states it, and a record's `code` is then the driver's, such as a SQLSTATE. */
  get code(): RegistryPublicationPersistenceErrorCode {
    return this.#code;
  }
}

export type RegistryPublicationFailureRead = Readonly<{
  /** Exact persisted envelope whose canonical identity was verified. */
  envelope: unknown;
  data: RegistryPublicationFailureDataV1;
  hash: string;
}>;

type RegistryPublicationRequestFacts = Readonly<{
  requestId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  idempotencyKey: string;
  sourceAvailabilityRevision: number | null;
  sourceChangedAt: string;
  /** Exact persisted envelope whose canonical identity was verified. */
  sourceEnvelope: unknown;
  sourceHash: string;
  status: RegistryPublicationRequestStatus;
  allocatedGeneration: string | null;
  failure: RegistryPublicationFailureRead | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

type RegistryReleasePublishedSource = Extract<RegistrySnapshotPublicationSourceReadData, { kind: 'release_published' }>;

/** A release publication's request; its row's lineage is the one its frozen source names. */
export type RegistryReleasePublicationRequestRead = RegistryPublicationRequestFacts & Readonly<{
  kind: RegistryReleasePublishedSource['kind'];
  source: RegistryReleasePublishedSource;
  packageRecordId: string;
  releaseId: null;
  releasePublicationId: string;
  plannedReleaseId: string;
}>;

type RegistryMetadataSource = Exclude<RegistrySnapshotPublicationSourceReadData, RegistryReleasePublishedSource>;

type RegistryMetadataPublicationRequestRead = RegistryPublicationRequestFacts & Readonly<{
  kind: RegistryMetadataSource['kind'];
  source: RegistryMetadataSource;
  packageRecordId: string | null;
  releaseId: string | null;
  releasePublicationId: null;
  plannedReleaseId: null;
}>;

/** A stored request whose kind and lineage the decoder matched to its source. */
export type RegistryPublicationRequestRead =
  | RegistryReleasePublicationRequestRead
  | RegistryMetadataPublicationRequestRead;

export type RegistryPublicationObjectRead = Readonly<{
  objectId: string;
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  storeIdentity: PublicationPublicStoreIdentity;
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

export type PrepareRegistryPublicationRequestInput = ReadonlyData<z.input<typeof inputs.prepareInputSchema>>;

export type PrepareRegistryPublicationRequestResult = Readonly<{
  changed: boolean;
  request: RegistryPublicationRequestRead;
}>;

export type LockNonterminalRegistryReleaseRequestInput = ReadonlyData<z.input<typeof inputs.nonterminalReleaseReadInputSchema>>;

export type LockNonterminalRegistryReleaseRequestResult =
  | Readonly<{ status: 'none' }>
  | Readonly<{
      status: 'found';
      request: RegistryReleasePublicationRequestRead;
    }>
  | Readonly<{
      /** Historical duplicate nonterminal requests require explicit repair. */
      status: 'reconciliation_required';
      requestIds: readonly string[];
    }>;

export type PlanRegistryIndexSnapshotInput = ReadonlyData<z.input<typeof inputs.planInputSchema>>;

export type PlanRegistryIndexSnapshotResult = Readonly<{
  changed: boolean;
  request: RegistryPublicationRequestRead;
  head: RegistryPublicationHeadRead | null;
  indexObject: RegistryPublicationObjectRead;
  openingDirectoryObject: RegistryPublicationObjectRead | null;
  snapshot: RegistryPublicationSnapshotRead;
}>;

export type RecordRegistryObjectWrittenInput = ReadonlyData<z.input<typeof inputs.writtenInputSchema>>;

export type RecordRegistryObjectVerifiedInput = ReadonlyData<z.input<typeof inputs.verifiedInputSchema>>;

export type RecordRegistrySnapshotReadyInput = ReadonlyData<z.input<typeof inputs.snapshotReadyInputSchema>>;

export type RecordRegistryPreCasFailureInput = ReadonlyData<z.input<typeof inputs.failureInputSchema>>;

export type RegistryPostCasReconciliationState = Readonly<{
  state: 'ready_for_finalize' | 'already_finalized';
  request: RegistryPublicationRequestRead;
  snapshot: RegistryPublicationSnapshotRead;
  expectedPreviousSnapshot: RegistryPublicationSnapshotRead | null;
  head: RegistryPublicationHeadRead | null;
}>;

export type RegistryReleasePackageAuthorityBase = Readonly<{
  package: RegistryReleasePublishedPackageV2;
  releases: readonly RegistryAvailablePackageReleaseV6[];
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  publisherAuthority: RegistryReleasePublishedMutationV5['publisherAuthority'];
}>;

type ConsumerCacheRequestBase = Pick<RegistryPublicationRequestRead, 'requestId' | 'environment' | 'trustDomain' | 'status'> & Readonly<{
  /** False only when the request's snapshot pins the same directory object as the snapshot it succeeded. */
  openingDirectoryChanged: boolean;
  /** False only when the request's snapshot recorded that no MOD publisher's name or avatar changed. */
  publisherProjectionChanged: boolean;
}>;
export type RegistryConsumerCachePackagesInput = ReadonlyData<z.input<typeof inputs.packagesInputSchema>>;
export type RegistryWithdrawalReservationInput = Readonly<z.input<typeof inputs.packageWithdrawalReservationInputSchema>>;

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

export type FinalizeRegistryPostCasInput = ReadonlyData<z.input<typeof inputs.finalizePostCasInputSchema>>;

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
    input: Readonly<z.input<typeof inputs.idempotencyReadInputSchema>>,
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
  ): Promise<RegistryReleasePackageAuthorityBase>;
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
    input: RegistryWithdrawalReservationInput,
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
    input: RegistryConsumerCachePackagesInput,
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
