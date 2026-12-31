'use client';
import type { ReviewDiffMetadataTransportV1 } from '@daoyuan/review/domain';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';

type DiffMetadata = ReadonlyData<Pick<ReviewDiffMetadataTransportV1, 'baselinePackage' | 'currentPackage' | 'summary'>>;

/** The version is the update itself, stated above every diff, so it isn't listed or counted as a change. */
export const REVIEW_DIFF_VERSION_POINTER = '/version';

/** The changes each diff tab lists, including the ones the bounded diff does not carry. */
export function reviewDiffCounts({ baselinePackage, currentPackage, summary }: DiffMetadata) {
  const versionChanges = baselinePackage?.version === currentPackage.version ? 0 : 1;
  return {
    package: summary.packageFieldChanges - versionChanges,
    relations: summary.relationChanges,
    entries: summary.entryChanges,
    assets: summary.assetChanges,
    text: summary.textFileChanges,
  };
}
