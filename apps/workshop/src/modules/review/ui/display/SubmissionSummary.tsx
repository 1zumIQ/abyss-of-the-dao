import { ReviewBadge as Badge } from './ReviewBadge';
import { ReviewSeparator as Separator } from './ReviewSeparator';

import type { ReviewQueueItemTransportV1 } from '@/modules/review/domain';

import { formatWorkshopDate } from './format';
import styles from './display.module.css';

export interface SubmissionSummaryProps {
  submission: ReviewQueueItemTransportV1;
}

export function SubmissionSummary({ submission }: SubmissionSummaryProps) {
  return (
    <section className={styles.section} aria-labelledby="review-summary-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Submission</p>
          <h2 id="review-summary-title">提交摘要</h2>
        </div>
        <div className={styles.badgeRow}>
          <Badge variant={submission.packageType === 'dlc' ? 'secondary' : 'outline'}>
            {submission.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
          </Badge>
          <Badge variant="outline">v{submission.version}</Badge>
        </div>
      </div>

      <p className={styles.lead}>{submission.displayName}</p>
      <code className={styles.breakableCode}>{submission.packageId}</code>
      <Separator className={styles.separator} />

      <dl className={styles.factGrid}>
        <div>
          <dt>提交时间</dt>
          <dd>
            <time dateTime={submission.submittedAt}>
              {formatWorkshopDate(submission.submittedAt)}
            </time>
          </dd>
        </div>
        <div>
          <dt>提交编号</dt>
          <dd><code>{submission.submissionId}</code></dd>
        </div>
        <div>
          <dt>所有者</dt>
          <dd>
            {submission.owner.kind === 'official'
              ? 'DaoYuan 官方'
              : submission.owner.publisherId}
          </dd>
        </div>
      </dl>

      {submission.advisoryClaim.expiresAt !== null ? (
        <div className={styles.notice}>
          <Badge variant="secondary">协作提示</Badge>
          <p>
            已有审核者声明处理，有效至{' '}
            <time dateTime={submission.advisoryClaim.expiresAt}>
              {formatWorkshopDate(submission.advisoryClaim.expiresAt)}
            </time>
            。此声明仅用于协作提示，不改变审核权限。
          </p>
        </div>
      ) : null}
    </section>
  );
}
