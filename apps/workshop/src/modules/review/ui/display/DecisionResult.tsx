'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';

import type {
  ReviewDecisionTransportV2,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';
import {
  ReviewSectionLink,
  type ReviewSectionSelect,
} from '../review-section-link';

import { formatWorkshopDate } from './format';
import { LocatorLink } from './LocatorLink';

export interface DecisionResultProps {
  decision: ReviewDecisionTransportV2;
  feedback?: Extract<
    ReviewSubmissionSectionTransportV2,
    { kind: 'feedback' }
  > | null;
  submissionId: string;
  onSelectSection: ReviewSectionSelect;
}

export function DecisionResult({
  decision,
  feedback = null,
  onSelectSection,
  submissionId,
}: DecisionResultProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const approved = decision.outcome === 'approved';

  return (
    <section
      aria-labelledby="review-decision-result-title"
      className="c-panel c-review-section"
      id="review-section-decision"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-decision-result-title">{translateCopy("reviewdecision.reviewDecision")}</h2>
        <Badge variant={approved ? 'success' : 'destructive'}>
          {approved ? translateCopy("reviewdecision.approved") : translateCopy("reviewdecision.rejected")}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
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
              ) : feedback === null ? (
                <div>
                  <Button asChild variant="outline">
                    <ReviewSectionLink
                      onSelectSection={onSelectSection}
                      query={{ kind: 'feedback', offset: 0 }}
                      submissionId={submissionId}
                    >
                      {translateCopy("reviewdecision.paginatePreciseFeedback")}</ReviewSectionLink>
                  </Button>
                </div>
              ) : (
                <ol className="c-review-findings">
                  {feedback.items.map((item) => (
                    <li className="c-review-finding" key={item.feedbackId}>
                      <div className="c-review-finding__head">
                        <Badge variant="destructive">{translateCopy("reviewdecision.manualReview")}</Badge>
                        <code className="c-mono">{item.code}</code>
                      </div>
                      <p>{item.message}</p>
                      <div className="c-review-locators">
                        <LocatorLink locator={item.locator} prefix={translateCopy("reviewdecision.location")} />
                        {item.relatedLocators.map((locator, index) => (
                          <LocatorLink
                            key={`${item.feedbackId}:related:${index}`}
                            locator={locator}
                            prefix={translateCopy("reviewdecision.related")}
                          />
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {feedback?.nextOffset !== null && feedback?.nextOffset !== undefined ? (
                <div className="c-list-pagination">
                  <Button asChild variant="outline">
                    <ReviewSectionLink
                      onSelectSection={onSelectSection}
                      query={{ kind: 'feedback', offset: feedback.nextOffset }}
                      submissionId={submissionId}
                    >
                      {translateCopy("reviewdecision.nextPageOfPreciseFeedback")}</ReviewSectionLink>
                  </Button>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
