import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { requireSignedCompiledDymodContent } from '@daoyuan/domain/dymod/compiler';
import type {
  PackageReleasePrivateData,
  PublicationBuildData,
  PublicationObjectLedger,
  VerifiedPublicationObjectLedger,
} from '@daoyuan/publication/domain';
import type {
  PublicationFinalizationRead,
} from '@daoyuan/publication/server/persistence';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
} from '@daoyuan/registry/domain';
import {
  ReleaseDocumentSchemaVersion,
} from '@daoyuan/domain/registry/snapshot';
import {
  encodeReleaseDocumentWireAt,
  releaseDocumentWireSchemaV1,
  type ReleaseDocument,
  type ReleaseDocumentPersistedWire,
} from '@daoyuan/domain/registry/release-document';
import { cardComponentIdSchemaV1 } from '@daoyuan/domain/resolution';
import { lowerWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import type { SubmissionContentData } from '@daoyuan/domain/submission/content';

export type RegistryReleaseDocumentPublicationPort = Readonly<{
  decodeBuild(input: unknown, expectedHash: string): PublicationBuildData;
  canonicalIdentity(value: unknown): Readonly<{
    sha256: string;
    payloadBytes: number;
  }>;
  parseSubmissionContentEnvelope(input: unknown): SubmissionContentData;
  parseObjectLedger(input: unknown): PublicationObjectLedger;
  privateStoreIdentityForEnvironment(
    environment: 'preview' | 'production',
  ): string;
  projectPackageRelease(
    read: PublicationFinalizationRead,
    publishedAt: string,
  ): PackageReleasePrivateData;
}>;

export class RegistryReleaseDocumentProjectionError extends Error {
  readonly code = 'REGISTRY_RELEASE_DOCUMENT_PROJECTION_INVALID' as const;

  constructor(options?: ErrorOptions) {
    super('Verified publication facts cannot form a ReleaseDocument', options);
    this.name = 'RegistryReleaseDocumentProjectionError';
  }
}

function fail(): never {
  throw new RegistryReleaseDocumentProjectionError();
}

function equalCanonical(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function parseVerifiedArtifact(
  input: PublicationFinalizationRead['artifact'],
  publication: RegistryReleaseDocumentPublicationPort,
): PublicationFinalizationRead['artifact'] {
  const ledger = publication.parseObjectLedger(input);
  if (
    ledger.status !== 'verified'
    || ledger.object.kind !== 'artifact'
    || ledger.store !== 'private'
    || ledger.destination?.store !== 'private'
  ) {
    return fail();
  }
  return ledger as PublicationFinalizationRead['artifact'];
}

function parseVerifiedAsset(
  input: PublicationFinalizationRead['assets'][number],
  publication: RegistryReleaseDocumentPublicationPort,
): PublicationFinalizationRead['assets'][number] {
  const ledger = publication.parseObjectLedger(input);
  if (
    ledger.status !== 'verified'
    || ledger.object.kind !== 'asset'
    || ledger.store !== 'public'
    || ledger.destination?.store !== 'public'
  ) return fail();
  return ledger as PublicationFinalizationRead['assets'][number];
}

function exactSet(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return leftSet.size === left.length
    && rightSet.size === right.length
    && leftSet.size === rightSet.size
    && [...leftSet].every((value) => rightSet.has(value));
}

function requireFrozenPublicationFacts(
  read: PublicationFinalizationRead,
  publication: RegistryReleaseDocumentPublicationPort,
): PublicationFinalizationRead {
  const build = publication.decodeBuild(
    read.build.envelope,
    read.build.hash,
  );
  if (!equalCanonical(build, read.build.data)) return fail();

  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  const submissionIdentity = publication.canonicalIdentity(
    read.submissionContent.envelope,
  );
  if (
    submissionIdentity.sha256 !== read.submissionContent.hash
    || submissionIdentity.payloadBytes !== read.submissionContent.payloadBytes
    || submissionIdentity.sha256 !== lineage.contentHash
  ) {
    return fail();
  }
  const frozenSubmissionContent = publication.parseSubmissionContentEnvelope(
    read.submissionContent.envelope,
  );
  if (!equalCanonical(frozenSubmissionContent, read.submissionContent.data)) {
    return fail();
  }

  const artifact = parseVerifiedArtifact(read.artifact, publication);
  const assets = Object.freeze(
    read.assets.map((asset) => parseVerifiedAsset(asset, publication)),
  );
  const ledgers: readonly VerifiedPublicationObjectLedger[] = [
    ...assets,
    artifact,
  ];
  const expectedObjectIds = [build.artifactObjectId, ...build.assetObjectIds];
  if (
    !exactSet(ledgers.map(({ objectId }) => objectId), expectedObjectIds)
    || !exactSet(
      assets.map(({ object }) => object.assetId),
      Object.keys(read.submissionContent.data.assets),
    )
  ) {
    return fail();
  }

  const assetsByOrdinal = [...assets].sort((left, right) => (
    left.ordinal - right.ordinal
  ));
  const expectedAssetIds = Object.keys(read.submissionContent.data.assets).sort();
  if (
    assetsByOrdinal.some((ledger, ordinal) => (
      ledger.ordinal !== ordinal
      || ledger.object.assetId !== expectedAssetIds[ordinal]
    ))
    || artifact.ordinal !== assets.length
  ) {
    return fail();
  }

  for (const ledger of ledgers) {
    if (
      ledger.releasePublicationId !== lineage.releasePublicationId
      || ledger.buildPlanHash !== build.buildPlanHash
      || ledger.objectInventoryHash !== build.objectInventoryHash
      || ledger.owner.packageRecordId !== lineage.packageRecordId
      || ledger.owner.packageId !== lineage.packageId
      || ledger.owner.version !== lineage.version
      || ledger.environment !== plan.environment
      || ledger.storeIdentity !== (
        ledger.store === 'public'
          ? plan.publicStoreIdentity
          : publication.privateStoreIdentityForEnvironment(plan.environment)
      )
      || ledger.publicOrigin !== plan.publicOrigin
    ) {
      return fail();
    }
  }

  const manifest = build.signedManifest.manifest.payload;
  const expectedPackageRelationTargets = [...new Set([
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.conflicts),
  ].filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success))];
  if (!exactSet(
    Object.keys(read.relationPackageRecords),
    expectedPackageRelationTargets,
  )) {
    return fail();
  }

  return Object.freeze({
    ...read,
    build: Object.freeze({ ...read.build, data: build }),
    submissionContent: Object.freeze({
      ...read.submissionContent,
      data: frozenSubmissionContent,
    }),
    artifact,
    assets,
  });
}

/**
 * Deterministically projects the same verified pre-PackageRelease facts used
 * by finalization into the public, non-binary release wire. No mutable source
 * or provider URL is allowed to replace a frozen public object identity.
 */
export function projectReleaseDocumentWireV1(
  read: PublicationFinalizationRead,
  publication: RegistryReleaseDocumentPublicationPort,
): ReleaseDocumentPersistedWire {
  try {
    const frozen = requireFrozenPublicationFacts(read, publication);
    // This canonical projector closes manifest, authoring, relation, entry,
    // artifact, and asset inventories before any public field is selected.
    const release = publication.projectPackageRelease(
      frozen,
      frozen.build.data.builtAt,
    );
    const content = publication.parseSubmissionContentEnvelope(release.authoringSnapshot.data.content);
    const assetsById = new Map(release.assets.map((asset) => [asset.assetId, asset]));
    const compiled = requireSignedCompiledDymodContent({
      submissionContent: frozen.submissionContent.data,
      verifiedPublicBlobs: release.assets.map((asset) => ({
        blobId: asset.blobId,
        url: asset.url,
        sha256: asset.sha256,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        byteLength: asset.byteLength,
      })),
    }, frozen.build.data.buildPlan.data.buildProfile.contentCompiler,
    frozen.build.data.signedManifest.manifest);
    const assets = Object.fromEntries(Object.entries(content.assets).map(
      ([assetId, contentAsset]) => {
        const releaseAsset = assetsById.get(assetId);
        if (releaseAsset === undefined) return fail();
        return [assetId, {
          label: contentAsset.label,
          path: contentAsset.path,
          pathname: releaseAsset.pathname,
          normalizerVersion: releaseAsset.normalizerVersion,
          blobId: releaseAsset.blobId,
          sha256: releaseAsset.sha256,
          byteLength: releaseAsset.byteLength,
          mediaType: releaseAsset.mimeType,
          width: releaseAsset.width,
          height: releaseAsset.height,
          blurDataURL: releaseAsset.blurDataURL,
        }];
      },
    ));

    const document = {
      schemaVersion: ReleaseDocumentSchemaVersion,
      package: content.package,
      summary: content.summary,
      tags: content.tags,
      artifact: {
        sha256: release.artifact.sha256,
        byteLength: release.artifact.byteLength,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      // Compiled bodies pair each kind with its published body; the encoder validates them.
      entries: compiled.entries as ReleaseDocument['entries'],
      openingPresets: content.openingPresets,
      ordering: content.ordering,
      readme: compiled.readme,
      styles: compiled.styles,
      assets,
    };
    // The document follows the signed Manifest's version and entry-content
    // tag, so it never re-chooses an already signed build's identity.
    const { manifest } = frozen.build.data.signedManifest;
    if (manifest.schemaVersion !== 1) {
      return encodeReleaseDocumentWireAt(manifest.schemaVersion, {
        ...document,
        contentVersion: manifest.schemaVersion === 3 ? manifest.payload.contentVersion : 1,
      });
    }
    const {openingPresets, ordering: currentOrdering, ...historical} = document;
    if (lowerWorkshopEntryOrdering(currentOrdering, 1) === null) return fail();
    if (Object.keys(openingPresets).length > 0 || currentOrdering.openingPresetOrder.length > 0) return fail();
    const ordering = {worldbookOrder: currentOrdering.worldbookOrder, regexOrder: currentOrdering.regexOrder, styleOrder: currentOrdering.styleOrder};
    return releaseDocumentWireSchemaV1.parse({...historical, schemaVersion: 1, ordering});
  } catch (error) {
    if (error instanceof RegistryReleaseDocumentProjectionError) throw error;
    throw new RegistryReleaseDocumentProjectionError({ cause: error });
  }
}
