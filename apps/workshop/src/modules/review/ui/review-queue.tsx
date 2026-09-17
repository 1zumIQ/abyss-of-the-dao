'use client';

import type { ReactNode } from 'react';

import { ReviewNavigationLink } from './review-navigation-link';

import { ReviewBadge as Badge } from './display/ReviewBadge';
import { formatAbsoluteTime, formatRelativeTime } from './display/format';
import {
  reviewQueueFilterPath,
  reviewSubmissionPagePath,
} from '@/modules/review/ui/routes';

import type { ReviewQueueTransportV1 } from '@/modules/review/domain';

type ReviewQueueProps = Readonly<{
  queue: ReviewQueueTransportV1;
  packageType: 'all' | 'dlc' | 'mod';
  pager?: ReactNode;
}>;

const typeLabels = Object.freeze({ dlc: '官方 DLC', mod: '社区 MOD' });

export function ReviewQueue({ queue, packageType, pager }: ReviewQueueProps) {
  const availableFilters = ['all', ...queue.allowedPackageTypes] as const;
  return (
    <section aria-label="待审核的提交" className="l-stack l-stack--lg">
      <div className="c-toolbar">
        <nav className="c-review-filters" aria-label="审核类型筛选">
          {availableFilters.map((type) => (
            <ReviewNavigationLink
              aria-current={packageType === type ? 'page' : undefined}
              className="c-review-chip"
              href={reviewQueueFilterPath(type)}
              key={type}
            >
              {type === 'all' ? '全部' : typeLabels[type]}
            </ReviewNavigationLink>
          ))}
        </nav>
        <span className="c-toolbar__spacer" />
      </div>

      {queue.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">当前没有待审核的提交。</p>
        </div>
      ) : (
        <ul className="c-rowlist">
          {queue.items.map((item) => (
            <li className="c-rowlist__row c-rowlist__row--interactive" key={item.submissionId}>
              <div className="c-review-row__main">
                <div className="c-review-row__title">
                  <h3 className="c-review-row__name">{item.displayName}</h3>
                  <Badge variant={item.packageType === 'dlc' ? 'default' : 'secondary'}>
                    {typeLabels[item.packageType]}
                  </Badge>
                </div>
                <p className="c-review-row__id c-mono c-truncate">{item.packageId}</p>
                <div className="c-review-row__meta">
                  <span>版本 {item.version}</span>
                  <span title={formatAbsoluteTime(item.submittedAt)}>
                    提交于 {formatRelativeTime(item.submittedAt)}
                  </span>
                </div>
              </div>
              <div className="c-review-row__actions">
                <ReviewNavigationLink
                  className="c-button c-button--outline"
                  href={reviewSubmissionPagePath(item.submissionId, null)}
                >
                  打开审核
                </ReviewNavigationLink>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pager}
    </section>
  );
}
