'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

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
  const stateId = `review-${kind}-state-title`;
  const label = kind === 'section' ? translateCopy("reviewinlinedatastate.selectedReviewSection") : translateCopy("reviewinlinedatastate.publicationStatus");
  return (
    <section
      aria-busy={failed ? undefined : true}
      aria-labelledby={stateId}
      aria-live="polite"
      className="c-panel c-review-section"
    >
      <div className="c-panel__head c-review-section__head">
        <h2
          className="c-panel__title"
          id={stateId}
        >
          {failed ? translateCopy("reviewinlinedatastate.isTemporarilyUnavailable", { value1: String(label) }) : translateCopy("reviewinlinedatastate.loading", { value1: String(label) })}
        </h2>
      </div>
      <div className="c-panel__body c-review-section__body">
        <p className="c-review-message">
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
      </div>
    </section>
  );
}
