'use client';
import { useCallback, useState } from 'react';
import { useLocale } from '@daoyuan/i18n/react';

import type { ReviewSubmissionSectionQueryV2 } from '@daoyuan/review/domain';
import { reviewSubmissionPagePath } from '@daoyuan/review/ui/routes';

export type ReviewSectionSelection = ReviewSubmissionSectionQueryV2 | null;

/** Client section selection starts from server-parsed searchParams, with invalid parameters handled by notFound. A selection drives SWR reads without RSC navigation. replaceState preserves history.state and replaces the current URL. Equal selections are no-ops. Real server navigation resynchronizes changed props. */
export function useReviewSectionSelection(
  submissionId: string,
  initialQuery: ReviewSectionSelection,
): readonly [
  ReviewSectionSelection,
  (query: ReviewSectionSelection) => void,
] {
  const { localizeHref } = useLocale();
  const syncKey = reviewSubmissionPagePath(submissionId, initialQuery);
  const [selection, setSelection] = useState<ReviewSectionSelection>(initialQuery);
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setSelection(initialQuery);
  }

  const selectSection = useCallback((query: ReviewSectionSelection) => {
    const path = reviewSubmissionPagePath(submissionId, query);
    if (path === reviewSubmissionPagePath(submissionId, selection)) return;
    setSelection(query);
    window.history.replaceState(window.history.state, '', localizeHref(path));
  }, [localizeHref, selection, submissionId]);

  return [selection, selectSection] as const;
}
