import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import 'server-only';

import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { createHash } from 'node:crypto';

import type { PublicationArtifactContent } from '@daoyuan/publication/server/verified-build-content';
import { sameNormalizedPrivateImageMetadata } from '@daoyuan/domain/assets';
import type {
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
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import {
  lowerWorkshopEntryOperations,
  lowerWorkshopEntryOrdering,
  normalizeWorkshopEntryOrdering,
} from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';

export type RegistryReleaseDocumentPublicationPort = Readonly<{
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

/**
 * `read` is a PublicationFinalizationRead: readFinalization identity-checked
 * and decoded its build and submission envelopes (VerifiedPublicationEnvelope)
 * in the same projectReleasePublication call. This projector checks those
 * facts against one another, not the envelopes against their data.
 */
function requireFrozenPublicationFacts(
  read: PublicationFinalizationRead,
  publication: RegistryReleaseDocumentPublicationPort,
): PublicationFinalizationRead {
  const build = read.build.data;
  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  // A backfilled submission keeps its original identity, which the read
  // verified. The projector reads no bodies: the signed artifact built from
  // the verified reconstruction supplies them.
  if (read.submissionContent.hash !== lineage.contentHash) return fail();
  const content = read.submissionContent.data;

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
      Object.keys(content.assets),
    )
  ) {
    return fail();
  }

  const assetsByOrdinal = [...assets].sort((left, right) => (
    left.ordinal - right.ordinal
  ));
  const expectedAssetIds = Object.keys(content.assets).sort();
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
  if (artifact.object.sha256 !== build.artifact.sha256
    || artifact.object.byteLength !== build.artifact.byteLength
    || !canonicalJsonEquals(content.package, manifest.package)
    || !canonicalJsonEquals(content.dependencies, manifest.dependencies)
    || !canonicalJsonEquals(content.conflicts, manifest.conflicts)
    || !canonicalJsonEquals(content.ordering, normalizeWorkshopEntryOrdering({ ...manifest.ordering,
      openingPresetOrder: 'openingPresetOrder' in manifest.ordering ? manifest.ordering.openingPresetOrder : [] }))
    || !canonicalJsonEquals(content.openingPresets, 'openingPresets' in manifest ? manifest.openingPresets : {})
    || !exactSet(Object.keys(content.entries), Object.keys(manifest.entries))) return fail();
  for (const [entryId, entry] of Object.entries(content.entries)) {
    const signed = manifest.entries[entryId];
    if (signed?.type !== entry.type) return fail();
    // A replacement is signed as one, with no switch of its own; an addition
    // restates its authored default.
    if (isWorkshopReplacementEntry(entry) || isWorkshopReplacementEntry(signed)) {
      if (!isWorkshopReplacementEntry(entry) || !isWorkshopReplacementEntry(signed)) return fail();
    } else if (signed.defaultEnabled !== workshopEntryDefaultEnabled(entry)) return fail();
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
  ].filter((targetId) => workshopPackageTypeOf(targetId) !== undefined))];
  if (!exactSet(
    Object.keys(read.relationPackageRecords),
    expectedPackageRelationTargets,
  )) {
    return fail();
  }

  return Object.freeze({ ...read, artifact, assets });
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
      if (entry.type !== index.type) return fail();
      if (entry.operation === 'replace') {
        // A replacement's signed document is its target and ordered patch.
        if (!isWorkshopReplacementEntry(index)) return fail();
        checkFile(index.path, requireCanonicalJson(workshopReplacementDocument(entry)));
        continue;
      }
      if (isWorkshopReplacementEntry(index) || entry.defaultEnabled !== index.defaultEnabled) return fail();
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
      // Compiled entries pair each kind with its published body, or a
      // replacement with its target and published patch; the encoder
      // validates them and states operations from entry-content 4 onward.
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
    const {openingPresets, ordering: currentOrdering, entries: currentEntries, ...historical} = document;
    // Manifest v1 signed entry-content 1, which has no operations.
    const entries = lowerWorkshopEntryOperations(currentEntries, 1);
    if (entries === null || lowerWorkshopEntryOrdering(currentOrdering, 1) === null) return fail();
    if (Object.keys(openingPresets).length > 0 || currentOrdering.openingPresetOrder.length > 0) return fail();
    const ordering = {worldbookOrder: currentOrdering.worldbookOrder, regexOrder: currentOrdering.regexOrder, styleOrder: currentOrdering.styleOrder};
    return releaseDocumentWireSchemaV1.parse({...historical, entries, schemaVersion: 1, ordering});
  } catch (error) {
    if (error instanceof RegistryReleaseDocumentProjectionError) throw error;
    throw new RegistryReleaseDocumentProjectionError({ cause: error });
  }
}
