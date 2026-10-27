import 'server-only';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV3,
} from '@daoyuan/domain/mod-content';
import {
  projectAuthoringDraftToSubmissionContent,
  submissionContentCodec,
  type SubmissionContentDataV3,
} from '@daoyuan/domain/submission/content';
import type { NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';

import {
  packageReleaseAuthoringSnapshotDataSchemaV3,
  type PackageReleaseAuthoringSnapshotDataV3,
  type PublicationSourceLineageV1,
} from '@daoyuan/publication/domain';

export class PublicationAuthoringSnapshotError extends Error {
  readonly code = 'PUBLICATION_AUTHORING_SNAPSHOT_INVALID';

  constructor(options?: ErrorOptions) {
    super('PackageRelease authoring snapshot is inconsistent', options);
    this.name = 'PublicationAuthoringSnapshotError';
  }
}

/**
 * Preserves editable source text and stable IDs while rebinding every image to
 * the newly immutable PackageRelease. Compiled public URLs never enter this
 * authoring snapshot.
 */
export function createPackageReleaseAuthoringSnapshot(input: Readonly<{
  releaseId: string;
  sourceLineage: PublicationSourceLineageV1;
  environment: 'preview' | 'production';
  submissionContent: SubmissionContentDataV3;
  releaseAssets: Readonly<Record<string, NormalizedPrivateImageMetadataV1>>;
}>): PackageReleaseAuthoringSnapshotDataV3 {
  const {
    releaseId,
    sourceLineage,
    environment,
    submissionContent,
    releaseAssets,
  } = input;
  const submissionAssetIds = Object.keys(submissionContent.assets);
  if (
    submissionAssetIds.length !== Object.keys(releaseAssets).length
    || submissionAssetIds.some((assetId) => (
      releaseAssets[assetId]?.blobId !== submissionContent.assets[assetId]?.blobId
    ))
  ) {
    throw new PublicationAuthoringSnapshotError();
  }
  const draft = authoringDraftDataSchemaV3.parse({
    version: submissionContent.package.version,
    displayName: submissionContent.package.displayName,
    summary: submissionContent.summary,
    tags: [...submissionContent.tags],
    dependencies: { ...submissionContent.dependencies },
    conflicts: { ...submissionContent.conflicts },
    entries: { ...submissionContent.entries },
    openingPresets: submissionContent.openingPresets,
    ordering: {
      worldbookOrder: [...submissionContent.ordering.worldbookOrder],
      regexOrder: [...submissionContent.ordering.regexOrder],
      styleOrder: [...submissionContent.ordering.styleOrder],
      openingPresetOrder: [...submissionContent.ordering.openingPresetOrder],
      scriptOrder: [...submissionContent.ordering.scriptOrder],
    },
    readme: submissionContent.readme,
    styles: { ...submissionContent.styles },
    assets: Object.fromEntries(Object.entries(submissionContent.assets).map(
      ([assetId, asset]) => [assetId, {
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        source: {
          kind: 'inherited_release',
          releaseId,
          assetId,
          blobId: asset.blobId,
        },
      }],
    )),
  });
  const draftEnvelope = authoringDraftCodec.encode(draft);
  const projectedContent = projectAuthoringDraftToSubmissionContent({
    packageId: sourceLineage.packageId,
    packageType: submissionContent.package.type,
    baseReleaseId: releaseId,
    draft: draftEnvelope,
    assetSources: Object.fromEntries(submissionAssetIds.map((assetId) => {
      const asset = releaseAssets[assetId];
      if (asset === undefined) throw new PublicationAuthoringSnapshotError();
      return [assetId, {
        kind: 'inherited_release' as const,
        environment,
        releaseId,
        assetId,
        normalizerVersion: asset.normalizerVersion,
        blobId: asset.blobId,
        sha256: asset.sha256,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        byteLength: asset.byteLength,
        blurDataURL: asset.blurDataURL,
      }];
    })),
  });
  if (!projectedContent.success) {
    throw new PublicationAuthoringSnapshotError();
  }
  return packageReleaseAuthoringSnapshotDataSchemaV3.parse({
    releaseId,
    packageRecordId: sourceLineage.packageRecordId,
    packageId: sourceLineage.packageId,
    version: sourceLineage.version,
    sourceSubmissionId: sourceLineage.submissionId,
    sourceContentHash: sourceLineage.contentHash,
    environment,
    content: submissionContentCodec.encode(projectedContent.data),
  });
}
