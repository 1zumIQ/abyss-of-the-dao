import {
  authoringDraftDataSchema,
  type AuthoringDraftData,
  type DraftAssetSourceV1,
} from '@daoyuan/domain/mod-content/draft';
import {
  submissionContentCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import {
  type ValidationAssetSourceV1,
} from '@daoyuan/domain/submission/validation-snapshot';

function projectAssetSource(
  source: ValidationAssetSourceV1,
): DraftAssetSourceV1 {
  if (source.kind === 'draft_private') {
    return {
      kind: source.kind,
      privateObjectId: source.privateObjectId,
      blobId: source.blobId,
    };
  }

  return {
    kind: source.kind,
    releaseId: source.releaseId,
    assetId: source.assetId,
    blobId: source.blobId,
  };
}

/**
 * Restores the exact authoring surface of immutable submission content.
 *
 * Frozen validation evidence is deliberately narrowed back to the source
 * identity the Draft owns. Assets omitted from the immutable submission are
 * not reconstructed: their bytes were unused and are not part of the reviewed
 * revision. Both boundaries are parsed through strict V1 Zod schemas, so an
 * unknown version or additive field fails closed before any Draft is emitted.
 */
export function projectSubmissionContentDataToAuthoringDraft(
  submission: StoredSubmissionContentData,
): AuthoringDraftData {
  const candidate = {
    version: submission.package.version,
    displayName: submission.package.displayName,
    summary: submission.summary,
    tags: [...submission.tags],
    dependencies: { ...submission.dependencies },
    conflicts: { ...submission.conflicts },
    contentVersion: submission.contentVersion,
    entries: { ...submission.entries },
    openingPresets: submission.openingPresets,
    ordering: Object.fromEntries(Object.entries(submission.ordering).map(([key, order]) => [key, [...order]])),
    readme: submission.readme,
    styles: { ...submission.styles },
    assets: Object.fromEntries(
      Object.entries(submission.assets).map(([assetId, asset]) => [
        assetId,
        {
          label: asset.label,
          path: asset.path,
          blobId: asset.blobId,
          source: projectAssetSource(asset.source),
        },
      ]),
    ),
  };

  return authoringDraftDataSchema.parse(candidate);
}

export function projectSubmissionContentToAuthoringDraft(
  submissionEnvelope: unknown,
): AuthoringDraftData {
  return projectSubmissionContentDataToAuthoringDraft(
    submissionContentCodec.decode(submissionEnvelope).data,
  );
}
