'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';
import {
  ReviewSection,
  type ReviewSectionVariant,
} from '@/modules/review/ui/display/ReviewSection';

export function ReviewInlineDataState({
  error,
  kind,
  onRetry,
  variant = 'panel',
}: Readonly<{
  error: unknown;
  kind: 'publication' | 'section';
  onRetry: () => void;
  variant?: ReviewSectionVariant;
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
      variant={variant}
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
      ) : null}
    </ReviewSection>
  );
}
