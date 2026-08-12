import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewDecisionTransportV1,
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import { ReviewNavigationLink } from '../review-navigation-link';

import { formatWorkshopDate } from './format';
import { LocatorLink } from './LocatorLink';
import { reviewSubmissionPagePath } from '../routes';

export interface ReviewDecisionProps {
  decision: ReviewDecisionTransportV1;
  feedback?: Extract<
    ReviewSubmissionSectionTransportV1,
    { kind: 'feedback' }
  > | null;
  submissionId: string;
}

export function ReviewDecision({
  decision,
  feedback = null,
  submissionId,
}: ReviewDecisionProps) {
  const approved = decision.outcome === 'approved';

  return (
    <section
      aria-labelledby="review-decision-result-title"
      className="c-panel c-review-section"
      id="review-section-decision"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-decision-result-title">审核决定</h2>
        <Badge variant={approved ? 'secondary' : 'destructive'}>
          {approved ? '已批准' : '已驳回'}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>决定时间</dt>
            <dd>
              <time dateTime={decision.decidedAt}>
                {formatWorkshopDate(decision.decidedAt)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>审核角色</dt>
            <dd>{decision.reviewer.label}({decision.reviewer.role})</dd>
          </div>
        </dl>

        {approved ? (
          <div className="c-review-note c-review-note--info">
            <strong>批准备注:</strong>{decision.note ?? '审核者没有填写额外备注。'}
          </div>
        ) : (
          <>
            <div className="c-review-failure">
              <strong>整版驳回原因</strong>
              <p>{decision.reason}</p>
            </div>
            <div className="c-review-subsection">
              <div className="c-review-subsection__head">
                <h3>精确反馈</h3>
                <Badge variant="outline">{decision.feedbackCount} 项</Badge>
              </div>
              {decision.feedbackCount === 0 ? (
                <p className="c-review-empty">此次驳回没有附加精确定位。</p>
              ) : feedback === null ? (
                <div>
                  <ReviewNavigationLink
                    className="c-button c-button--outline"
                    href={reviewSubmissionPagePath(submissionId, {
                      kind: 'feedback',
                      offset: 0,
                    })}
                  >
                    按页查看精确反馈
                  </ReviewNavigationLink>
                </div>
              ) : (
                <ol className="c-review-findings">
                  {feedback.items.map((item) => (
                    <li className="c-review-finding" key={item.feedbackId}>
                      <div className="c-review-finding__head">
                        <Badge variant="destructive">人工审核</Badge>
                        <code className="c-mono">{item.code}</code>
                      </div>
                      <p>{item.message}</p>
                      <div className="c-review-locators">
                        <LocatorLink locator={item.locator} prefix="定位" />
                        {item.relatedLocators.map((locator, index) => (
                          <LocatorLink
                            key={`${item.feedbackId}:related:${index}`}
                            locator={locator}
                            prefix="相关"
                          />
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {feedback?.nextOffset !== null && feedback?.nextOffset !== undefined ? (
                <div className="c-review-pagination">
                  <ReviewNavigationLink
                    className="c-button c-button--outline"
                    href={reviewSubmissionPagePath(submissionId, {
                      kind: 'feedback',
                      offset: feedback.nextOffset,
                    })}
                  >
                    下一页精确反馈
                  </ReviewNavigationLink>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
