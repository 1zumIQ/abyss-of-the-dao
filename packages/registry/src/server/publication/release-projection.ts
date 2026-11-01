import 'server-only';

import type { PublicationFinalizationRead } from '@daoyuan/publication/server/persistence';
import { publicationFinalizationIdentity, readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';
import { createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import { normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import {
  releaseDocumentCounts,
  WORKSHOP_COVER_ASSET_PATH,
  type ReleaseDocumentPersistedWire,
} from '@daoyuan/domain/registry/release-document';
import {
  type VerifiedRegistryCanonicalWireBytes,
  registryAvailablePackageReleaseSchemaV5,
  registryAvailablePackageSchemaV5,
  type RegistryAvailablePackageV5,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryReleasePublishedMutationV4,
  type RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain';
import { compareBinaryText } from '@daoyuan/domain/resolution';
import { buildRegistryReleaseDocumentBlobPathname, readWorkshopBlobWithinLimit, type ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

import type {
  RegistryPublicationRequestRead,
  RegistryReleasePackageProjectionRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import { projectReleaseDocumentWireV1 } from './release-document-projector';
import { encodeProjectedReleaseDocument } from './projected-document';
import {
  releaseRequestInvalid,
  serviceError,
  unwrapPublicationResult,
} from './service-failure';
import { exactCanonical } from './verified-current';

type ReleasePublicationSource = Readonly<{
  finalizationIdentity: string;
  relatedPackageRecords: PublicationFinalizationRead['relationPackageRecords'];
  source: RegistryReleasePublishedMutationV4;
  sourceEnvelope: unknown;
}>;

export type ReleasePublicationProjection = ReleasePublicationSource & Readonly<{
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<
    ReleaseDocumentPersistedWire
  >;
}>;

type LockedReleasePublicationProjectionFacts = Readonly<{
  finalization: PublicationFinalizationRead;
  defaultPublishedAt: string;
  packageProjection: RegistryReleasePackageProjectionRead;
}>;

export function projectReleaseThumbnail(
  assets: ReleaseDocumentPersistedWire['assets'],
): RegistryReleasePublishedMutationV4['release']['thumbnail'] {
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

export function releaseRequestIdempotencyKey(
  address: Readonly<{ releasePublicationId: string; attemptId: string }>,
): string {
  return `release:${address.releasePublicationId}:attempt:${address.attemptId}`;
}

export function requireReleaseVisibleInIndex(
  index: RegistryIndex,
  request: RegistryPublicationRequestRead & Readonly<{
    kind: 'release_published';
    source: Extract<RegistrySnapshotPublicationSourceReadData, {
      kind: 'release_published';
    }>;
  }>,
): void {
  const source = request.source;
  const pkg = index.packages.find((candidate): candidate is RegistryAvailablePackageV5 => (
    candidate.availability === 'available'
    && candidate.packageId === source.package.packageId
  ));
  const release = pkg?.releases.find(({ version }) => (
    version === source.release.version
  ));
  const expectedRelease = registryAvailablePackageReleaseSchemaV5.parse(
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

export function composeReleasePublicationProjection(
  facts: LockedReleasePublicationProjectionFacts,
  projectedRelease: RegistryReleasePublishedMutationV4['release'],
  frozenPublishedAt = facts.defaultPublishedAt,
): ReleasePublicationSource {
  const {
    finalization,
    packageProjection,
  } = facts;
  const lineage = finalization.build.data.buildPlan.data.sourceLineage;
  const release = { ...projectedRelease, publishedAt: frozenPublishedAt };
  const targetPackage = registryAvailablePackageSchemaV5.parse({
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
    finalizationIdentity: publicationFinalizationIdentity(finalization),
    relatedPackageRecords: finalization.relationPackageRecords,
    source: source.data as RegistryReleasePublishedMutationV4,
    sourceEnvelope: source,
  });
}

export function releaseRequestMatchesProjection(
  request: RegistryPublicationRequestRead,
  projection: ReleasePublicationSource,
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

export function requireReleaseRequestLineage(
  scope: Readonly<{ environment: string; trustDomain: string }>,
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
    request.environment !== scope.environment
    || request.trustDomain !== scope.trustDomain
    || request.kind !== 'release_published'
    || request.source.kind !== 'release_published'
    || request.releasePublicationId !== address.releasePublicationId
    || request.source.releasePublicationId !== address.releasePublicationId
    || request.plannedReleaseId === null
    || request.plannedReleaseId !== request.source.plannedReleaseId
    || request.packageRecordId !== request.source.package.packageRecordId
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
    publicationBusiness,
  } = context;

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

    return Object.freeze({
      finalization,
      defaultPublishedAt: lock.publishedAt,
      packageProjection,
    });
  }

  async function projectReleasePublication(
    fenceInput: unknown,
    frozenPublishedAt?: string,
  ): Promise<ReleasePublicationProjection> {
    const facts = await runTransaction(transaction => lockReleasePublicationProjectionFacts(transaction, fenceInput));
    const read = facts.finalization;
    const object = await blobPlatform.privateStore.get(read.artifact.pathname as ServerOwnedBlobPathname, { bodyTimeoutMs: 45_000 });
    if (object === null || object.metadata.pathname !== read.artifact.pathname
      || object.metadata.size !== read.artifact.object.byteLength
      || object.metadata.etag !== read.artifact.destination.etag
      || object.metadata.contentType !== read.artifact.destination.contentType) {
      await object?.stream.cancel();
      throw releaseRequestInvalid();
    }
    const compiled = readVerifiedPublicationArtifact(
      await readWorkshopBlobWithinLimit(object, read.artifact.object.byteLength),
      read.build.data,
      createEd25519DymodManifestVerifier(context.trustedPublicKeys),
    );
    const document = projectReleaseDocumentWireV1(read, publicationBusiness, compiled);
    const verifiedDocument = encodeProjectedReleaseDocument(document);
    const current = { ...document, schemaVersion: 3 as const,
      contentVersion: document.schemaVersion === 3 ? document.contentVersion : 1 as const,
      openingPresets: document.schemaVersion === 1 ? {} : document.openingPresets,
      ordering: normalizeWorkshopEntryOrdering({ ...document.ordering,
        openingPresetOrder: document.schemaVersion === 1 ? [] : document.ordering.openingPresetOrder }),
    };
    const lineage = read.build.data.buildPlan.data.sourceLineage;
    const release = {
      version: document.package.version, availability: 'available' as const,
      displayName: document.package.displayName, summary: document.summary, tags: document.tags,
      publishedAt: frozenPublishedAt ?? facts.defaultPublishedAt,
      contentVersion: current.contentVersion, counts: releaseDocumentCounts(current),
      dependencies: document.dependencies, conflicts: document.conflicts,
      thumbnail: projectReleaseThumbnail(document.assets), artifact: document.artifact,
      releaseDocument: {
        pathname: buildRegistryReleaseDocumentBlobPathname({ packageRecordId: lineage.packageRecordId, version: lineage.version }),
        sha256: verifiedDocument.identity.sha256, byteLength: verifiedDocument.identity.byteLength,
        mediaType: 'application/json' as const,
      },
    };
    return Object.freeze({ ...composeReleasePublicationProjection(facts, release, frozenPublishedAt), verifiedDocument });
  }

  async function recheckReleasePublication(
    transaction: Transaction,
    fenceInput: unknown,
    projection: ReleasePublicationSource,
  ): Promise<LockedReleasePublicationProjectionFacts> {
    const facts = await lockReleasePublicationProjectionFacts(transaction, fenceInput);
    if (publicationFinalizationIdentity(facts.finalization) !== projection.finalizationIdentity) {
      throw serviceError('REGISTRY_RELEASE_SOURCE_DIVERGED', 'source_integrity', false,
        'Frozen publication identities changed before Registry publication');
    }
    return facts;
  }

  return Object.freeze({
    projectReleasePublication,
    recheckReleasePublication,
  });
}

export type ReleasePublicationProjector<Transaction> = ReturnType<
  typeof createReleasePublicationProjector<Transaction>
>;
