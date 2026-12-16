import { isPublishedOriginalContent } from '@daoyuan/domain/entry-content';
import { workshopEntryPatchTargetKey, type WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';

import type {
  ReviewReplacementOriginalReader,
  ReviewReplacementOriginalRequest,
} from '@daoyuan/review/server/read-operations';

export type InMemoryReviewReplacementOriginal = Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: import('@daoyuan/domain/entry-content').WorkshopEntryKind;
  ownerVersion: string;
  /** The target's Entry Content, as the app composition would read it. */
  content: unknown;
}>;

/**
 * An in-memory replacement original reader for tests: it answers each known
 * target with its fixed original whatever the range, every other target as
 * unavailable, and records each request.
 */
export function createInMemoryReviewReplacementOriginals(
  originals: readonly InMemoryReviewReplacementOriginal[],
): ReviewReplacementOriginalReader & Readonly<{ requests: ReviewReplacementOriginalRequest[] }> {
  const byTarget = new Map(originals.map((original) => [workshopEntryPatchTargetKey(original.target), original]));
  const requests: ReviewReplacementOriginalRequest[] = [];
  const read: ReviewReplacementOriginalReader = async (request) => {
    requests.push(request);
    const original = byTarget.get(workshopEntryPatchTargetKey(request.target));
    return original === undefined || !isPublishedOriginalContent(original.kind, original.content)
      ? { status: 'unavailable' }
      : { status: 'available', kind: original.kind, ownerVersion: original.ownerVersion, content: structuredClone(original.content) };
  };
  return Object.assign(read, { requests });
}
