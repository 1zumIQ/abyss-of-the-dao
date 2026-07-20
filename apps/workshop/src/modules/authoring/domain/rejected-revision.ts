import {
  authoringDraftDataSchemaV1,
  type AuthoringDraftDataV1,
  type DraftAssetSourceV1,
  type DraftEntryV1,
} from '@/modules/content/domain';
import {
  submissionContentCodec,
  type SubmissionContentDataV1,
  type ValidationAssetSourceV1,
} from '@/modules/validation/domain';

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

function projectEntry(
  entry: SubmissionContentDataV1['entries'][string],
): DraftEntryV1 {
  if (entry.type !== 'character') {
    return entry;
  }

  return {
    type: entry.type,
    content: {
      ...entry.content,
      portrait: entry.content.portrait ?? null,
      portraitVariants: entry.content.portraitVariants.map((variant) => ({
        ...variant,
      })),
    },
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
  submission: SubmissionContentDataV1,
): AuthoringDraftDataV1 {
  const candidate = {
    version: submission.package.version,
    displayName: submission.package.displayName,
    summary: submission.summary,
    dependencies: { ...submission.dependencies },
    conflicts: { ...submission.conflicts },
    entries: Object.fromEntries(
      Object.entries(submission.entries).map(([entryId, entry]) => [
        entryId,
        projectEntry(entry),
      ]),
    ),
    ordering: {
      worldbookOrder: [...submission.ordering.worldbookOrder],
      regexOrder: [...submission.ordering.regexOrder],
      styleOrder: [...submission.ordering.styleOrder],
    },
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

  return authoringDraftDataSchemaV1.parse(candidate);
}

export function projectSubmissionContentToAuthoringDraft(
  submissionEnvelope: unknown,
): AuthoringDraftDataV1 {
  return projectSubmissionContentDataToAuthoringDraft(
    submissionContentCodec.decode(submissionEnvelope).data,
  );
}

/** Rejected revisions intentionally share the same immutable-content projection as next versions. */
export function projectRejectedSubmissionToAuthoringDraft(
  submissionEnvelope: unknown,
): AuthoringDraftDataV1 {
  return projectSubmissionContentToAuthoringDraft(submissionEnvelope);
}
