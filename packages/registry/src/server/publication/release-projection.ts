import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import 'server-only';

import type {
  PublicationFence,
  PublicationFinalizationCheckpoint,
  PublicationFinalizationFacts,
  PublicationFinalizationRead,
} from '@daoyuan/publication/server/persistence';
import {
  publicationFinalizationCheckpoint,
  publicationFinalizationIdentity,
  readVerifiedPublicationArtifact,
} from '@daoyuan/publication/server/verified-build-content';
import { createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import {
  decodeReleaseDocumentWire,
  releaseDocumentCounts,
  type ReleaseDocumentPersistedWire,
} from '@daoyuan/domain/registry/release-document';
import { releaseThumbnailAsset } from '@daoyuan/domain/dymod/release-root-policy';
import {
  projectRegistryWithdrawnPackageV1,
  registryAvailablePackageSchemaV6,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryReleasePublishedMutationV5,
} from '@daoyuan/registry/domain/snapshot-publication';
import { buildRegistryReleaseDocumentBlobPathname, readWorkshopBlobWithinLimit, type ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import type {
  RegistryPublicationRequestRead,
  RegistryReleasePackageAuthorityBase,
  RegistryReleasePublicationRequestRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import { projectReleaseDocumentWireV1 } from './release-document-projector';
import { encodeProjectedReleaseDocument, type ProjectedReleaseDocument } from './projected-document';
import {
  releaseRequestInvalid,
  serviceError,
  unwrapPublicationResult,
} from './service-failure';
import { awaitPort } from '@daoyuan/effect-kit/ports';

type ReleasePublicationSource = Readonly<{
  relatedPackageRecords: PublicationFinalizationFacts['relationPackageRecords'];
  source: RegistryReleasePublishedMutationV5;
  sourceEnvelope: unknown;
}>;

export type ReleasePublicationProjection = ReleasePublicationSource & Readonly<{
  /** The identity this projection read and the facts its locked rechecks need. */
  finalization: PublicationFinalizationCheckpoint;
  /** Sealed in this invocation; the upload consumes these exact bytes. */
  verifiedDocument: ProjectedReleaseDocument;
}>;

type LockedReleasePublicationProjectionFacts = Readonly<{
  finalization: PublicationFinalizationFacts;
  defaultPublishedAt: string;
  packageProjection: RegistryReleasePackageAuthorityBase;
}>;

export function projectReleaseThumbnail(
  assets: ReleaseDocumentPersistedWire['assets'],
): RegistryReleasePublishedMutationV5['release']['thumbnail'] {
  const selected = releaseThumbnailAsset(assets);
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

export function releaseRequestIdempotencyKey(
  address: Readonly<{ releasePublicationId: string; attemptId: string }>,
): string {
  return `release:${address.releasePublicationId}:attempt:${address.attemptId}`;
}

export function composeReleasePublicationProjection(
  facts: LockedReleasePublicationProjectionFacts,
  projectedRelease: Omit<RegistryReleasePublishedMutationV5['release'], 'publishedAt'>,
  frozenPublishedAt = facts.defaultPublishedAt,
): ReleasePublicationSource {
  const {
    finalization,
    packageProjection,
  } = facts;
  const lineage = finalization.build.data.buildPlan.data.sourceLineage;
  const release = { ...projectedRelease, publishedAt: frozenPublishedAt };
  const targetPackage = registryAvailablePackageSchemaV6.parse({
    packageId: packageProjection.package.packageId,
    type: packageProjection.package.type,
    availability: 'available',
    publisher: packageProjection.package.publisher,
    releases: [release, ...packageProjection.releases],
  });
  const source = registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId: lineage.releasePublicationId,
    plannedReleaseId: finalization.build.data.buildPlan.data.plannedReleaseId,
    package: packageProjection.package,
    release,
    targetPackage,
    publisherAuthority: packageProjection.publisherAuthority,
  });
  return Object.freeze({
    relatedPackageRecords: finalization.relationPackageRecords,
    source: source.data as RegistryReleasePublishedMutationV5,
    sourceEnvelope: source,
  });
}

export function releaseRequestMatchesProjection(
  request: RegistryPublicationRequestRead,
  projection: ReleasePublicationSource,
): boolean {
  if (request.kind !== 'release_published') return false;
  // The request freezes the new release and package identity. Older release
  // availability and publisher presentation are read from current authority so
  // a delayed release cannot overwrite an already-applied metadata change.
  const immutable = (source: RegistryReleasePublishedMutationV5) => ({
    releasePublicationId: source.releasePublicationId,
    plannedReleaseId: source.plannedReleaseId,
    packageRecordId: source.package.packageRecordId,
    packageId: source.package.packageId,
    packageType: source.package.type,
    publisherId: source.package.publisher?.publisherId ?? null,
    release: source.release,
    history: projectRegistryWithdrawnPackageV1(source.targetPackage),
  });
  return canonicalJsonEquals(immutable(request.source), immutable(projection.source));
}

export function requireReleaseRequestLineage(
  scope: Readonly<{ environment: string; trustDomain: string }>,
  request: RegistryPublicationRequestRead,
  address: Readonly<{ releasePublicationId: string }>,
): asserts request is RegistryReleasePublicationRequestRead {
  if (
    request.environment !== scope.environment
    || request.trustDomain !== scope.trustDomain
    || request.kind !== 'release_published'
    || request.releasePublicationId !== address.releasePublicationId
  ) {
    throw releaseRequestInvalid();
  }
}

/** Locks and projects frozen release facts for Registry publication. */
export function createReleasePublicationProjector<Transaction>(
  context: RegistryPublicationContext<Transaction>,
) {
  const {
    registryPersistence,
    publicationPersistence,
    runTransaction,
    blobPlatform,
  } = context;

  /** Rechecks mutable eligibility for facts this invocation already verified. */
  const lockReleasePublication = Effect.fn('registry.publication.lock-release-publication')(function* (
    transaction: Transaction,
    fence: PublicationFence,
    finalization: PublicationFinalizationFacts,
  ): Effect.fn.Return<string, unknown> {
    yield* unwrapPublicationResult(
      (yield* awaitPort(publicationPersistence.lockCurrentEligibility(
        transaction,
        fence,
        finalization,
      ))),
    );
    const lock = yield* unwrapPublicationResult(
      (yield* awaitPort(publicationPersistence.lockFinalization(
        transaction,
        fence,
        finalization,
      ))),
    );
    return lock.publishedAt;
  });

  const readPackageFacts = Effect.fn('registry.publication.read-package-facts')(function* (
    transaction: Transaction,
    finalization: PublicationFinalizationFacts,
    defaultPublishedAt: string,
  ): Effect.fn.Return<LockedReleasePublicationProjectionFacts, unknown> {
    const lineage = finalization.build.data.buildPlan.data.sourceLineage;
    const packageProjection = yield* awaitPort(registryPersistence.readReleasePackageProjection(
      transaction,
      {
        packageRecordId: lineage.packageRecordId,
        environment: blobPlatform.environment,
      },
    ));
    if (
      packageProjection.package.packageId !== lineage.packageId
      || packageProjection.availability !== 'available'
    ) {
      throw serviceError(
        'REGISTRY_RELEASE_PACKAGE_INVALID',
        'source_integrity',
        false,
        'The Registry package projection is incomplete',
      );
    }

    return Object.freeze({
      finalization,
      defaultPublishedAt,
      packageProjection,
    });
  });

  const readLockedRelease = Effect.fn('registry.publication.read-locked-release')(function* (transaction: Transaction, fence: PublicationFence) {
    const read = yield* unwrapPublicationResult((yield* awaitPort(publicationPersistence.readFinalization(transaction, fence))));
    const publishedAt = yield* lockReleasePublication(transaction, fence, read);
    return { read, publishedAt };
  });

  const projectReleaseDescriptor = Effect.fn('registry.publication.project-release-descriptor')(function* (read: PublicationFinalizationRead) {
    const object = yield* awaitPort(blobPlatform.privateStore.get(read.artifact.pathname as ServerOwnedBlobPathname, { bodyTimeoutMs: 45_000 }));
    if (object === null || object.metadata.pathname !== read.artifact.pathname
      || object.metadata.size !== read.artifact.object.byteLength
      || object.metadata.etag !== read.artifact.destination.etag
      || object.metadata.contentType !== read.artifact.destination.contentType) {
      yield* awaitPort(object?.stream.cancel());
      return yield* Effect.fail(releaseRequestInvalid());
    }
    const compiled = readVerifiedPublicationArtifact(
      (yield* awaitPort(readWorkshopBlobWithinLimit(object, read.artifact.object.byteLength))),
      read.build.data,
      createEd25519DymodManifestVerifier(context.trustedPublicKeys),
    );
    const document = projectReleaseDocumentWireV1(read, compiled);
    const verifiedDocument = encodeProjectedReleaseDocument(document);
    // Read as current, as a verifier of the document will: entries signed
    // without operations are additions, and counts include replacements.
    const current = decodeReleaseDocumentWire(document);
    const lineage = read.build.data.buildPlan.data.sourceLineage;
    const release = {
      version: document.package.version, availability: 'available' as const,
      displayName: document.package.displayName, summary: document.summary, tags: document.tags,
      contentVersion: current.contentVersion, counts: releaseDocumentCounts(current),
      dependencies: document.dependencies, conflicts: document.conflicts,
      thumbnail: projectReleaseThumbnail(document.assets), artifact: document.artifact,
      releaseDocument: {
        pathname: buildRegistryReleaseDocumentBlobPathname({ packageRecordId: lineage.packageRecordId, version: lineage.version }),
        sha256: verifiedDocument.identity.sha256, byteLength: verifiedDocument.identity.byteLength,
        mediaType: 'application/json' as const,
      },
    };
    return { release, verifiedDocument };
  });

  const prepareReleaseDescriptor = Effect.fn('registry.publication.prepare-release-descriptor')(function* (fence: PublicationFence) {
    const { read } = yield* awaitPort(runTransaction((transaction) => runPromise(readLockedRelease(transaction, fence))));
    const { release } = yield* projectReleaseDescriptor(read);
    return { release, finalization: publicationFinalizationCheckpoint(read) };
  });

  const projectReleasePublication = Effect.fn('registry.publication.project-release-publication')(function* (
    fence: PublicationFence,
    frozenPublishedAt?: string,
  ): Effect.fn.Return<ReleasePublicationProjection, unknown> {
    const { read, facts } = yield* awaitPort(runTransaction(transaction => runPromise(Effect.gen(function* () {
      const { read, publishedAt } = yield* readLockedRelease(transaction, fence);
      return { read, facts: (yield* readPackageFacts(transaction, read, publishedAt)) };
    }))));
    const { release, verifiedDocument } = yield* projectReleaseDescriptor(read);
    // Keep only the small checkpoint: the verified read and its payloads are
    // not retained past this projection.
    return Object.freeze({
      ...composeReleasePublicationProjection(facts, release, frozenPublishedAt),
      finalization: publicationFinalizationCheckpoint(read),
      verifiedDocument,
    });
  });

  /**
   * Rechecks, under lock, that the immutable identities still equal those the
   * projection read, before mutable eligibility is checked from its facts.
   */
  const recheckReleasePublication = Effect.fn('registry.publication.recheck-release-publication')(function* (
    transaction: Transaction,
    fence: PublicationFence,
    expected: PublicationFinalizationCheckpoint,
  ): Effect.fn.Return<LockedReleasePublicationProjectionFacts, unknown> {
    const relocked = yield* unwrapPublicationResult(
      (yield* awaitPort(publicationPersistence.relockFinalization(transaction, fence, expected.build))),
    );
    if (publicationFinalizationIdentity(relocked) !== expected.identity) {
      throw serviceError('REGISTRY_RELEASE_SOURCE_DIVERGED', 'source_integrity', false,
        'Frozen publication identities changed before Registry publication');
    }
    const publishedAt = yield* lockReleasePublication(transaction, fence, expected);
    return yield* readPackageFacts(transaction, expected, publishedAt);
  });

  return Object.freeze({
    prepareReleaseDescriptor,
    projectReleasePublication,
    recheckReleasePublication,
  });
}

export type ReleasePublicationProjector<Transaction> = ReturnType<
  typeof createReleasePublicationProjector<Transaction>
>;
