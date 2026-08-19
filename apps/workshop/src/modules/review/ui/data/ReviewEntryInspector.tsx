'use client';

import { Button } from '@daoyuan/ui/button';

import type {
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  ReviewEntryView,
  reviewEntryTypeLabels,
} from '@/modules/review/ui';

import { useReviewSubmissionEntry } from './hooks';

type ReviewEntrySection = Extract<
  ReviewSubmissionSectionTransportV1,
  { kind: 'entry' }
>;

/**
 * Fetches the raw entry document and renders a structured read-only preview.
 * The card shell keeps the `review-entry-{entryId}` anchor in every state so
 * LocatorLink deep links keep working while content loads or fails.
 */
export function ReviewEntryInspector({
  section,
  submissionId,
}: Readonly<{
  section: ReviewEntrySection;
  submissionId: string;
}>) {
  const state = useReviewSubmissionEntry(submissionId, section.entryId);
  const entry = state.data ?? null;
  const failed = entry === null && state.error !== undefined;

  return (
    <article className="c-review-card" id={`review-entry-${section.entryId}`}>
      <header className="c-review-card__head">
        <strong>{reviewEntryTypeLabels[section.type]}</strong>
        <code className="c-mono">{section.entryId}</code>
      </header>
      {entry !== null ? (
        <ReviewEntryView entry={entry} submissionId={submissionId} />
      ) : (
        <>
          <p
            aria-live="polite"
            className="c-review-message"
            role={failed ? 'alert' : 'status'}
          >
            {failed
              ? '条目内容暂时不可用,可重新读取;不会执行条目内容。'
              : '正在读取条目内容…'}
          </p>
          {failed ? (
            <div className="c-review-actions">
              <Button
                onClick={() => { void state.mutate(); }}
                type="button"
                variant="outline"
              >
                重新读取条目
              </Button>
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}
