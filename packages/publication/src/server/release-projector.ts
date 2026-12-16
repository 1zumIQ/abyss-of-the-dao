import 'server-only';

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry, workshopEntryOrderGroup } from '@daoyuan/domain/entry-content/facts';
import { cardComponentIdSchema, DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  packageReleaseEntryOrdinal,
  packageReleaseEntrySortKey,
  packageReleasePrivateDataSchema,
  type PackageReleasePrivateData,
  type PackageReleaseEntry,
  type PackageReleaseRelationV1,
} from '@daoyuan/publication/domain';

import { createPackageReleaseAuthoringSnapshot } from './authoring-snapshot';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { PublicationFinalizationRead } from './persistence';

class PublicationReleaseProjectionError extends Error {
  readonly code = 'PUBLICATION_RELEASE_PROJECTION_INVALID';

  constructor(options?: ErrorOptions) {
    super('Verified publication data cannot form a PackageRelease', options);
    this.name = 'PublicationReleaseProjectionError';
  }
}

function projectRelations(
  read: PublicationFinalizationRead,
): readonly PackageReleaseRelationV1[] {
  const manifest = read.build.data.signedManifest.manifest;
  const relations: PackageReleaseRelationV1[] = [];
  const add = (
    relationKind: 'dependency' | 'conflict',
    entries: Readonly<Record<string, string>>,
  ) => {
    for (const [targetId, versionRange] of Object.entries(entries)) {
      const componentId = cardComponentIdSchema.safeParse(targetId);
      if (componentId.success) {
        // The card is one core: a new release relates to `daoyuan.core`,
        // which storage keeps as its one component-kind target, and to
        // packages. A release naming any other card component cannot form.
        if (componentId.data !== DAOYUAN_CORE_ID) throw new PublicationReleaseProjectionError();
        relations.push({
          relationKind,
          targetKind: 'component',
          targetId: componentId.data,
          targetPackageRecordId: null,
          versionRange,
        });
        continue;
      }
      const targetPackageRecordId = read.relationPackageRecords[targetId];
      if (targetPackageRecordId === undefined) {
        throw new PublicationReleaseProjectionError();
      }
      relations.push({
        relationKind,
        targetKind: 'package',
        targetId,
        targetPackageRecordId,
        versionRange,
      });
    }
  };
  add('dependency', manifest.payload.dependencies);
  add('conflict', manifest.payload.conflicts);
  relations.sort((left, right) => {
    const leftKey = `${left.relationKind === 'dependency' ? '0' : '1'}\0${left.targetId}`;
    const rightKey = `${right.relationKind === 'dependency' ? '0' : '1'}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return Object.freeze(relations);
}

function projectEntries(
  read: PublicationFinalizationRead,
): readonly PackageReleaseEntry[] {
  const manifest = read.build.data.signedManifest.manifest;
  const files = new Map(manifest.payload.files.map((file) => [file.path, file]));
  // The compiler signs each replacement's frozen target verbatim in its
  // archive document, which the verified build hash binds.
  const authored = read.submissionContent.data.entries;
  const entries = Object.entries(manifest.payload.entries).map(([entryId, entry]): PackageReleaseEntry => {
    const file = files.get(entry.path);
    const ordinal = packageReleaseEntryOrdinal(entryId, entry.type, manifest.payload.ordering);
    if (file === undefined) throw new PublicationReleaseProjectionError();
    if (isWorkshopReplacementEntry(entry)) {
      // A replacement records the entry it patches, as the frozen content the
      // build compiled names it, and has no switch or ordering slot of its own.
      const authoredEntry = authored[entryId];
      if (
        authoredEntry === undefined
        || !isWorkshopReplacementEntry(authoredEntry)
        || authoredEntry.type !== entry.type
        || ordinal >= 0
      ) throw new PublicationReleaseProjectionError();
      const { target } = authoredEntry;
      return {
        entryId,
        kind: entry.type,
        operation: 'replace',
        target,
        archivePath: entry.path,
        contentHash: file.sha256,
        byteLength: file.byteLength,
      };
    }
    if (ordinal < 0) throw new PublicationReleaseProjectionError();
    return {
      entryId,
      kind: entry.type,
      operation: 'add',
      orderGroup: workshopEntryOrderGroup(entry.type),
      ordinal,
      archivePath: entry.path,
      defaultEnabled: entry.defaultEnabled,
      contentHash: file.sha256,
      byteLength: file.byteLength,
    };
  });
  entries.sort((left, right) => {
    const leftKey = packageReleaseEntrySortKey(left);
    const rightKey = packageReleaseEntrySortKey(right);
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return Object.freeze(entries);
}

/** Projects only already-verified objects into the final immutable release. */
export function projectPackageRelease(
  read: PublicationFinalizationRead,
  publishedAt: string,
): PackageReleasePrivateData {
  try {
    const build = read.build.data;
    const plan = build.buildPlan.data;
    const lineage = plan.sourceLineage;
    const artifactDestination = read.artifact.destination;
    if (artifactDestination?.store !== 'private') {
      throw new PublicationReleaseProjectionError();
    }

    const releaseAssets = Object.fromEntries(read.assets.map(({ object }) => [
      object.assetId,
      {
        normalizerVersion: object.normalizerVersion,
        blobId: object.blobId,
        sha256: object.sha256,
        mimeType: object.mimeType,
        width: object.width,
        height: object.height,
        byteLength: object.byteLength,
        blurDataURL: object.blurDataURL,
      },
    ]));
    const authoringSnapshot = packageReleaseAuthoringSnapshotCodec.encode(
      createPackageReleaseAuthoringSnapshot({
        releaseId: plan.plannedReleaseId,
        sourceLineage: lineage,
        environment: plan.environment,
        submissionContent: read.submissionContent.data,
        releaseAssets,
      }),
    );
    const manifestAssets = read.submissionContent.data.assets;
    const assets = [...read.assets].sort((left, right) => (
      left.object.assetId < right.object.assetId ? -1 : 1
    )).map((ledger) => {
      const destination = ledger.destination;
      const authoringAsset = manifestAssets[ledger.object.assetId];
      if (destination?.store !== 'public' || authoringAsset === undefined) {
        throw new PublicationReleaseProjectionError();
      }
      return {
        objectId: ledger.objectId,
        publicStoreIdentity: ledger.storeIdentity,
        pathname: ledger.pathname,
        url: destination.url,
        downloadUrl: destination.downloadUrl,
        etag: destination.etag,
        contentType: destination.contentType,
        assetId: ledger.object.assetId,
        label: authoringAsset.label,
        virtualPath: authoringAsset.path,
        normalizerVersion: ledger.object.normalizerVersion,
        blobId: ledger.object.blobId,
        sha256: ledger.object.sha256,
        mimeType: ledger.object.mimeType,
        width: ledger.object.width,
        height: ledger.object.height,
        byteLength: ledger.object.byteLength,
        blurDataURL: ledger.object.blurDataURL,
      };
    });

    return packageReleasePrivateDataSchema.parse({
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      releaseId: plan.plannedReleaseId,
      releasePublicationId: lineage.releasePublicationId,
      sourceLineage: lineage,
      environment: plan.environment,
      build: read.build.envelope,
      authoringSnapshot,
      authoringSnapshotHash: canonicalJsonSha256(authoringSnapshot),
      relations: projectRelations(read),
      entries: projectEntries(read),
      artifact: {
        access: 'private',
        objectId: read.artifact.objectId,
        storeIdentity: read.artifact.storeIdentity,
        pathname: read.artifact.pathname,
        etag: artifactDestination.etag,
        contentType: artifactDestination.contentType,
        sha256: read.artifact.object.sha256,
        byteLength: read.artifact.object.byteLength,
      },
      assets,
      publishedAt,
    });
  } catch (error) {
    if (error instanceof PublicationReleaseProjectionError) throw error;
    throw new PublicationReleaseProjectionError({ cause: error });
  }
}
