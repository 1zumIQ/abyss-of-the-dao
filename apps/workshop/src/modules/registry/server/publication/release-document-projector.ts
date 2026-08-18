import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { projectPublishedWorldbookEntityV1 } from '@/modules/content/domain';
import type {
  PackageReleasePrivateDataV3,
  PublicationBuildDataV1,
  PublicationObjectLedgerDataV2,
  VerifiedPublicationObjectLedgerDataV2,
} from '@/modules/publication/domain';
import type {
  PublicationFinalizationRead,
} from '@/modules/publication/server/persistence';
import {
  ReleaseDocumentSchemaVersion,
  releaseDocumentWireSchemaV2,
  type ReleaseDocumentWireV2,
} from '@/modules/registry/domain';
import { cardComponentIdSchemaV1 } from '@/modules/resolution/domain';
import type { SubmissionContentDataV1 } from '@/modules/validation/domain';

export type RegistryReleaseDocumentPublicationPort = Readonly<{
  decodeBuild(input: unknown, expectedHash: string): PublicationBuildDataV1;
  canonicalIdentity(value: unknown): Readonly<{
    sha256: string;
    payloadBytes: number;
  }>;
  parseSubmissionContentEnvelope(input: unknown): SubmissionContentDataV1;
  parseObjectLedger(input: unknown): PublicationObjectLedgerDataV2;
  privateStoreIdentityForEnvironment(
    environment: 'preview' | 'production',
  ): string;
  projectPackageRelease(
    read: PublicationFinalizationRead,
    publishedAt: string,
  ): PackageReleasePrivateDataV3;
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
    || ledger.object.sha256 === null
    || ledger.object.byteLength === null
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
  const ledgers: readonly VerifiedPublicationObjectLedgerDataV2[] = [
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
export function projectReleaseDocumentWireV2(
  read: PublicationFinalizationRead,
  publication: RegistryReleaseDocumentPublicationPort,
): ReleaseDocumentWireV2 {
  try {
    const frozen = requireFrozenPublicationFacts(read, publication);
    // This canonical projector closes manifest, authoring, relation, entry,
    // artifact, and asset inventories before any public field is selected.
    const release = publication.projectPackageRelease(
      frozen,
      frozen.build.data.builtAt,
    );
    const content = release.authoringSnapshot.data.content.data;
    const entriesById = new Map(release.entries.map((entry) => [entry.entryId, entry]));
    const assetsById = new Map(release.assets.map((asset) => [asset.assetId, asset]));

    const entries = Object.fromEntries(Object.entries(content.entries).map(
      ([entryId, entry]) => {
        const releaseEntry = entriesById.get(entryId);
        if (releaseEntry === undefined || releaseEntry.kind !== entry.type) return fail();
        const projectedContent = entry.type === 'regex'
          ? entry.content
          : projectPublishedWorldbookEntityV1(entry.content, (assetId) => {
            const releaseAsset = assetsById.get(assetId);
            if (releaseAsset === undefined) return fail();
            return releaseAsset.url;
          }).content;
        return [entryId, {
          type: entry.type,
          defaultEnabled: releaseEntry.defaultEnabled,
          content: projectedContent,
        }];
      },
    ));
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

    return releaseDocumentWireSchemaV2.parse({
      schemaVersion: ReleaseDocumentSchemaVersion,
      package: content.package,
      summary: content.summary,
      artifact: {
        sha256: release.artifact.sha256,
        byteLength: release.artifact.byteLength,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      entries,
      ordering: content.ordering,
      readme: content.readme,
      styles: content.styles,
      assets,
    });
  } catch (error) {
    if (error instanceof RegistryReleaseDocumentProjectionError) throw error;
    throw new RegistryReleaseDocumentProjectionError({ cause: error });
  }
}
