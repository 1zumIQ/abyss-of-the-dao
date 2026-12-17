import 'server-only';

import { entryContentSourceKey, isWorkshopEntryResourceReference } from '@daoyuan/domain/entry-content/resource';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import type { ValidationAssetSourceV1 } from '@daoyuan/domain/submission/validation-snapshot';

export type InheritedReleaseValidationProjection = Readonly<{
  baseRelease: Readonly<{ releaseId: string; version: string }>;
  assetSources: Readonly<Record<string, ValidationAssetSourceV1>>;
}>;

/** Only references retained by this verified release may pass into a new submission. */
export function projectInheritedReleaseValidationSources(
  releaseId: string,
  content: StoredSubmissionContentData,
  draft: Pick<AuthoringDraftData, 'assets' | 'entries'>,
): InheritedReleaseValidationProjection | null {
  const inheritedSources: Record<string, ValidationAssetSourceV1> = {};
  for (const [assetId, draftAsset] of Object.entries(draft.assets)) {
    const { source } = draftAsset;
    if (source.kind !== 'inherited_release') continue;
    const verified = content.assets[assetId]?.source;
    if (verified?.kind !== 'inherited_release'
      || source.releaseId !== releaseId
      || source.assetId !== assetId
      || source.blobId !== verified.blobId
      || draftAsset.blobId !== verified.blobId) return null;
    inheritedSources[assetId] = verified;
  }

  const retained = new Set(Object.values(content.entries).flatMap(entry => (
    isWorkshopEntryResourceReference(entry)
      ? [entryContentSourceKey(entry.source)]
      : []
  )));
  for (const entry of Object.values(draft.entries)) {
    if (!isWorkshopEntryResourceReference(entry) || entry.source.kind !== 'inherited_release') continue;
    const { source } = entry;
    if (source.releaseId !== releaseId || !retained.has(entryContentSourceKey(source))) return null;
  }
  return Object.freeze({
    baseRelease: Object.freeze({ releaseId, version: content.package.version }),
    assetSources: Object.freeze(inheritedSources),
  });
}
