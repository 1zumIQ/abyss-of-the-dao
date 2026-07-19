import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewDecisionTransportV1,
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';

import { formatWorkshopDate } from './format';
import { LocatorLink } from './LocatorLink';
import styles from './display.module.css';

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
    <section className={styles.section} aria-labelledby="review-decision-result-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Immutable decision</p>
          <h2 id="review-decision-result-title">审核结果</h2>
        </div>
        <Badge variant={approved ? 'secondary' : 'destructive'}>
          {approved ? '已批准' : '已驳回'}
        </Badge>
      </div>

      <dl className={styles.factGrid}>
        <div>
          <dt>决定时间</dt>
          <dd>
            <time dateTime={decision.decidedAt}>
              {formatWorkshopDate(decision.decidedAt)}
            </time>
          </dd>
        </div>
        <div>
          <dt>审核角色</dt>
          <dd>{decision.reviewer.label}（{decision.reviewer.role}）</dd>
        </div>
      </dl>

      {approved ? (
        <div className={styles.notice}>
          <Badge variant="secondary">批准备注</Badge>
          <p>{decision.note ?? '审核者没有填写额外备注。'}</p>
        </div>
      ) : (
        <>
          <div className={styles.failure}>
            <strong>整版驳回原因</strong>
            <p>{decision.reason}</p>
          </div>
          <div className={styles.subsectionHeading}>
            <h3>精确反馈</h3>
            <Badge variant="outline">{decision.feedbackCount} 项</Badge>
          </div>
          {decision.feedbackCount === 0 ? (
            <p className={styles.empty}>此次驳回没有附加精确定位。</p>
          ) : feedback === null ? (
            <a href={`/workshop/review/submissions/${submissionId}?section=feedback`}>
              按页查看精确反馈
            </a>
          ) : (
            <ol className={styles.findingList}>
              {feedback.items.map((item) => (
                <li className={styles.finding} key={item.feedbackId}>
                  <div className={styles.findingHeading}>
                    <Badge variant="destructive">人工审核</Badge>
                    <code>{item.code}</code>
                  </div>
                  <p>{item.message}</p>
                  <div className={styles.locatorList}>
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
            <a href={`/workshop/review/submissions/${submissionId}?section=feedback&offset=${feedback.nextOffset}`}>
              下一页精确反馈
            </a>
          ) : null}
        </>
      )}
    </section>
  );
}
