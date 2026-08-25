import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  cardComponentIdSchemaV1,
} from '@/modules/resolution/domain';
import {
  packageReleaseAuthoringSnapshotCodec,
  packageReleasePrivateDataSchemaV1,
  publicationBuildCodec,
  type PackageReleasePrivateDataV1,
  type PackageReleaseEntryV1,
  type PackageReleaseRelationV1,
} from '@/modules/publication/domain';

import { createPackageReleaseAuthoringSnapshot } from './authoring-snapshot';
import type { PublicationFinalizationRead } from './persistence';

export class PublicationReleaseProjectionError extends Error {
  readonly code = 'PUBLICATION_RELEASE_PROJECTION_INVALID';

  constructor(options?: ErrorOptions) {
    super('Verified publication data cannot form a PackageRelease', options);
    this.name = 'PublicationReleaseProjectionError';
  }
}

function sha256Canonical(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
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
      const componentId = cardComponentIdSchemaV1.safeParse(targetId);
      if (componentId.success) {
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
): readonly PackageReleaseEntryV1[] {
  const manifest = read.build.data.signedManifest.manifest;
  const files = new Map(manifest.payload.files.map((file) => [file.path, file]));
  const entries = Object.entries(manifest.payload.entries).map(([entryId, entry]) => {
    const file = files.get(entry.path);
    const orderGroup = entry.type === 'regex' ? 'regex' : 'worldbook';
    const ordinal = orderGroup === 'regex'
      ? manifest.payload.ordering.regexOrder.indexOf(entryId)
      : manifest.payload.ordering.worldbookOrder.indexOf(entryId);
    if (file === undefined || ordinal < 0) {
      throw new PublicationReleaseProjectionError();
    }
    return {
      entryId,
      kind: entry.type,
      orderGroup,
      ordinal,
      archivePath: entry.path,
      defaultEnabled: entry.defaultEnabled,
      contentHash: file.sha256,
      byteLength: file.byteLength,
    } satisfies PackageReleaseEntryV1;
  });
  entries.sort((left, right) => {
    const leftKey = `${left.orderGroup === 'worldbook' ? '0' : '1'}\0${String(left.ordinal).padStart(10, '0')}`;
    const rightKey = `${right.orderGroup === 'worldbook' ? '0' : '1'}\0${String(right.ordinal).padStart(10, '0')}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return Object.freeze(entries);
}

/** Projects only already-verified objects into the final immutable release. */
export function projectPackageRelease(
  read: PublicationFinalizationRead,
  publishedAt: string,
): PackageReleasePrivateDataV1 {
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

    return packageReleasePrivateDataSchemaV1.parse({
      releaseId: plan.plannedReleaseId,
      releasePublicationId: lineage.releasePublicationId,
      sourceLineage: lineage,
      environment: plan.environment,
      build: publicationBuildCodec.encode(build),
      authoringSnapshot,
      authoringSnapshotHash: sha256Canonical(authoringSnapshot),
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
