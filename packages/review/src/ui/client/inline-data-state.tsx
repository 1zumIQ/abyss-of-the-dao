'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';
import { ReviewSection, ReviewSkeleton } from '@daoyuan/review/ui/display/ReviewSection';

export function ReviewInlineDataState({
  error,
  kind,
  onRetry,
}: Readonly<{
  error: unknown;
  kind: 'publication' | 'section';
  onRetry: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const failed = error !== undefined;
  const label = kind === 'section' ? translateCopy("reviewinlinedatastate.selectedReviewSection") : translateCopy("reviewinlinedatastate.publicationStatus");
  return (
    <ReviewSection
      anchorId={`review-${kind}-state`}
      busy={failed ? undefined : true}
      live="polite"
      title={failed ? translateCopy("reviewinlinedatastate.isTemporarilyUnavailable", { value1: String(label) }) : translateCopy("reviewinlinedatastate.loading", { value1: String(label) })}
    >
      <p className="c-feedback-text">
        {failed
          ? translateCopy("reviewinlinedatastate.noSubmissionOrReviewDecisionChangedReloadOnly", { value1: String(label) })
          : kind === 'section'
            ? translateCopy("reviewinlinedatastate.theReviewFormKeepsItsCurrentInputAndUpdates")
            : translateCopy("reviewinlinedatastate.reviewDetailsRemainAvailableAndThisPageUpdatesAfter")}
      </p>
      {failed ? (
        <div className="c-review-actions">
          <RefreshActionButton
            label={translateCopy("reviewinlinedatastate.reload", { value1: String(label) })}
            onClick={onRetry}
          />
        </div>
      ) : <ReviewSkeleton />}
    </ReviewSection>
  );
}
