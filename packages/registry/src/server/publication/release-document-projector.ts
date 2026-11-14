import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { createHash } from 'node:crypto';

import type { PublicationArtifactContent } from '@daoyuan/publication/server/verified-build-content';
import { sameNormalizedPrivateImageMetadata } from '@daoyuan/domain/assets';
import type {
  PublicationBuildData,
  PublicationObjectLedger,
  VerifiedPublicationObjectLedger,
} from '@daoyuan/publication/domain';
import type {
  PublicationFinalizationRead,
} from '@daoyuan/publication/server/persistence';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  encodeReleaseDocumentWireAt,
  releaseDocumentWireSchemaV1,
  type ReleaseDocument,
  type ReleaseDocumentPersistedWire,
} from '@daoyuan/domain/registry/release-document';
import { cardComponentIdSchemaV1 } from '@daoyuan/domain/resolution';
import { lowerWorkshopEntryOrdering, normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import { workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';

export type RegistryReleaseDocumentPublicationPort = Readonly<{
  decodeBuild(input: unknown, expectedHash: string): PublicationBuildData;
  canonicalIdentity(value: unknown): Readonly<{
    sha256: string;
    payloadBytes: number;
  }>;
  parseSubmissionContentEnvelope(input: unknown): StoredSubmissionContentData;
  parseObjectLedger(input: unknown): PublicationObjectLedger;
  privateStoreIdentityForEnvironment(
    environment: 'preview' | 'production',
  ): string;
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
  const digest = (value: unknown) => createHash('sha256').update(requireCanonicalJson(value)).digest('hex');
  return digest(left) === digest(right);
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
  // A backfilled submission keeps its original identity. The projector reads
  // no bodies: the signed artifact built from the verified reconstruction
  // supplies them, so the narrow check is the full check this boundary needs.
  if (
    !frozenRecordIdentityMatches(
      read.submissionContent.envelope,
      publication.canonicalIdentity(read.submissionContent.envelope),
      { sha256: read.submissionContent.hash, payloadBytes: read.submissionContent.payloadBytes },
    )
    || read.submissionContent.hash !== lineage.contentHash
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
  const content = frozenSubmissionContent;
  if (artifact.object.sha256 !== build.artifact.sha256
    || artifact.object.byteLength !== build.artifact.byteLength
    || !equalCanonical(content.package, manifest.package)
    || !equalCanonical(content.dependencies, manifest.dependencies)
    || !equalCanonical(content.conflicts, manifest.conflicts)
    || !equalCanonical(content.ordering, normalizeWorkshopEntryOrdering({ ...manifest.ordering,
      openingPresetOrder: 'openingPresetOrder' in manifest.ordering ? manifest.ordering.openingPresetOrder : [] }))
    || !equalCanonical(content.openingPresets, 'openingPresets' in manifest ? manifest.openingPresets : {})
    || !exactSet(Object.keys(content.entries), Object.keys(manifest.entries))) return fail();
  for (const [entryId, entry] of Object.entries(content.entries)) {
    const signed = manifest.entries[entryId];
    if (signed?.type !== entry.type || signed.defaultEnabled !== workshopEntryDefaultEnabled(entry)) return fail();
  }
  const blobs = new Map(manifest.blobs.map(blob => [blob.blobId, blob]));
  if (!exactSet(Object.keys(content.assets), Object.keys(manifest.assets))
    || blobs.size !== assets.length) return fail();
  for (const ledger of assets) {
    const authored = content.assets[ledger.object.assetId]!;
    const signed = manifest.assets[ledger.object.assetId];
    const blob = blobs.get(ledger.object.blobId);
    if (signed?.label !== authored.label || signed.path !== authored.path
      || signed.blobId !== authored.blobId
      || !sameNormalizedPrivateImageMetadata(authored.source, ledger.object)
      || blob?.url !== ledger.destination.url
      || blob.sha256 !== ledger.object.sha256 || blob.byteLength !== ledger.object.byteLength
      || blob.width !== ledger.object.width || blob.height !== ledger.object.height
      || blob.mimeType !== ledger.object.mimeType) return fail();
  }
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
  compiled: PublicationArtifactContent,
): ReleaseDocumentPersistedWire {
  try {
    const frozen = requireFrozenPublicationFacts(read, publication);
    const content = frozen.submissionContent.data;
    const assetsById = new Map(frozen.assets.map((asset) => [asset.object.assetId, asset]));
    const signed = frozen.build.data.signedManifest.manifest;
    const fileByPath = new Map(signed.payload.files.map(file => [file.path, file]));
    const checkFile = (path: string, text: string) => {
      const file = fileByPath.get(path);
      if (file?.sha256 !== createHash('sha256').update(text).digest('hex')
        || file.byteLength !== Buffer.byteLength(text)) return fail();
      fileByPath.delete(path);
    };
    if (!exactSet(Object.keys(compiled.entries), Object.keys(signed.payload.entries))) return fail();
    for (const [entryId, entry] of Object.entries(compiled.entries)) {
      const index = signed.payload.entries[entryId]!;
      if (entry.type !== index.type || entry.defaultEnabled !== index.defaultEnabled) return fail();
      checkFile(index.path, requireCanonicalJson(entry.content));
    }
    if (compiled.readme !== null) checkFile('README.md', compiled.readme);
    for (const [path, text] of Object.entries(compiled.styles)) checkFile(path, text);
    if (fileByPath.size !== 0) return fail();
    const assets = Object.fromEntries(Object.entries(content.assets).map(
      ([assetId, contentAsset]) => {
        const releaseAsset = assetsById.get(assetId);
        if (releaseAsset === undefined) return fail();
        const metadata = releaseAsset.object;
        return [assetId, {
          label: contentAsset.label,
          path: contentAsset.path,
          pathname: releaseAsset.pathname,
          normalizerVersion: metadata.normalizerVersion,
          blobId: metadata.blobId,
          sha256: metadata.sha256,
          byteLength: metadata.byteLength,
          mediaType: metadata.mimeType,
          width: metadata.width,
          height: metadata.height,
          blurDataURL: metadata.blurDataURL,
        }];
      },
    ));

    const document = {
      package: content.package,
      summary: content.summary,
      tags: content.tags,
      artifact: {
        sha256: frozen.artifact.object.sha256,
        byteLength: frozen.artifact.object.byteLength,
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
    // tag, so it never re-chooses an already signed build's identity. Its
    // asset pathnames are the verified ledger's, in the layout that Manifest
    // version signs: package-shared for v4, release-keyed before it.
    const { manifest } = frozen.build.data.signedManifest;
    if (manifest.schemaVersion !== 1) {
      return encodeReleaseDocumentWireAt(manifest.schemaVersion, {
        ...document,
        schemaVersion: manifest.schemaVersion === 4 ? 4 : 3,
        contentVersion: manifest.schemaVersion === 2 ? 1 : manifest.payload.contentVersion,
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
