import 'server-only';

import { createHash, type JsonWebKey, type KeyObject } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { v7 as uuidV7 } from 'uuid';

import type {
  DymodSigningKey,
  DymodSigningKeyring,
  DymodTrustedPublicKeyRegistry,
} from '@/modules/dymod/server';
import type {
  ClassifiedPublicationWorkflowFailure,
  PackageReleasePrivateData,
  PublicationExecutionFenceV1,
  PublicationFailureV1,
  PublicationWorkflowFailureRecordV1,
  PublicationWorkflowFailureRecordStepResultDataV2,
  PublicationWorkflowPublishRegistryResult,
  PublicationWorkflowRegistryWaitResult,
  WorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import type {
  PublicationFinalizationRead,
  PublicationPersistenceResult,
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from '@/modules/publication/server/persistence';
import { releaseDocumentCounts } from '@/modules/registry/domain/release-document';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  openingDirectoryLocator,
  verifyOpeningDirectoryCanonicalBytes,
  type VerifiedOpeningDirectoryV1,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  WORKSHOP_COVER_ASSET_PATH,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  encodeRegistryCanonicalJson,
  registryAvailablePackageReleaseSchemaV2,
  releaseDocumentPersistedWireSchema,
  decodeReleaseDocumentWire,
  registryContentBaseUrlSchema,
  registryAvailablePackageSchemaV3,
  registrySnapshotDescriptorWireSchemaV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryCanonicalWireBytes,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  type RegistryAvailablePackageV3,
  type RegistryIndex,
  type RegistryReleasePublishedMutationV3,
  type RegistrySnapshotPublicationSourceReadData,
  type RegistrySnapshotDescriptorWireV1,
  type ReleaseDocumentPersistedWire,
  type VerifiedRegistryCanonicalWireBytes,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  buildRegistryReleaseDocumentBlobPathname,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobPlatformPort,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@/platform/blob';

import {
  RegistryIndexCompositionError,
  composeRegistryBootstrapBaseV1,
  composeRegistryIndexPublicationV1,
  type RegistryIndexCompositionBaseV1,
  type RegistryIndexPublicationCompositionV1,
} from './index-composer';
import type {
  RegistryMetadataPublicationRequestKind,
  RegistryMetadataQueueDrainResult,
} from './metadata-queue';
import type {
  RegistryMaintenanceBaseV1,
  RegistryMaintenancePreparationInputV1,
  RegistryMaintenancePreparedRequestV1,
  WorkshopRegistryMaintenancePublicationPort,
} from './maintenance';
import {
  RegistryImmutableObjectPublicationError,
  publishRegistryIndexObjectV1,
  publishOpeningDirectoryObjectV1,
  publishReleaseDocumentObjectV1,
} from './object-publisher';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';
import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
  type RegistryPostCasReconciliationState,
  type PlanRegistryIndexSnapshotResult,
  type RegistryPublicationFence,
  type RegistryPublicationHeadRead,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
  type RegistryReleasePackageProjectionRead,
  type RegistryPublicationSnapshotRead,
} from './persistence';
import {
  RegistryReleaseDocumentProjectionError,
  projectReleaseDocumentWireV1,
  type RegistryReleaseDocumentPublicationPort,
} from './release-document-projector';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';

const REGISTRY_CLAIM_LEASE_SECONDS = 10 * 60;
const REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS = 60;
const REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS = 60_000;
const REGISTRY_QUEUE_LEASE_MARGIN_MILLISECONDS = 1_000;
const REGISTRY_QUEUE_MINIMUM_WAIT_MILLISECONDS = 1_000;

export type RegistryPublicationCardManifestLoader = () => Promise<readonly unknown[]>;

export type WorkshopRegistryPublicationBusinessPort =
RegistryReleaseDocumentPublicationPort & Readonly<{
  parseExecutionFence(input: unknown): PublicationExecutionFenceV1;
  parseFailure(input: unknown): PublicationFailureV1;
  parseRecoveredRegistryResult(
    input: unknown,
  ): PublicationWorkflowPublishRegistryResult & Readonly<{
    recovery: 'recovered';
  }>;
  parseFailureRecord(input: unknown): PublicationWorkflowFailureRecordV1;
  parsePublishRegistryResult(
    input: unknown,
  ): PublicationWorkflowPublishRegistryResult;
  classifyFinalizationFailure(
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  projectPackageRelease(
    read: PublicationFinalizationRead,
    publishedAt: string,
  ): PackageReleasePrivateData;
}>;

export type WorkshopRegistryPublicationService =
  & WorkshopRegistryPublicationWorkflowStepService
  & WorkshopRegistryMaintenancePublicationPort;

export type CreateWorkshopRegistryPublicationServiceOptions<Transaction> = Readonly<{
  registryPersistence: RegistryPublicationPersistence<Transaction>;
  publicationPersistence: WorkshopPublicationPersistence<Transaction>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  currentPointerStore: WorkshopRegistryCurrentPointerStorePort;
  signingKeys: DymodSigningKeyring;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
  contentBaseUrl: string;
  loadCardManifests: RegistryPublicationCardManifestLoader;
  publicationBusiness: WorkshopRegistryPublicationBusinessPort;
  deferCleanupOutbox?: (outboxId: string) => void;
  generateId?: () => string;
  now?: () => string;
}>;

type RegistryFailureClassification = PublicationFailureV1['classification'];
type RegistryPublicationServiceErrorOptions = ErrorOptions & Readonly<{
  retryAfterMs?: number;
}>;

class RegistryPublicationServiceError extends Error {
  readonly retryAfterMs: number | undefined;

  constructor(
    readonly code: string,
    readonly classification: RegistryFailureClassification,
    readonly retryable: boolean,
    readonly safeMessage: string,
    options?: RegistryPublicationServiceErrorOptions,
  ) {
    super(safeMessage, options);
    this.name = 'RegistryPublicationServiceError';
    this.retryAfterMs = options?.retryAfterMs;
  }
}

function serviceError(
  code: string,
  classification: RegistryFailureClassification,
  retryable: boolean,
  safeMessage: string,
  options?: RegistryPublicationServiceErrorOptions,
): RegistryPublicationServiceError {
  return new RegistryPublicationServiceError(
    code,
    classification,
    retryable,
    safeMessage,
    options,
  );
}

function registryQueueRetryAfterMilliseconds(
  leaseExpiresAt: string | null,
  observedAt: string,
): number {
  if (leaseExpiresAt === null) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  const leaseExpiration = Date.parse(leaseExpiresAt);
  const observation = Date.parse(observedAt);
  if (!Number.isFinite(leaseExpiration) || !Number.isFinite(observation)) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  if (leaseExpiration <= observation) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  return Math.min(
    REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS,
    Math.max(
      REGISTRY_QUEUE_MINIMUM_WAIT_MILLISECONDS,
      leaseExpiration - observation + REGISTRY_QUEUE_LEASE_MARGIN_MILLISECONDS,
    ),
  );
}

function canonicalSha256(value: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(value), 'utf8').digest('hex');
}

function exactCanonical(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function nextMaintenanceRetryIncarnation(
  request: RegistryPublicationRequestRead,
  visitedRequestIds: Set<string>,
): string {
  if (request.status !== 'failed') {
    throw serviceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
      'source_integrity',
      false,
      'Registry maintenance retry lineage is invalid',
    );
  }
  if (request.failure?.data.retryable !== true) {
    throw serviceError(
      'REGISTRY_MAINTENANCE_TERMINAL_FAILURE',
      'finalization',
      false,
      'Registry maintenance stopped after a non-retryable failure',
    );
  }
  if (visitedRequestIds.has(request.requestId)) {
    throw serviceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
      'source_integrity',
      false,
      'Registry maintenance retry lineage is invalid',
    );
  }
  visitedRequestIds.add(request.requestId);
  return request.requestId;
}

function unwrapPublicationResult<Value>(
  result: PublicationPersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  switch (result.code) {
    case 'not_found':
    case 'fence_lost':
      throw serviceError(
        'REGISTRY_PUBLICATION_FENCE_LOST',
        'publication_terminated',
        false,
        'This publication attempt no longer owns execution',
      );
    case 'state_conflict':
    case 'data_integrity':
    case 'object_conflict':
      throw serviceError(
        'REGISTRY_PUBLICATION_STATE_INVALID',
        'finalization',
        false,
        'Frozen publication facts cannot be finalized safely',
      );
    case 'infrastructure':
      throw serviceError(
        'REGISTRY_PUBLICATION_INFRASTRUCTURE_FAILED',
        'infrastructure',
        true,
        'Registry publication infrastructure is temporarily unavailable',
      );
  }
}

function rawEd25519PublicKey(publicKey: KeyObject): Uint8Array {
  const jwk = publicKey.export({ format: 'jwk' }) as JsonWebKey;
  if (
    publicKey.type !== 'public'
    || publicKey.asymmetricKeyType !== 'ed25519'
    || jwk.kty !== 'OKP'
    || jwk.crv !== 'Ed25519'
    || typeof jwk.x !== 'string'
  ) {
    throw serviceError(
      'REGISTRY_SIGNING_CONFIGURATION_INVALID',
      'configuration',
      false,
      'Registry signing configuration is invalid',
    );
  }
  const raw = Uint8Array.from(Buffer.from(jwk.x, 'base64url'));
  if (raw.byteLength !== 32) {
    throw serviceError(
      'REGISTRY_SIGNING_CONFIGURATION_INVALID',
      'configuration',
      false,
      'Registry signing configuration is invalid',
    );
  }
  return raw;
}

type CurrentPointerObservation = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorHash: string;
  canonicalJson: string;
  bytes: Uint8Array;
  etag: string;
}>;

type ReleasePublicationProjection = Readonly<{
  finalization: PublicationFinalizationRead;
  source: RegistryReleasePublishedMutationV3;
  sourceEnvelope: unknown;
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<
    ReleaseDocumentPersistedWire
  >;
}>;

type LockedReleasePublicationProjectionFacts = Readonly<{
  finalization: PublicationFinalizationRead;
  defaultPublishedAt: string;
  packageProjection: RegistryReleasePackageProjectionRead;
  document: ReleaseDocumentPersistedWire;
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<ReleaseDocumentPersistedWire>;
}>;

type ClaimedRegistryRequest = Readonly<{
  fence: RegistryPublicationFence;
  request: RegistryPublicationRequestRead & Readonly<{
    status: 'running';
    allocatedGeneration: string;
    claimToken: string;
    claimedBy: string;
    leaseExpiresAt: string;
  }>;
}>;

type RegistryExecutionPhase =
  | 'prepare'
  | 'compose'
  | 'publish_objects'
  | 'sign'
  | 'switch_pointer'
  | 'reconcile';

export function projectReleaseThumbnail(
  assets: ReleaseDocumentPersistedWire['assets'],
): RegistryReleasePublishedMutationV3['release']['thumbnail'] {
  const candidates = Object.entries(assets);
  const selected = candidates.find(([, asset]) => asset.path === WORKSHOP_COVER_ASSET_PATH)
    ?? candidates.sort(([left], [right]) => compareBinaryText(left, right))[0];
  if (selected === undefined) return null;
  const [, asset] = selected;
  return {
    pathname: asset.pathname,
    sha256: asset.sha256,
    byteLength: asset.byteLength,
    mediaType: asset.mediaType,
    width: asset.width,
    height: asset.height,
    blurDataURL: asset.blurDataURL,
  };
}

function publicationClaimedBy(attemptId: string): string {
  return `release-publication:${attemptId}`;
}

function releaseRequestIdempotencyKey(
  address: Readonly<{ releasePublicationId: string; attemptId: string }>,
): string {
  return `release:${address.releasePublicationId}:attempt:${address.attemptId}`;
}

function registryFailureEnvelope(
  failure: PublicationFailureV1,
  phase: RegistryExecutionPhase,
) {
  return registryPublicationFailureCodec.encode({
    code: failure.code,
    phase,
    retryable: failure.retryable,
  });
}

export function createWorkshopRegistryPublicationService<Transaction>(
  options: CreateWorkshopRegistryPublicationServiceOptions<Transaction>,
): WorkshopRegistryPublicationService {
  const {
    registryPersistence,
    publicationPersistence,
    runTransaction,
    blobPlatform,
    currentPointerStore,
    signingKeys,
    trustedPublicKeys,
    loadCardManifests,
    publicationBusiness,
  } = options;
  const generateId = options.generateId ?? uuidV7;
  const now = options.now ?? (() => new Date().toISOString());
  const contentBaseUrl = registryContentBaseUrlSchema.parse(options.contentBaseUrl);

  if (
    blobPlatform.environment !== signingKeys.trustDomain
    || trustedPublicKeys.trustDomain !== signingKeys.trustDomain
  ) {
    throw serviceError(
      'REGISTRY_RUNTIME_ENVIRONMENT_INVALID',
      'configuration',
      false,
      'Registry runtime environment isolation is invalid',
    );
  }

  async function readCurrentPointer(): Promise<CurrentPointerObservation | null> {
    const blob = await currentPointerStore.readFresh({});
    if (blob === null) return null;
    const bytes = await readWorkshopBlobWithinLimit(
      blob,
      REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    );
    const verified = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes);
    const descriptor = verified.wire;
    if (
      descriptor.trustDomain !== signingKeys.trustDomain
      || descriptor.contentBaseUrl !== contentBaseUrl
    ) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNTRUSTED',
        'source_integrity',
        false,
        'The Registry current pointer failed trust verification',
      );
    }
    const publicKey = trustedPublicKeys.getPublicKey(descriptor.signature.keyId);
    if (!publicKey) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNTRUSTED',
        'source_integrity',
        false,
        'The Registry current pointer failed trust verification',
      );
    }
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
      trustDomain: descriptor.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: rawEd25519PublicKey(publicKey),
    });
    return Object.freeze({
      descriptor,
      descriptorHash: verified.identity.sha256,
      canonicalJson: verified.identity.canonicalJson,
      bytes: verified.identity.bytes,
      etag: blob.metadata.etag,
    });
  }

  function pointerMatchesDescriptor(
    pointer: CurrentPointerObservation | null,
    descriptor: RegistrySnapshotDescriptorWireV1,
    expectedEtag?: string | null,
  ): boolean {
    if (pointer === null) return false;
    const encoded = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    );
    return pointer.canonicalJson === encoded.canonicalJson
      && pointer.descriptorHash === canonicalSha256(descriptor)
      && (expectedEtag === undefined || pointer.etag === expectedEtag);
  }

  async function readVerifiedCurrentIndex(
    head: RegistryPublicationHeadRead,
    snapshot: RegistryPublicationSnapshotRead,
  ): Promise<Readonly<{
    pointer: CurrentPointerObservation;
    verifiedIndex: VerifiedRegistryIndex;
  }>> {
    const pointer = await readCurrentPointer();
    if (
      pointer === null
      || snapshot.status !== 'published'
      || snapshot.descriptor === null
      || snapshot.snapshotId !== head.snapshotId
      || pointer.etag !== head.currentEtag
      || pointer.descriptorHash !== head.descriptorHash
      || !pointerMatchesDescriptor(pointer, snapshot.descriptor, head.currentEtag)
      || pointer.descriptor.generation !== head.generation
      || pointer.descriptor.indexPath !== head.indexPathname
      || pointer.descriptor.indexSha256 !== head.indexSha256
    ) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_DIVERGED',
        'source_integrity',
        false,
        'The Registry current pointer diverged from its durable head',
      );
    }

    const pathname = pointer.descriptor.indexPath as ServerOwnedBlobPathname;
    const indexBlob = await blobPlatform.publicStore.get(pathname, {
      bodyTimeoutMs: 45_000,
    });
    if (
      indexBlob === null
      || indexBlob.metadata.pathname !== pathname
      || indexBlob.metadata.contentType !== 'application/json'
      || indexBlob.metadata.size !== pointer.descriptor.indexByteLength
    ) {
      if (indexBlob !== null) await indexBlob.stream.cancel();
      throw serviceError(
        'REGISTRY_CURRENT_INDEX_UNAVAILABLE',
        'source_integrity',
        false,
        'The Registry current Index failed identity verification',
      );
    }
    const indexBytes = await readWorkshopBlobWithinLimit(
      indexBlob,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    );
    const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
      pointer.descriptor,
      indexBytes,
    );
    return Object.freeze({ pointer, verifiedIndex });
  }

  async function readVerifiedHistoricalIndex(
    snapshot: RegistryPublicationSnapshotRead,
  ): Promise<VerifiedRegistryIndex> {
    const descriptor = snapshot.descriptor;
    if (
      snapshot.status !== 'published'
      || descriptor === null
      || descriptor.trustDomain !== signingKeys.trustDomain
      || descriptor.contentBaseUrl !== contentBaseUrl
      || descriptor.generation !== snapshot.generation
      || descriptor.indexPath !== snapshot.indexPathname
      || descriptor.indexSha256 !== snapshot.indexSha256
      || descriptor.indexByteLength !== snapshot.indexByteLength
      || snapshot.descriptorHash !== canonicalSha256(descriptor)
    ) {
      throw serviceError(
        'REGISTRY_HISTORICAL_SNAPSHOT_INVALID',
        'source_integrity',
        false,
        'The finalized Registry snapshot failed historical verification',
      );
    }
    const publicKey = trustedPublicKeys.getPublicKey(descriptor.signature.keyId);
    if (publicKey === undefined) {
      throw serviceError(
        'REGISTRY_HISTORICAL_SNAPSHOT_INVALID',
        'source_integrity',
        false,
        'The finalized Registry snapshot failed historical verification',
      );
    }
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
      trustDomain: descriptor.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: rawEd25519PublicKey(publicKey),
    });

    const pathname = descriptor.indexPath as ServerOwnedBlobPathname;
    const indexBlob = await blobPlatform.publicStore.get(pathname, {
      bodyTimeoutMs: 45_000,
    });
    if (
      indexBlob === null
      || indexBlob.metadata.pathname !== pathname
      || indexBlob.metadata.contentType !== 'application/json'
      || indexBlob.metadata.size !== descriptor.indexByteLength
    ) {
      if (indexBlob !== null) await indexBlob.stream.cancel();
      throw serviceError(
        'REGISTRY_HISTORICAL_INDEX_UNAVAILABLE',
        'source_integrity',
        false,
        'The finalized Registry Index failed historical verification',
      );
    }
    const indexBytes = await readWorkshopBlobWithinLimit(
      indexBlob,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    );
    return verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes);
  }

  function requireReleaseRequestLineage(
    request: RegistryPublicationRequestRead,
    address: Readonly<{ releasePublicationId: string }>,
  ): asserts request is RegistryPublicationRequestRead & Readonly<{
    kind: 'release_published';
    plannedReleaseId: string;
    releasePublicationId: string;
    source: Extract<RegistrySnapshotPublicationSourceReadData, {
      kind: 'release_published';
    }>;
  }> {
    if (
      request.environment !== blobPlatform.environment
      || request.trustDomain !== signingKeys.trustDomain
      || request.kind !== 'release_published'
      || request.source.kind !== 'release_published'
      || request.releasePublicationId !== address.releasePublicationId
      || request.source.releasePublicationId !== address.releasePublicationId
      || request.plannedReleaseId === null
      || request.plannedReleaseId !== request.source.plannedReleaseId
      || request.packageRecordId !== request.source.package.packageRecordId
    ) {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_INVALID',
        'source_integrity',
        false,
        'Registry release request lineage is incomplete',
      );
    }
  }

  function requireReleaseVisibleInIndex(
    index: RegistryIndex,
    request: RegistryPublicationRequestRead & Readonly<{
      kind: 'release_published';
      source: Extract<RegistrySnapshotPublicationSourceReadData, {
        kind: 'release_published';
      }>;
    }>,
  ): void {
    const source = request.source;
    const pkg = index.packages.find((candidate): candidate is RegistryAvailablePackageV3 => (
      candidate.availability === 'available'
      && candidate.packageId === source.package.packageId
    ));
    const release = pkg?.releases.find(({ version }) => (
      version === source.release.version
    ));
    const expectedRelease = registryAvailablePackageReleaseSchemaV2.parse(
      source.release,
    );
    if (
      pkg === undefined
      || pkg.type !== source.package.type
      || !exactCanonical(pkg.publisher, source.package.publisher)
      || release === undefined
      || !exactCanonical(release, expectedRelease)
    ) {
      throw serviceError(
        'REGISTRY_FINALIZED_RELEASE_MISSING',
        'source_integrity',
        false,
        'The finalized Registry snapshot does not contain its frozen release',
      );
    }
  }

  async function readVerifiedDurableHeadPointer(): Promise<
    CurrentPointerObservation | null
  > {
    const durable = await runTransaction(async (transaction) => {
      const head = await registryPersistence.readHead(
        transaction,
        blobPlatform.environment,
      );
      const snapshot = head === null
        ? null
        : await registryPersistence.readSnapshot(transaction, head.snapshotId);
      return Object.freeze({ head, snapshot });
    });
    if (durable.head === null) {
      const pointer = await readCurrentPointer();
      if (pointer !== null) {
        throw serviceError(
          'REGISTRY_CURRENT_POINTER_UNCERTAIN',
          'finalization',
          true,
          'Registry current pointer state requires reconciliation',
        );
      }
      return null;
    }
    if (durable.snapshot === null) {
      throw serviceError(
        'REGISTRY_HEAD_INVALID',
        'source_integrity',
        false,
        'The Registry durable head is incomplete',
      );
    }
    return (await readVerifiedCurrentIndex(durable.head, durable.snapshot)).pointer;
  }

  async function lockReleasePublicationProjectionFacts(
    transaction: Transaction,
    fenceInput: unknown,
  ): Promise<LockedReleasePublicationProjectionFacts> {
    const fence = publicationBusiness.parseExecutionFence(fenceInput);
    const finalization = unwrapPublicationResult(
      await publicationPersistence.readFinalization(transaction, fence),
    );
    unwrapPublicationResult(
      await publicationPersistence.lockCurrentEligibility(
        transaction,
        fence,
        finalization,
      ),
    );
    const lock = unwrapPublicationResult(
      await publicationPersistence.lockFinalization(
        transaction,
        fence,
        finalization,
      ),
    );
    const lineage = finalization.build.data.buildPlan.data.sourceLineage;
    const packageProjection = await registryPersistence.readReleasePackageProjection(
      transaction,
      {
        packageRecordId: lineage.packageRecordId,
        environment: blobPlatform.environment,
      },
    );
    if (
      packageProjection === null
      || packageProjection.packageId !== lineage.packageId
      || packageProjection.availability !== 'available'
    ) {
      throw serviceError(
        'REGISTRY_RELEASE_PACKAGE_INVALID',
        'source_integrity',
        false,
        'The Registry package projection is incomplete',
      );
    }

    const document = projectReleaseDocumentWireV1(
      finalization,
      publicationBusiness,
    );
    const documentBytes = encodeRegistryCanonicalJson(
      releaseDocumentPersistedWireSchema,
      document,
    );
    const verifiedDocument = await verifyRegistryCanonicalWireBytes({
      lineage: 'release-document',
      currentSchemaVersion: document.schemaVersion,
      schema: releaseDocumentPersistedWireSchema,
      bytes: documentBytes.bytes,
      maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
    });
    return Object.freeze({
      finalization,
      defaultPublishedAt: lock.publishedAt,
      packageProjection,
      document,
      verifiedDocument,
    });
  }

  function composeReleasePublicationProjection(
    facts: LockedReleasePublicationProjectionFacts,
    frozenPublishedAt = facts.defaultPublishedAt,
  ): ReleasePublicationProjection {
    const {
      finalization,
      packageProjection,
      document,
      verifiedDocument,
    } = facts;
    const lineage = finalization.build.data.buildPlan.data.sourceLineage;
    const releaseDocumentPathname = buildRegistryReleaseDocumentBlobPathname({
      packageRecordId: lineage.packageRecordId,
      version: lineage.version,
    });
    const release = {
      version: document.package.version,
      availability: 'available' as const,
      displayName: document.package.displayName,
      summary: document.summary,
      tags: document.tags,
      publishedAt: frozenPublishedAt,
      counts: releaseDocumentCounts(decodeReleaseDocumentWire(document)),
      dependencies: document.dependencies,
      conflicts: document.conflicts,
      thumbnail: projectReleaseThumbnail(document.assets),
      releaseDocument: {
        pathname: releaseDocumentPathname,
        sha256: verifiedDocument.identity.sha256,
        byteLength: verifiedDocument.identity.byteLength,
        mediaType: 'application/json' as const,
      },
      artifact: {
        sha256: document.artifact.sha256,
        byteLength: document.artifact.byteLength,
        mediaType: document.artifact.mediaType,
      },
    };
    const targetPackage = registryAvailablePackageSchemaV3.parse({
      packageId: packageProjection.packageId,
      type: packageProjection.type,
      availability: 'available',
      publisher: packageProjection.publisher,
      releases: [release, ...packageProjection.releases],
    });
    const releasePackage = packageProjection.type === 'dlc'
      ? {
          packageRecordId: packageProjection.packageRecordId,
          packageId: packageProjection.packageId,
          type: 'dlc' as const,
          publisher: null,
        }
      : {
          packageRecordId: packageProjection.packageRecordId,
          packageId: packageProjection.packageId,
          type: 'mod' as const,
          publisher: packageProjection.publisher,
        };
    const source = registrySnapshotPublicationSourceCodec.encode({
      kind: 'release_published',
      releasePublicationId: lineage.releasePublicationId,
      plannedReleaseId: finalization.build.data.buildPlan.data.plannedReleaseId,
      package: releasePackage,
      release,
      targetPackage,
      publisherAuthority: packageProjection.publisherAuthority,
    });
    return Object.freeze({
      finalization,
      source: source.data as RegistryReleasePublishedMutationV3,
      sourceEnvelope: source,
      verifiedDocument,
    });
  }

  function releaseRequestMatchesProjection(
    request: RegistryPublicationRequestRead,
    projection: ReleasePublicationProjection,
  ): boolean {
    if (
      request.kind !== 'release_published'
      || request.source.kind !== 'release_published'
    ) return false;
    // Persistence already verifies the original source hash before normalizing.
    // Compare frozen facts across versions without rewriting the stored wire.
    const frozen = request.source;
    const current = projection.source;
    if (frozen.package.type !== 'mod' || current.package.type !== 'mod'
      || frozen.targetPackage.type !== 'mod' || current.targetPackage.type !== 'mod'
      || frozen.publisherAuthority.type !== 'mod' || current.publisherAuthority.type !== 'mod') {
      return exactCanonical(frozen, current);
    }
    // Author presentation can advance while a release is queued. Keep its frozen
    // presentation/revision; the subsequent profile mutation publishes the change.
    // Publisher IDs and every release/build/package fact still come from authority.
    return exactCanonical(frozen, {
      ...current,
      package: { ...current.package, publisher: {
        ...frozen.package.publisher, publisherId: current.package.publisher.publisherId,
      } },
      targetPackage: { ...current.targetPackage, publisher: {
        ...frozen.targetPackage.publisher, publisherId: current.targetPackage.publisher.publisherId,
      } },
      publisherAuthority: { ...current.publisherAuthority, publisher: {
        ...frozen.publisherAuthority.publisher, publisherId: current.publisherAuthority.publisher.publisherId,
      } },
    });
  }

  async function projectReleasePublicationInTransaction(
    transaction: Transaction,
    fenceInput: unknown,
    frozenPublishedAt?: string,
  ): Promise<ReleasePublicationProjection> {
    const facts = await lockReleasePublicationProjectionFacts(
      transaction,
      fenceInput,
    );
    return composeReleasePublicationProjection(facts, frozenPublishedAt);
  }

  async function projectReleasePublication(
    fenceInput: unknown,
    frozenPublishedAt?: string,
  ): Promise<ReleasePublicationProjection> {
    return runTransaction((transaction) => projectReleasePublicationInTransaction(
      transaction,
      fenceInput,
      frozenPublishedAt,
    ));
  }

  async function claimRequest(
    registryRequestId: string,
    publicationFence: PublicationExecutionFenceV1,
  ): Promise<ClaimedRegistryRequest> {
    const observation = await runTransaction(async (transaction) => {
      unwrapPublicationResult(await publicationPersistence.renewLease(
        transaction,
        publicationFence,
      ));
      const observedAt = await publicationPersistence.readStatementTimestamp(
        transaction,
      );
      const claimed = await registryPersistence.claimNextRequest(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        claimedBy: publicationClaimedBy(publicationFence.attemptId),
        // The execution attempt, not the durable request, owns the fence. A
        // later Workflow retry must receive a different token so the expired
        // executor cannot keep mutating Registry ledgers after takeover.
        claimToken: publicationFence.attemptId,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
        claimScope: 'release',
        expectedRequestId: registryRequestId,
      });
      return Object.freeze({ claimed, observedAt });
    });
    const { claimed, observedAt } = observation;
    if (claimed.status === 'reconciliation_required') {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
        'finalization',
        true,
        'Registry release request history requires reconciliation',
      );
    }
    if (claimed.status !== 'claimed') {
      throw serviceError(
        'REGISTRY_PUBLICATION_QUEUE_BUSY',
        'infrastructure',
        true,
        'Registry publication is waiting for the current writer',
        {
          retryAfterMs: registryQueueRetryAfterMilliseconds(
            claimed.status === 'busy' ? claimed.leaseExpiresAt : null,
            observedAt,
          ),
        },
      );
    }
    return Object.freeze({
      fence: Object.freeze({
        requestId: claimed.claim.request.requestId,
        claimToken: claimed.claim.request.claimToken,
      }),
      request: claimed.claim.request,
    });
  }

  async function claimNextMetadataRequest(): Promise<
    | ClaimedRegistryRequest
    | Extract<RegistryMetadataQueueDrainResult, { status: 'empty' | 'blocked' }>
  > {
    const claimToken = generateId();
    const claimed = await runTransaction((transaction) => (
      registryPersistence.claimNextRequest(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        claimedBy: 'registry-metadata-drainer',
        claimToken,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
        claimScope: 'metadata',
      })
    ));
    if (claimed.status === 'empty') {
      return Object.freeze({ status: 'empty' as const });
    }
    if (claimed.status === 'reconciliation_required') {
      throw serviceError(
        'REGISTRY_METADATA_CLAIM_INVALID',
        'source_integrity',
        false,
        'The metadata drainer received a release reconciliation handoff',
      );
    }
    if (claimed.status === 'busy') {
      return Object.freeze({
        status: 'blocked' as const,
        requestId: claimed.requestId,
        kind: claimed.kind,
        reason: claimed.kind === 'release_published'
          ? 'release_workflow' as const
          : 'active_writer' as const,
        leaseExpiresAt: claimed.leaseExpiresAt,
      });
    }
    if (claimed.claim.request.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_METADATA_CLAIM_INVALID',
        'source_integrity',
        false,
        'The metadata drainer claimed a release-owned request',
      );
    }
    return Object.freeze({
      fence: Object.freeze({
        requestId: claimed.claim.request.requestId,
        claimToken: claimed.claim.request.claimToken,
      }),
      request: claimed.claim.request,
    });
  }

  async function claimPreparedSnapshotRenewal(
    requestId: string,
  ): Promise<
    | ClaimedRegistryRequest
    | Extract<RegistryMetadataQueueDrainResult, { status: 'empty' | 'blocked' }>
  > {
    const claimToken = generateId();
    const claimed = await runTransaction((transaction) => (
      registryPersistence.claimNextRequest(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        claimedBy: 'registry-descriptor-renewer',
        claimToken,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
        claimScope: 'renewal',
        expectedRequestId: requestId,
      })
    ));
    if (claimed.status === 'empty') {
      return Object.freeze({ status: 'empty' as const });
    }
    if (claimed.status === 'reconciliation_required') {
      throw serviceError(
        'REGISTRY_RENEWAL_CLAIM_INVALID',
        'source_integrity',
        false,
        'Descriptor renewal received a release reconciliation handoff',
      );
    }
    if (claimed.status === 'busy') {
      return Object.freeze({
        status: 'blocked' as const,
        requestId: claimed.requestId,
        kind: claimed.kind,
        reason: claimed.kind === 'release_published'
          ? 'release_workflow' as const
          : 'active_writer' as const,
        leaseExpiresAt: claimed.leaseExpiresAt,
      });
    }
    if (
      claimed.claim.request.requestId !== requestId
      || claimed.claim.request.kind !== 'snapshot_renewal'
    ) {
      throw serviceError(
        'REGISTRY_RENEWAL_CLAIM_INVALID',
        'source_integrity',
        false,
        'Descriptor renewal claimed a different Registry request',
      );
    }
    return Object.freeze({
      fence: Object.freeze({
        requestId: claimed.claim.request.requestId,
        claimToken: claimed.claim.request.claimToken,
      }),
      request: claimed.claim.request,
    });
  }

  async function renewRegistryClaim(
    fence: RegistryPublicationFence,
    claimedBy: string,
  ): Promise<void> {
    await runTransaction((transaction) => registryPersistence.renewClaim(
      transaction,
      {
        ...fence,
        claimedBy,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
      },
    ));
  }

  async function readMaintenanceBase(): Promise<RegistryMaintenanceBaseV1> {
    const durable = await runTransaction(async (transaction) => {
      const head = await registryPersistence.readHead(
        transaction,
        blobPlatform.environment,
      );
      if (head === null) {
        return Object.freeze({
          head: null,
          snapshot: null,
          hasPublishedReleases: await registryPersistence.hasPublishedReleases(transaction),
        });
      }
      const snapshot = await registryPersistence.readSnapshot(
        transaction,
        head.snapshotId,
      );
      if (snapshot === null) {
        throw serviceError(
          'REGISTRY_HEAD_INVALID',
          'source_integrity',
          false,
          'The Registry durable head is incomplete',
        );
      }
      return Object.freeze({ head, snapshot, hasPublishedReleases: true });
    });

    if (durable.head !== null && durable.snapshot !== null) {
      const current = await readVerifiedCurrentIndex(durable.head, durable.snapshot);
      return Object.freeze({
        kind: 'current',
        descriptor: current.pointer.descriptor,
        descriptorHash: current.pointer.descriptorHash,
        verifiedIndex: current.verifiedIndex,
      });
    }

    const currentPointer = await readCurrentPointer();
    if (currentPointer !== null || durable.hasPublishedReleases) {
      throw serviceError(
        'REGISTRY_BOOTSTRAP_REQUIRES_MIGRATION',
        'configuration',
        false,
        'Registry bootstrap requires an explicit existing-history migration',
      );
    }
    return Object.freeze({ kind: 'empty' });
  }

  async function prepareMaintenanceRequest(
    input: RegistryMaintenancePreparationInputV1,
  ): Promise<RegistryMaintenancePreparedRequestV1> {
    const decodedSource = registrySnapshotPublicationSourceCodec.decode(
      input.sourceEnvelope,
    ).data;
    if (decodedSource.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_MAINTENANCE_REQUEST_INVALID',
        'source_integrity',
        false,
        'Registry maintenance cannot prepare a release-owned request',
      );
    }
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(decodedSource);

    return runTransaction(async (transaction) => {
      let retryIncarnation = 'initial';
      const visitedRequestIds = new Set<string>();
      for (;;) {
        const idempotencyKey = `${input.idempotencyPrefix}:retry:${retryIncarnation}`;
        if (idempotencyKey.length > 255) {
          throw serviceError(
            'REGISTRY_MAINTENANCE_REQUEST_INVALID',
            'source_integrity',
            false,
            'Registry maintenance request identity is invalid',
          );
        }
        const existing = await registryPersistence.readRequestByIdempotencyKey(
          transaction,
          { environment: blobPlatform.environment, idempotencyKey },
        );
        if (existing !== null) {
          if (
            existing.trustDomain !== signingKeys.trustDomain
            || existing.kind !== sourceEnvelope.data.kind
            || existing.sourceChangedAt !== input.sourceChangedAt
            || !exactCanonical(existing.sourceEnvelope, sourceEnvelope)
          ) {
            throw serviceError(
              'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
              'source_integrity',
              false,
              'Registry maintenance request identity has different frozen facts',
            );
          }
          if (existing.status !== 'failed') {
            return Object.freeze({
              requestId: existing.requestId,
              kind: existing.kind as RegistryMetadataPublicationRequestKind,
              status: existing.status,
            });
          }
          retryIncarnation = nextMaintenanceRetryIncarnation(
            existing,
            visitedRequestIds,
          );
          continue;
        }

        const prepared = await registryPersistence.prepareRequest(transaction, {
          requestId: generateId(),
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          idempotencyKey,
          sourceChangedAt: input.sourceChangedAt,
          sourceEnvelope,
          expectedHeadDescriptorHash: input.expectedHeadDescriptorHash,
        });
        if (prepared.request.status === 'failed') {
          retryIncarnation = nextMaintenanceRetryIncarnation(
            prepared.request,
            visitedRequestIds,
          );
          continue;
        }
        return Object.freeze({
          requestId: prepared.request.requestId,
          kind: prepared.request.kind as RegistryMetadataPublicationRequestKind,
          status: prepared.request.status,
        });
      }
    });
  }

  async function loadCompositionBase(): Promise<Readonly<{
    base: RegistryIndexCompositionBaseV1;
    expectedPointer: CurrentPointerObservation | null;
  }>> {
    const durable = await runTransaction(async (transaction) => {
      const head = await registryPersistence.readHead(
        transaction,
        blobPlatform.environment,
      );
      if (head === null) {
        return Object.freeze({
          head: null,
          snapshot: null,
          hasPublishedReleases: await registryPersistence.hasPublishedReleases(transaction),
        });
      }
      const snapshot = await registryPersistence.readSnapshot(
        transaction,
        head.snapshotId,
      );
      if (snapshot === null) {
        throw serviceError(
          'REGISTRY_HEAD_INVALID',
          'source_integrity',
          false,
          'The Registry durable head is incomplete',
        );
      }
      return Object.freeze({ head, snapshot, hasPublishedReleases: true });
    });

    if (durable.head !== null && durable.snapshot !== null) {
      const current = await readVerifiedCurrentIndex(durable.head, durable.snapshot);
      return Object.freeze({
        base: Object.freeze({ kind: 'previous', verifiedIndex: current.verifiedIndex }),
        expectedPointer: current.pointer,
      });
    }

    const currentPointer = await readCurrentPointer();
    if (currentPointer !== null || durable.hasPublishedReleases) {
      throw serviceError(
        'REGISTRY_BOOTSTRAP_REQUIRES_MIGRATION',
        'configuration',
        false,
        'Registry bootstrap requires an explicit existing-history migration',
      );
    }
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: await loadCardManifests(),
      packages: [],
    });
    return Object.freeze({
      base: Object.freeze({
        kind: 'bootstrap',
        verifiedIndex: bootstrap.verifiedIndex,
      }),
      expectedPointer: null,
    });
  }

  async function recordPublishedObject(
    fence: RegistryPublicationFence,
    objectId: string,
    destination: Readonly<{ url: string; etag: string }>,
  ): Promise<void> {
    await runTransaction(async (transaction) => {
      await registryPersistence.recordObjectWritten(transaction, {
        fence,
        objectId,
        url: destination.url,
        etag: destination.etag,
      });
      await registryPersistence.recordObjectVerified(transaction, { fence, objectId });
    });
  }

  function planMatchesCompositionBase(
    plan: PlanRegistryIndexSnapshotResult,
    expectedPointer: CurrentPointerObservation | null,
  ): boolean {
    return expectedPointer === null
      ? plan.head === null
        && plan.snapshot.previousSnapshotId === null
        && plan.snapshot.expectedCurrentEtag === null
        && plan.snapshot.expectedHeadRevision === null
      : plan.head !== null
        && plan.head.currentEtag === expectedPointer.etag
        && plan.head.generation === expectedPointer.descriptor.generation
        && plan.head.indexPathname === expectedPointer.descriptor.indexPath
        && plan.head.indexSha256 === expectedPointer.descriptor.indexSha256
        && plan.head.descriptorHash === expectedPointer.descriptorHash
        && plan.snapshot.previousSnapshotId === plan.head.snapshotId
        && plan.snapshot.expectedCurrentEtag === plan.head.currentEtag
        && plan.snapshot.expectedHeadRevision === plan.head.revision;
  }

  async function projectOpeningDirectory(
    index: RegistryIndex,
    claimed: ClaimedRegistryRequest,
    incoming?: ReleasePublicationProjection,
  ): Promise<VerifiedOpeningDirectoryV1> {
    return composeRegistryOpeningDirectory({
      index,
      incoming: incoming === undefined ? undefined : {packageId: incoming.source.package.packageId, version: incoming.source.release.version, bytes: incoming.verifiedDocument.identity.bytes},
      beforeBatch: () => renewRegistryClaim(claimed.fence, claimed.request.claimedBy),
      readReleaseDocument: async pathname => {
        const object = await blobPlatform.publicStore.get(pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000});
        if (object === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'An exact opening directory release is unavailable');
        return readWorkshopBlobWithinLimit(object, RELEASE_DOCUMENT_MAX_CANONICAL_BYTES);
      },
    });
  }

  async function planAndSealRegistrySnapshot(input: Readonly<{
    claimed: ClaimedRegistryRequest;
    compositionBase: Awaited<ReturnType<typeof loadCompositionBase>>;
    composition: RegistryIndexPublicationCompositionV1;
    beforeIndexPublication?: (
      plan: PlanRegistryIndexSnapshotResult,
    ) => Promise<void>;
    beforeSnapshotReady?: (transaction: Transaction) => Promise<void>;
    onPhase?: (phase: RegistryExecutionPhase) => void;
  }>): Promise<RegistryPublicationSnapshotRead> {
    const {
      claimed,
      compositionBase,
      composition,
      beforeIndexPublication,
      beforeSnapshotReady,
      onPhase,
    } = input;
    const plan = await runTransaction((transaction) => (
      registryPersistence.planIndexSnapshot(transaction, {
        fence: claimed.fence,
        indexObjectId: generateId(),
        snapshotId: generateId(),
        indexSha256: composition.verifiedIndex.identity.sha256,
        indexByteLength: composition.verifiedIndex.identity.byteLength,
        openingDirectory: composition.verifiedIndex.current.openingDirectory === null ? null : { ...composition.verifiedIndex.current.openingDirectory, objectId: generateId() },
      })
    ));
    if (!planMatchesCompositionBase(plan, compositionBase.expectedPointer)) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNCERTAIN',
        'finalization',
        true,
        'Registry current pointer state requires reconciliation',
      );
    }

    onPhase?.('publish_objects');
    await beforeIndexPublication?.(plan);
    if (plan.openingDirectoryObject !== null) {
      const directoryObject = plan.openingDirectoryObject;
      if (composition.kind !== 'snapshot_renewal' || directoryObject.status !== 'verified') {
        await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
        let directory: VerifiedOpeningDirectoryV1;
        if (composition.kind === 'snapshot_renewal') {
          const object = await blobPlatform.publicStore.get(directoryObject.pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000});
          if (!object) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'Opening directory is unavailable');
          directory = await verifyOpeningDirectoryCanonicalBytes(await readWorkshopBlobWithinLimit(object, directoryObject.canonicalByteLength), {sha256: directoryObject.canonicalSha256, byteLength: directoryObject.canonicalByteLength});
        } else {
          if (composition.openingDirectory === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory is missing from the composition');
          directory = composition.openingDirectory;
        }
        if (openingDirectoryLocator(directory).pathname !== directoryObject.pathname) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory identity diverged');
        const publishedDirectory = await publishOpeningDirectoryObjectV1({store: blobPlatform.publicStore, pathname: directoryObject.pathname as ServerOwnedBlobPathname, verifiedDirectory: directory});
        await recordPublishedObject(claimed.fence, directoryObject.objectId, publishedDirectory.destination);
      }
    }

    // Renewal already verified these exact bytes while loading the durable
    // current head. Reuse the content-addressed object and only mint a fresh
    // generation/descriptor; no Blob rewrite is needed.
    if (
      composition.kind !== 'snapshot_renewal'
      || plan.indexObject.status !== 'verified'
    ) {
      await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
      const publishedIndex = await publishRegistryIndexObjectV1({
        store: blobPlatform.publicStore,
        pathname: plan.indexObject.pathname as ServerOwnedBlobPathname,
        verifiedIndex: composition.verifiedIndex,
      });
      await recordPublishedObject(
        claimed.fence,
        plan.indexObject.objectId,
        publishedIndex.destination,
      );
    }

    onPhase?.('sign');
    await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
    let descriptor: RegistrySnapshotDescriptorWireV1;
    const currentPlan = await runTransaction((transaction) => (
      registryPersistence.readSnapshot(transaction, plan.snapshot.snapshotId)
    ));
    if (currentPlan?.descriptor !== null && currentPlan?.descriptor !== undefined) {
      descriptor = currentPlan.descriptor;
    } else {
      let selectedKey: DymodSigningKey;
      try {
        selectedKey = signingKeys.getActiveSigningKey();
        descriptor = createEd25519RegistrySnapshotDescriptorSignerV1(selectedKey).sign({
          trustDomain: signingKeys.trustDomain,
          generation: plan.snapshot.generation,
          createdAtEpochMilliseconds: Date.parse(now()),
          contentBaseUrl,
          indexIdentity: {
            sha256: composition.verifiedIndex.identity.sha256,
            byteLength: composition.verifiedIndex.identity.byteLength,
          },
        }).descriptor;
      } catch (error) {
        throw serviceError(
          'REGISTRY_SIGNING_CONFIGURATION_INVALID',
          'configuration',
          false,
          'Registry signing configuration is invalid',
          { cause: error },
        );
      }
    }
    return runTransaction(async (transaction) => {
      await beforeSnapshotReady?.(transaction);
      return registryPersistence.recordSnapshotReady(transaction, {
        fence: claimed.fence,
        snapshotId: plan.snapshot.snapshotId,
        descriptorEnvelope: descriptor,
      });
    });
  }

  async function readSwitchState(
    fence: RegistryPublicationFence,
  ): Promise<RegistryPostCasReconciliationState> {
    return runTransaction((transaction) => (
      registryPersistence.readPostCasReconciliationState(transaction, fence)
    ));
  }

  function expectedPreviousPointerMatches(
    pointer: CurrentPointerObservation | null,
    state: RegistryPostCasReconciliationState,
  ): boolean {
    if (state.snapshot.previousSnapshotId === null) return pointer === null;
    const previous = state.expectedPreviousSnapshot;
    return previous?.descriptor !== null
      && previous?.descriptor !== undefined
      && pointerMatchesDescriptor(
        pointer,
        previous.descriptor,
        state.snapshot.expectedCurrentEtag,
      );
  }

  async function finalizeAfterCas(
    publicationFence: PublicationExecutionFenceV1,
    registryFence: RegistryPublicationFence,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Promise<PublicationWorkflowPublishRegistryResult> {
    const committed = await runTransaction(async (transaction) => {
      const observedRequest = await registryPersistence.readRequest(
        transaction,
        registryFence.requestId,
      );
      if (
        observedRequest === null
        || observedRequest.kind !== 'release_published'
        || observedRequest.source.kind !== 'release_published'
        || observedRequest.plannedReleaseId === null
      ) {
        throw serviceError(
          'REGISTRY_RELEASE_REQUEST_INVALID',
          'source_integrity',
          false,
          'Registry release request lineage is incomplete',
        );
      }
      const finalization = unwrapPublicationResult(
        await publicationPersistence.readFinalization(transaction, publicationFence),
      );
      unwrapPublicationResult(await publicationPersistence.lockFinalization(
        transaction,
        publicationFence,
        finalization,
      ));
      const release = publicationBusiness.projectPackageRelease(
        finalization,
        observedRequest.source.release.publishedAt,
      );

      // Package/core locks intentionally precede the Registry writer lock.
      // Moderation follows package -> request/snapshot, so reversing this order
      // would deadlock precisely in the post-CAS withdrawal race we fence.
      const state = await registryPersistence.readPostCasReconciliationState(
        transaction,
        registryFence,
      );
      if (
        state.request.requestId !== observedRequest.requestId
        || !exactCanonical(state.request.sourceEnvelope, observedRequest.sourceEnvelope)
      ) {
        throw serviceError(
          'REGISTRY_RELEASE_REQUEST_INVALID',
          'source_integrity',
          false,
          'Registry release request lineage is incomplete',
        );
      }

      const { materialized, registry: registryFinalized, completed } = unwrapPublicationResult(
        await publicationPersistence.finalizeReleasePostCas(
          transaction,
          { fence: publicationFence, release },
          () => registryPersistence.finalizePostCas(
            transaction,
            { fence: registryFence, snapshotId, currentEtag },
          ),
        ),
      );
      return Object.freeze({
        result: Object.freeze({
          releaseId: completed.releaseId,
          changed: materialized.changed || registryFinalized.changed || completed.changed,
        }),
        cleanupOutboxIds: completed.cleanupOutboxIds,
      });
    });
    for (const outboxId of committed.cleanupOutboxIds) {
      try {
        options.deferCleanupOutbox?.(outboxId);
      } catch {
        // The committed Outbox row remains available for reconciliation.
      }
    }
    return publicationBusiness.parsePublishRegistryResult({
      ...committed.result,
      recovery,
    });
  }

  async function switchPointerAndFinalize<Result>(
    registryFence: RegistryPublicationFence,
    claimedBy: string,
    finalize: (
      snapshotId: string,
      currentEtag: string,
      recovery: 'committed' | 'recovered',
    ) => Promise<Result>,
  ): Promise<Result> {
    const state = await readSwitchState(registryFence);
    const descriptor = state.snapshot.descriptor;
    if (descriptor === null || state.snapshot.status !== 'ready') {
      throw serviceError(
        'REGISTRY_SNAPSHOT_NOT_READY',
        'finalization',
        false,
        'Registry snapshot is not ready for publication',
      );
    }
    const encoded = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    );
    let observed = await readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        'recovered',
      );
    }
    if (!expectedPreviousPointerMatches(observed, state)) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNCERTAIN',
        'finalization',
        true,
        'Registry current pointer state requires reconciliation',
      );
    }

    await renewRegistryClaim(registryFence, claimedBy);
    let writeStatus: 'created' | 'swapped' | 'conflict';
    try {
      const write = state.snapshot.previousSnapshotId === null
        ? await currentPointerStore.createIfAbsent({
            body: Buffer.from(encoded.bytes),
            contentType: 'application/json',
            cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
            maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
          })
        : await currentPointerStore.compareAndSwap({
            body: Buffer.from(encoded.bytes),
            contentType: 'application/json',
            cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
            maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
            expectedEtag: state.snapshot.expectedCurrentEtag!,
          });
      writeStatus = write.status;
    } catch (error) {
      observed = await readCurrentPointer();
      if (pointerMatchesDescriptor(observed, descriptor)) {
        return finalize(
          state.snapshot.snapshotId,
          observed!.etag,
          'recovered',
        );
      }
      if (expectedPreviousPointerMatches(observed, state)) throw error;
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNCERTAIN',
        'finalization',
        true,
        'Registry current pointer state requires reconciliation',
        { cause: error },
      );
    }
    observed = await readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        writeStatus === 'conflict' ? 'recovered' : 'committed',
      );
    }
    if (expectedPreviousPointerMatches(observed, state)) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_CONFLICT',
        'infrastructure',
        true,
        'Registry current pointer update conflicted and can be retried',
      );
    }
    throw serviceError(
      'REGISTRY_CURRENT_POINTER_UNCERTAIN',
      'finalization',
      true,
      'Registry current pointer state requires reconciliation',
    );
  }

  async function confirmSucceededRequest(request: RegistryPublicationRequestRead) {
    if (request.releasePublicationId === null) {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_INVALID',
        'source_integrity',
        false,
        'Registry release request lineage is incomplete',
      );
    }
    requireReleaseRequestLineage(request, {
      releasePublicationId: request.releasePublicationId,
    });
    const state = await runTransaction((transaction) => (
      registryPersistence.readFinalizedPostCasReconciliationState(
        transaction,
        request.requestId,
      )
    ));
    if (
      state.state !== 'already_finalized'
      || state.request.requestId !== request.requestId
      || state.snapshot.status !== 'published'
      || state.snapshot.descriptor === null
      || request.plannedReleaseId === null
    ) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_UNCERTAIN',
        'finalization',
        true,
        'Registry current pointer state requires reconciliation',
      );
    }
    let verifiedIndex: VerifiedRegistryIndex;
    if (state.head?.snapshotId === state.snapshot.snapshotId) {
      verifiedIndex = (await readVerifiedCurrentIndex(
        state.head,
        state.snapshot,
      )).verifiedIndex;
    } else {
      verifiedIndex = await readVerifiedHistoricalIndex(state.snapshot);
    }
    requireReleaseVisibleInIndex(verifiedIndex.current, request);
    return publicationBusiness.parseRecoveredRegistryResult({
      releaseId: request.plannedReleaseId,
      changed: false,
      recovery: 'recovered',
    });
  }

  async function prepareRegistryPublication(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'prepareRegistryPublication'
    ]>[0],
  ): Promise<Readonly<{ registryRequestId: string }>> {
    const fence = publicationBusiness.parseExecutionFence(input.fence);
    const idempotencyKey = releaseRequestIdempotencyKey(fence);
    const prepared = await runTransaction(async (transaction) => {
      const replay = await registryPersistence.readRequestByIdempotencyKey(
        transaction,
        {
          environment: blobPlatform.environment,
          idempotencyKey,
        },
      );
      if (replay?.status === 'succeeded') {
        requireReleaseRequestLineage(replay, fence);
        return Object.freeze({
          changed: false,
          request: replay,
          releaseDocumentObject: null,
        });
      }
      const facts = await lockReleasePublicationProjectionFacts(
        transaction,
        fence,
      );
      if (replay !== null) {
        requireReleaseRequestLineage(replay, fence);
        const projection = composeReleasePublicationProjection(
          facts,
          replay.source.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(replay, projection)) {
          throw serviceError(
            'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
            'source_integrity',
            false,
            'The replayed Registry release request has different frozen facts',
          );
        }
        return Object.freeze({
          changed: false,
          request: replay,
          releaseDocumentObject: null,
        });
      }
      const nonterminal = await registryPersistence.lockNonterminalReleaseRequest(
        transaction,
        {
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          releasePublicationId: fence.releasePublicationId,
        },
      );
      if (nonterminal.status === 'reconciliation_required') {
        throw serviceError(
          'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
          'finalization',
          true,
          'Registry release request history requires reconciliation',
        );
      }
      if (nonterminal.status === 'found') {
        requireReleaseRequestLineage(nonterminal.request, fence);
        const projection = composeReleasePublicationProjection(
          facts,
          nonterminal.request.source.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(nonterminal.request, projection)) {
          throw serviceError(
            'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
            'source_integrity',
            false,
            'The nonterminal Registry release request has different frozen facts',
          );
        }
        return Object.freeze({
          changed: false,
          request: nonterminal.request,
          releaseDocumentObject: null,
        });
      }
      const projection = composeReleasePublicationProjection(facts);
      return registryPersistence.prepareRequest(transaction, {
        requestId: generateId(),
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        idempotencyKey,
        sourceChangedAt: projection.source.release.publishedAt,
        sourceEnvelope: projection.sourceEnvelope,
        packageRecordId: projection.source.package.packageRecordId,
        relatedPackageRecords: projection.finalization.relationPackageRecords,
        releaseDocumentObjectId: generateId(),
      });
    });
    return Object.freeze({ registryRequestId: prepared.request.requestId });
  }

  async function claimReleaseRequest(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'publishRegistrySnapshot'
    ]>[0],
  ) {
    const publicationFence = publicationBusiness.parseExecutionFence(input.fence);
    const existingRequest = await runTransaction((transaction) => (
      registryPersistence.readRequest(transaction, input.registryRequestId)
    ));
    if (existingRequest !== null) {
      requireReleaseRequestLineage(existingRequest, publicationFence);
    }
    if (existingRequest?.status === 'succeeded') {
      return Object.freeze({
        kind: 'succeeded' as const,
        request: existingRequest,
      });
    }
    if (existingRequest === null || existingRequest.status === 'failed') {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_UNAVAILABLE',
        'publication_terminated',
        false,
        'Registry release request is unavailable',
      );
    }

    const claimed = await claimRequest(input.registryRequestId, publicationFence);
    const request = claimed.request;
    requireReleaseRequestLineage(request, publicationFence);
    return Object.freeze({
      kind: 'claimed' as const,
      publicationFence,
      claimed: Object.freeze({ ...claimed, request }),
    });
  }

  async function sealRegistrySnapshot(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'sealRegistrySnapshot'
    ]>[0],
  ): Promise<void> {
    const request = await claimReleaseRequest(input);
    if (request.kind === 'succeeded') return;
    const { publicationFence, claimed } = request;
    const frozenReleaseSource = claimed.request.source;

    const existingSnapshot = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, claimed.request.requestId)
    ));
    if (existingSnapshot?.status === 'ready') {
      return;
    }

    const projection = await projectReleasePublication(
      publicationFence,
      claimed.request.source.release.publishedAt,
    );
    if (!releaseRequestMatchesProjection(claimed.request, projection)) {
      throw serviceError(
        'REGISTRY_RELEASE_SOURCE_DIVERGED',
        'source_integrity',
        false,
        'Frozen Registry release facts diverged during publication',
      );
    }
    const compositionBase = await loadCompositionBase();
    const composition = await composeRegistryIndexPublicationV1({
      base: compositionBase.base,
      sourceEnvelope: claimed.request.sourceEnvelope,
      resolveOpeningDirectory: index => projectOpeningDirectory(index, claimed, projection),
      frozenIndexIdentity: existingSnapshot?.status === 'building'
        ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
        : undefined,
      expectedReleaseExecutionIdentity: {
        releasePublicationId: projection.source.releasePublicationId,
        plannedReleaseId: projection.source.plannedReleaseId,
        packageRecordId: projection.source.package.packageRecordId,
        version: projection.source.release.version,
      },
    });
    if (composition.kind !== 'release_published') {
      throw serviceError(
        'REGISTRY_RELEASE_COMPOSITION_INVALID',
        'source_integrity',
        false,
        'Registry release composition produced an invalid mutation',
      );
    }

    const indexPackage = composition.verifiedIndex.current.packages.find(
      (pkg): pkg is RegistryAvailablePackageV3 => (
        pkg.availability === 'available'
        && pkg.packageId === projection.source.package.packageId
      ),
    );
    const releaseDocumentObject = await runTransaction((transaction) => (
      registryPersistence.readReleaseDocumentObject(transaction, claimed.fence)
    ));
    if (indexPackage === undefined) {
      throw serviceError(
        'REGISTRY_RELEASE_OBJECT_INVALID',
        'source_integrity',
        false,
        'Registry release object plan is incomplete',
      );
    }
    await planAndSealRegistrySnapshot({
      claimed,
      compositionBase,
      composition,
      beforeIndexPublication: async () => {
        await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
        const publishedDocument = await publishReleaseDocumentObjectV1({
          store: blobPlatform.publicStore,
          pathname: releaseDocumentObject.pathname as ServerOwnedBlobPathname,
          verifiedDocument: projection.verifiedDocument,
          indexPackage,
          releaseVersion: projection.source.release.version,
        });
        await recordPublishedObject(
          claimed.fence,
          releaseDocumentObject.objectId,
          publishedDocument.destination,
        );
      },
      beforeSnapshotReady: async (transaction) => {
        const sealFacts = await lockReleasePublicationProjectionFacts(
          transaction,
          publicationFence,
        );
        const sealProjection = composeReleasePublicationProjection(
          sealFacts,
          frozenReleaseSource.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(claimed.request, sealProjection)) {
          throw serviceError(
            'REGISTRY_RELEASE_SOURCE_DIVERGED',
            'source_integrity',
            false,
            'Frozen Registry release facts diverged before snapshot publication',
          );
        }
      },
    });
  }

  async function commitRegistrySnapshot(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'commitRegistrySnapshot'
    ]>[0],
  ): Promise<PublicationWorkflowPublishRegistryResult> {
    const request = await claimReleaseRequest(input);
    if (request.kind === 'succeeded') {
      return confirmSucceededRequest(request.request);
    }
    const { publicationFence, claimed } = request;
    const ready = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, claimed.request.requestId)
    ));
    if (ready?.status !== 'ready') {
      throw serviceError(
        'REGISTRY_SNAPSHOT_NOT_READY',
        'finalization',
        false,
        'Registry snapshot is not ready for publication',
      );
    }
    return switchPointerAndFinalize(
      claimed.fence,
      claimed.request.claimedBy,
      (snapshotId, currentEtag, recovery) => finalizeAfterCas(
        publicationFence,
        claimed.fence,
        snapshotId,
        currentEtag,
        recovery,
      ),
    );
  }

  async function publishRegistrySnapshot(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'publishRegistrySnapshot'
    ]>[0],
  ): Promise<PublicationWorkflowPublishRegistryResult> {
    await sealRegistrySnapshot(input);
    return commitRegistrySnapshot(input);
  }

  async function finalizeMetadataAfterCas(
    claimed: ClaimedRegistryRequest,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Promise<Extract<RegistryMetadataQueueDrainResult, { status: 'succeeded' }>> {
    if (claimed.request.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_METADATA_REQUEST_INVALID',
        'source_integrity',
        false,
        'The metadata drainer cannot finalize a release-owned request',
      );
    }
    const { finalized, hasMore } = await runTransaction(async (transaction) => {
      const finalizedResult = await registryPersistence.finalizePostCas(transaction, {
        fence: claimed.fence,
        snapshotId,
        currentEtag,
      });
      const queueHasMore = await registryPersistence.hasQueuedRequests(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
      });
      return Object.freeze({
        finalized: finalizedResult,
        hasMore: queueHasMore,
      });
    });
    return Object.freeze({
      status: 'succeeded',
      requestId: claimed.request.requestId,
      kind: claimed.request.kind,
      generation: finalized.generation,
      changed: finalized.changed,
      recovery,
      hasMore,
    });
  }

  async function publishClaimedMetadataRequest(
    claimed: ClaimedRegistryRequest,
  ): Promise<RegistryMetadataQueueDrainResult> {
    const kind = claimed.request.kind;
    if (kind === 'release_published') {
      throw serviceError(
        'REGISTRY_METADATA_CLAIM_INVALID',
        'source_integrity',
        false,
        'The metadata publisher claimed a release-owned request',
      );
    }
    const execution: { phase: RegistryExecutionPhase } = { phase: 'prepare' };
    try {
      const existingSnapshot = await runTransaction((transaction) => (
        registryPersistence.readSnapshotByRequest(
          transaction,
          claimed.request.requestId,
        )
      ));
      if (existingSnapshot?.status === 'ready') {
        execution.phase = 'switch_pointer';
        return switchPointerAndFinalize(
          claimed.fence,
          claimed.request.claimedBy,
          (snapshotId, currentEtag, recovery) => {
            execution.phase = 'reconcile';
            return finalizeMetadataAfterCas(
              claimed,
              snapshotId,
              currentEtag,
              recovery,
            );
          },
        );
      }

      execution.phase = 'compose';
      const compositionBase = await loadCompositionBase();
      const composition = await composeRegistryIndexPublicationV1({
        base: compositionBase.base,
        sourceEnvelope: claimed.request.sourceEnvelope,
        expectedReleaseExecutionIdentity: null,
        resolveOpeningDirectory: index => projectOpeningDirectory(index, claimed),
        frozenIndexIdentity: existingSnapshot?.status === 'building'
          ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
          : undefined,
      });
      if (composition.kind === 'release_published') {
        throw serviceError(
          'REGISTRY_METADATA_COMPOSITION_INVALID',
          'source_integrity',
          false,
          'Registry metadata composition produced a release mutation',
        );
      }
      await planAndSealRegistrySnapshot({
        claimed,
        compositionBase,
        composition,
        onPhase: (nextPhase) => { execution.phase = nextPhase; },
      });

      execution.phase = 'switch_pointer';
      return switchPointerAndFinalize(
        claimed.fence,
        claimed.request.claimedBy,
        (snapshotId, currentEtag, recovery) => {
          execution.phase = 'reconcile';
          return finalizeMetadataAfterCas(
            claimed,
            snapshotId,
            currentEtag,
            recovery,
          );
        },
      );
    } catch (error) {
      const failure = classifyFailure('publish_registry_snapshot', error).failure;
      const persistedFailure = registryPublicationFailureCodec.encode({
        code: failure.code,
        phase: execution.phase,
        retryable: failure.retryable,
      }).data;
      if (
        execution.phase === 'switch_pointer'
        || execution.phase === 'reconcile'
      ) {
        return Object.freeze({
          status: 'reconciliation_required',
          requestId: claimed.request.requestId,
          kind,
          failure: persistedFailure,
        });
      }

      try {
        await runTransaction((transaction) => (
          registryPersistence.recordPreCasFailure(transaction, {
            requestId: claimed.request.requestId,
            claimToken: claimed.fence.claimToken,
            failureEnvelope: registryFailureEnvelope(failure, execution.phase),
          })
        ));
      } catch (recordError) {
        if (
          recordError instanceof RegistryPublicationPersistenceError
          && recordError.code === 'post_cas_reconciliation_required'
        ) {
          return Object.freeze({
            status: 'reconciliation_required',
            requestId: claimed.request.requestId,
            kind,
            failure: persistedFailure,
          });
        }
        throw recordError;
      }
      return Object.freeze({
        status: 'failed',
        requestId: claimed.request.requestId,
        kind,
        failure: persistedFailure,
      });
    }
  }

  async function drainNextMetadataRequest(): Promise<RegistryMetadataQueueDrainResult> {
    const claimed = await claimNextMetadataRequest();
    if ('status' in claimed) return claimed;
    return publishClaimedMetadataRequest(claimed);
  }

  async function publishPreparedSnapshotRenewal(
    requestId: string,
  ): Promise<RegistryMetadataQueueDrainResult> {
    const claimed = await claimPreparedSnapshotRenewal(requestId);
    if ('status' in claimed) return claimed;
    return publishClaimedMetadataRequest(claimed);
  }

  function classifyFailure(
    phase: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'classifyFailure'
    ]>[0],
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure {
    if (error instanceof RegistryPublicationServiceError) {
      return Object.freeze({
        failure: publicationBusiness.parseFailure({
          code: error.code,
          classification: error.classification,
          retryable: error.retryable,
          safeMessage: error.safeMessage,
        }),
        ...(error.retryAfterMs === undefined
          ? {}
          : { retryAfterMs: error.retryAfterMs }),
      });
    }
    if (error instanceof RegistryPublicationPersistenceError) {
      const retryable = error.code === 'infrastructure'
        || error.code === 'post_cas_reconciliation_required';
      return Object.freeze({
        failure: publicationBusiness.parseFailure({
          code: retryable
            ? 'REGISTRY_PERSISTENCE_UNAVAILABLE'
            : 'REGISTRY_PERSISTENCE_STATE_INVALID',
          classification: retryable ? 'infrastructure' : 'finalization',
          retryable,
          safeMessage: retryable
            ? 'Registry persistence is temporarily unavailable'
            : 'Registry persistence rejected inconsistent frozen facts',
        }),
      });
    }
    if (
      error instanceof RegistryIndexCompositionError
      || error instanceof RegistryReleaseDocumentProjectionError
    ) {
      return Object.freeze({
        failure: publicationBusiness.parseFailure({
          code: 'REGISTRY_CONTENT_PROJECTION_INVALID',
          classification: 'source_integrity',
          retryable: false,
          safeMessage: 'Frozen release facts cannot form a valid Registry snapshot',
        }),
      });
    }
    if (error instanceof RegistryImmutableObjectPublicationError) {
      return Object.freeze({
        failure: publicationBusiness.parseFailure({
          code: 'REGISTRY_OBJECT_VERIFICATION_FAILED',
          classification: 'object_verification',
          retryable: false,
          safeMessage: 'A Registry object failed immutable identity verification',
        }),
      });
    }
    void phase;
    return publicationBusiness.classifyFinalizationFailure(error);
  }

  async function recordExecutionFailure(
    rawRecord: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'recordExecutionFailure'
    ]>[0],
  ): Promise<Exclude<
    PublicationWorkflowFailureRecordStepResultDataV2,
    PublicationWorkflowRegistryWaitResult
  >> {
    const record = publicationBusiness.parseFailureRecord(rawRecord);
    if (
      record.phase.owner !== 'registry'
      || record.address.generation === null
    ) {
      await runTransaction(async (transaction) => {
        unwrapPublicationResult(await publicationPersistence.recordFailure(
          transaction,
          {
            releasePublicationId: record.address.releasePublicationId,
            attemptId: record.address.attemptId,
            generation: record.address.generation,
            workflowRunId: record.address.workflowRunId,
            failure: record.failure,
            failedAt: now(),
          },
        ));
      });
      return Object.freeze({ status: 'recorded' });
    }
    const publicationFence = publicationBusiness.parseExecutionFence(record.address);
    const requestId = record.phase.registryRequestId ?? await runTransaction(
      async (transaction) => (
        await registryPersistence.readRequestByIdempotencyKey(transaction, {
          environment: blobPlatform.environment,
          idempotencyKey: releaseRequestIdempotencyKey(record.address),
        })
      )?.requestId ?? null,
    );

    if (requestId === null) {
      await runTransaction(async (transaction) => {
        unwrapPublicationResult(await publicationPersistence.recordFailure(
          transaction,
          {
            releasePublicationId: record.address.releasePublicationId,
            attemptId: record.address.attemptId,
            generation: record.address.generation,
            workflowRunId: record.address.workflowRunId,
            failure: record.failure,
            failedAt: now(),
          },
        ));
      });
      return Object.freeze({ status: 'recorded' });
    }

    const request = await runTransaction((transaction) => (
      registryPersistence.readRequest(transaction, requestId)
    ));
    if (request === null) {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_UNAVAILABLE',
        'infrastructure',
        true,
        'Registry release request is temporarily unavailable',
      );
    }
    requireReleaseRequestLineage(request, record.address);
    if (request.status === 'succeeded') {
      return Object.freeze({
        status: 'recovered_succeeded',
        value: await confirmSucceededRequest(request),
      });
    }
    if (request.status === 'failed') {
      await runTransaction(async (transaction) => {
        unwrapPublicationResult(await publicationPersistence.recordFailure(
          transaction,
          {
            releasePublicationId: record.address.releasePublicationId,
            attemptId: record.address.attemptId,
            generation: record.address.generation,
            workflowRunId: record.address.workflowRunId,
            failure: record.failure,
            failedAt: now(),
          },
        ));
      });
      return Object.freeze({ status: 'recorded' });
    }

    const claimed = await claimRequest(requestId, publicationFence);
    const snapshot = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    ));
    if (snapshot?.status === 'ready' && snapshot.descriptor !== null) {
      const pointer = await readCurrentPointer();
      if (pointerMatchesDescriptor(pointer, snapshot.descriptor)) {
        const recovered = await finalizeAfterCas(
          publicationFence,
          claimed.fence,
          snapshot.snapshotId,
          pointer!.etag,
          'recovered',
        );
        return Object.freeze({
          status: 'recovered_succeeded',
          value: publicationBusiness.parseRecoveredRegistryResult(recovered),
        });
      }
      const state = await readSwitchState(claimed.fence);
      if (!expectedPreviousPointerMatches(pointer, state)) {
        throw serviceError(
          'REGISTRY_CURRENT_POINTER_UNCERTAIN',
          'finalization',
          true,
          'Registry current pointer state requires reconciliation',
        );
      }
    } else {
      await readVerifiedDurableHeadPointer();
    }

    const failurePhase = snapshot === null
      ? 'prepare'
      : snapshot.status === 'building'
        ? 'publish_objects'
        : 'switch_pointer';
    await runTransaction(async (transaction) => {
      unwrapPublicationResult(await publicationPersistence.recordFailure(
        transaction,
        {
          releasePublicationId: record.address.releasePublicationId,
          attemptId: record.address.attemptId,
          generation: record.address.generation,
          workflowRunId: record.address.workflowRunId,
          failure: record.failure,
          failedAt: now(),
        },
      ));
      await registryPersistence.recordPreCasFailure(transaction, {
        requestId,
        claimToken: claimed.fence.claimToken,
        failureEnvelope: registryFailureEnvelope(record.failure, failurePhase),
      });
    });
    return Object.freeze({ status: 'recorded' });
  }

  return Object.freeze({
    prepareRegistryPublication,
    sealRegistrySnapshot,
    commitRegistrySnapshot,
    publishRegistrySnapshot,
    drainNextMetadataRequest,
    publishPreparedSnapshotRenewal,
    readMaintenanceBase,
    prepareMaintenanceRequest,
    classifyFailure,
    recordExecutionFailure,
  });
}
