'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Badge } from '@daoyuan/ui/badge';

import type { ReviewDecisionTransportV2 } from '@daoyuan/review/domain';
import type { ReactNode } from 'react';

import { reviewDecisionBadgeVariant } from './decision-badge';
import { formatWorkshopDate } from './format';
import { ReviewSection, type ReviewSectionVariant } from './ReviewSection';

export interface DecisionResultProps {
  /** The precise feedback of a rejection that has some. */
  children?: ReactNode;
  decision: ReviewDecisionTransportV2;
  variant?: ReviewSectionVariant;
}

export function DecisionResult({
  children,
  decision,
  variant = 'panel',
}: DecisionResultProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const approved = decision.outcome === 'approved';

  return (
    <ReviewSection
      actions={(
        <Badge variant={reviewDecisionBadgeVariant(decision.outcome)}>
          {approved ? translateCopy("reviewdecision.approved") : translateCopy("reviewdecision.rejected")}
        </Badge>
      )}
      anchorId="review-section-decision"
      title={translateCopy("reviewdecision.reviewDecision")}
      variant={variant}
    >
        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>{translateCopy("reviewdecision.decisionTime")}</dt>
            <dd>
              <time dateTime={decision.decidedAt}>
                {formatWorkshopDate(decision.decidedAt, locale)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>{translateCopy("reviewdecision.reviewRole")}</dt>
            <dd>{translateCopy(decision.reviewer.role === 'admin' ? 'reviewer.admin' : 'reviewer.moderator')}</dd>
          </div>
        </dl>

        {approved ? (
          <div className="c-workshop-notice" data-tone="success">
            <strong>{translateCopy("reviewdecision.approvalNotes")}</strong>{decision.note ?? translateCopy("reviewdecision.theReviewerDidNotAddNotes")}
          </div>
        ) : (
          <>
            <div className="c-workshop-notice c-review-failure" data-tone="error">
              <strong>{translateCopy("reviewdecision.overallRejectionReason")}</strong>
              <p>{decision.reason}</p>
            </div>
            <div className="c-review-subsection">
              <div className="c-review-subsection__head">
                <h3>{translateCopy("reviewdecision.preciseFeedback")}</h3>
                <Badge variant="outline">{decision.feedbackCount} {translateCopy("reviewdecision.items")}</Badge>
              </div>
              {decision.feedbackCount === 0 ? (
                <p className="c-empty-note">{translateCopy("reviewdecision.thisRejectionHasNoPreciseLocationFeedback")}</p>
              ) : children}
            </div>
          </>
        )}
    </ReviewSection>
  );
}
