import type { Route } from 'next';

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
  nextHref: Route | null;
}>;

const typeLabels = Object.freeze({ dlc: '官方 DLC', mod: '社区 MOD' });

export function ReviewQueue({ queue, packageType, nextHref }: ReviewQueueProps) {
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
        <p className="c-panel__meta">领取只是分工提示，不会改变任何人的审核权限。</p>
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
                  {item.advisoryClaim.expiresAt === null ? (
                    <span className="c-status c-status--muted">
                      <span className="c-status__dot" aria-hidden="true" />
                      尚未领取
                    </span>
                  ) : (
                    <span className="c-status c-status--gold">
                      <span className="c-status__dot" aria-hidden="true" />
                      已领取至 {formatAbsoluteTime(item.advisoryClaim.expiresAt)}
                    </span>
                  )}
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

      {nextHref ? (
        <div className="c-review-pagination">
          <ReviewNavigationLink className="c-button c-button--outline c-button--lg" href={nextHref}>
            下一页
          </ReviewNavigationLink>
        </div>
      ) : null}
    </section>
  );
}
