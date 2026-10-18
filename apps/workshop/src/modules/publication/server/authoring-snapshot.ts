import 'server-only';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV1,
} from '@/modules/content/domain';
import {
  projectAuthoringDraftToSubmissionContent,
  submissionContentCodec,
  type SubmissionContentDataV1,
} from '@/modules/validation/domain';
import type { NormalizedPrivateImageMetadataV1 } from '@/modules/assets/domain';

import {
  packageReleaseAuthoringSnapshotDataSchemaV1,
  type PackageReleaseAuthoringSnapshotDataV1,
  type PublicationSourceLineageV2,
} from '@/modules/publication/domain';

export class PublicationAuthoringSnapshotError extends Error {
  readonly code = 'PUBLICATION_AUTHORING_SNAPSHOT_INVALID';

  constructor(options?: ErrorOptions) {
    super('PackageRelease authoring snapshot is inconsistent', options);
    this.name = 'PublicationAuthoringSnapshotError';
  }
}

function projectEntry(
  entry: SubmissionContentDataV1['entries'][string],
): unknown {
  if (entry.type !== 'character') return entry;
  return {
    ...entry,
    content: {
      ...entry.content,
      portrait: entry.content.portrait ?? null,
      portraitVariants: entry.content.portraitVariants.map((variant) => ({
        ...variant,
        image: variant.image ?? null,
      })),
    },
  };
}

/**
 * Preserves editable source text and stable IDs while rebinding every image to
 * the newly immutable PackageRelease. Compiled public URLs never enter this
 * authoring snapshot.
 */
export function createPackageReleaseAuthoringSnapshot(input: Readonly<{
  releaseId: string;
  sourceLineage: PublicationSourceLineageV2;
  environment: 'preview' | 'production';
  submissionContent: SubmissionContentDataV1;
  releaseAssets: Readonly<Record<string, NormalizedPrivateImageMetadataV1>>;
}>): PackageReleaseAuthoringSnapshotDataV1 {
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
  const draft = authoringDraftDataSchemaV1.parse({
    version: submissionContent.package.version,
    displayName: submissionContent.package.displayName,
    summary: submissionContent.summary,
    dependencies: { ...submissionContent.dependencies },
    conflicts: { ...submissionContent.conflicts },
    entries: Object.fromEntries(Object.entries(submissionContent.entries).map(
      ([entryId, entry]) => [entryId, projectEntry(entry)],
    )),
    ordering: {
      worldbookOrder: [...submissionContent.ordering.worldbookOrder],
      regexOrder: [...submissionContent.ordering.regexOrder],
      styleOrder: [...submissionContent.ordering.styleOrder],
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
        ...asset,
      }];
    })),
  });
  if (!projectedContent.success) {
    throw new PublicationAuthoringSnapshotError();
  }
  return packageReleaseAuthoringSnapshotDataSchemaV1.parse({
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
