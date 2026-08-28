'use client';

import type { ReactNode } from 'react';

import { ReviewBadge as Badge } from './ReviewBadge';
import { ReviewIdentifier } from './ReviewIdentifier';

import type { ReviewQueueItemTransportV1 } from '@/modules/review/domain';

import { formatWorkshopDate } from './format';

export interface SubmissionSummaryProps {
  submission: ReviewQueueItemTransportV1;
  children?: ReactNode;
}

export function SubmissionSummary({ submission, children }: SubmissionSummaryProps) {
  return (
    <section
      aria-labelledby="review-summary-title"
      className="c-panel c-review-section"
      id="review-section-overview"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-summary-title">概览</h2>
        <div className="c-review-section__badges">
          <Badge variant={submission.packageType === 'dlc' ? 'secondary' : 'outline'}>
            {submission.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
          </Badge>
          <Badge variant="outline">版本 {submission.version}</Badge>
        </div>
      </div>

      <div className="c-panel__body c-review-section__body">
        <div>
          <p className="c-review-summary__name">{submission.displayName}</p>
          <ReviewIdentifier className="c-faint" value={submission.packageId} />
        </div>

        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>提交时间</dt>
            <dd>
              <time dateTime={submission.submittedAt}>
                {formatWorkshopDate(submission.submittedAt)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>提交编号</dt>
            <dd><ReviewIdentifier value={submission.submissionId} /></dd>
          </div>
          <div className="c-facts__row">
            <dt>所有者</dt>
            <dd>
              {submission.owner.kind === 'official'
                ? 'DaoYuan 官方'
                : <ReviewIdentifier value={submission.owner.publisherId} />}
            </dd>
          </div>
        </dl>

        {children}
      </div>
    </section>
  );
}
