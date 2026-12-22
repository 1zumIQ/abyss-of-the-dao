import 'server-only';

import type { PublicationEnvironment } from '@daoyuan/publication/domain/shared';
import {
  submissionContentCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import type { NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';

import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  type PublicationSourceLineageV1,
} from '@daoyuan/publication/domain/build-plan';

export class PublicationAuthoringSnapshotError extends Error {
  readonly _tag = 'PublicationAuthoringSnapshotError';
  readonly code = 'PUBLICATION_AUTHORING_SNAPSHOT_INVALID';

  constructor(options?: ErrorOptions) {
    super('PackageRelease authoring snapshot is inconsistent', options);
    this.name = 'PublicationAuthoringSnapshotError';
  }
}

/**
 * Preserves editable source text and stable IDs while rebinding every image to
 * the newly immutable PackageRelease. Compiled public URLs never enter this
 * authoring snapshot. Regex/script resources stay private and are rebound to
 * the release, which retains the same objects for later versions.
 */
export function createPackageReleaseAuthoringSnapshot(input: Readonly<{
  releaseId: string;
  sourceLineage: PublicationSourceLineageV1;
  environment: PublicationEnvironment;
  submissionContent: StoredSubmissionContentData;
  releaseAssets: Readonly<Record<string, NormalizedPrivateImageMetadataV1>>;
}>): ReturnType<typeof packageReleaseAuthoringSnapshotCodec.encode> {
  const {
    releaseId,
    sourceLineage,
    environment,
    submissionContent,
    releaseAssets,
  } = input;
  const submissionAssetIds = Object.keys(submissionContent.assets);
  if (
    submissionContent.package.id !== sourceLineage.packageId
    || submissionContent.package.version !== sourceLineage.version
    || submissionAssetIds.length !== Object.keys(releaseAssets).length
    || submissionAssetIds.some((assetId) => (
      releaseAssets[assetId]?.blobId !== submissionContent.assets[assetId]?.blobId
    ))
  ) {
    throw new PublicationAuthoringSnapshotError();
  }
  // The submission is already the immutable authoring model. Publishing only
  // rebinds its assets; rebuilding a Draft and projecting it back needlessly
  // traverses every entry and repeats authoring policy during finalization.
  const content = submissionContentCodec.encode({
    ...submissionContent,
    entries: Object.fromEntries(Object.entries(submissionContent.entries).map(([entryId, entry]) => [
      entryId,
      'source' in entry
        ? {
          ...entry,
          source: {
            kind: 'inherited_release',
            releaseId,
            privateObjectId: entry.source.privateObjectId,
            blobId: entry.source.blobId,
            byteLength: entry.source.byteLength,
          },
        }
        : entry,
    ])) as StoredSubmissionContentData['entries'],
    assets: Object.fromEntries(Object.entries(submissionContent.assets).map(
      ([assetId, asset]) => {
        const metadata = releaseAssets[assetId];
        if (metadata === undefined) throw new PublicationAuthoringSnapshotError();
        return [assetId, {
          ...asset,
          source: { ...metadata, kind: 'inherited_release', environment, releaseId, assetId },
        }];
      },
    )),
  });
  return packageReleaseAuthoringSnapshotCodec.encode({
    releaseId,
    packageRecordId: sourceLineage.packageRecordId,
    packageId: sourceLineage.packageId,
    version: sourceLineage.version,
    sourceSubmissionId: sourceLineage.submissionId,
    sourceContentHash: sourceLineage.contentHash,
    environment,
    content,
  });
}
