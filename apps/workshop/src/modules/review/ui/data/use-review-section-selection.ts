'use client';
import { useCallback, useState } from 'react';

import type { ReviewSubmissionSectionQueryV2 } from '@/modules/review/domain';
import { reviewSubmissionPagePath } from '@/modules/review/ui/routes';

export type ReviewSectionSelection = ReviewSubmissionSectionQueryV2 | null;

function selectionPath(
  submissionId: string,
  query: ReviewSectionSelection,
): string {
  return reviewSubmissionPagePath(submissionId, query);
}

/** Client section selection starts from server-parsed searchParams, with invalid parameters handled by notFound. ReviewSectionLink drives SWR reads without RSC navigation. replaceState preserves history.state and replaces the current URL. Equal selections are no-ops. Real server navigation resynchronizes changed props. */
export function useReviewSectionSelection(
  submissionId: string,
  initialQuery: ReviewSectionSelection,
): readonly [
  ReviewSectionSelection,
  (query: ReviewSectionSelection) => void,
] {
  const syncKey = selectionPath(submissionId, initialQuery);
  const [selection, setSelection] = useState<ReviewSectionSelection>(initialQuery);
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setSelection(initialQuery);
  }

  const selectSection = useCallback((query: ReviewSectionSelection) => {
    const path = selectionPath(submissionId, query);
    if (path === selectionPath(submissionId, selection)) return;
    setSelection(query);
    window.history.replaceState(window.history.state, '', path);
  }, [selection, submissionId]);

  return [selection, selectSection] as const;
}
