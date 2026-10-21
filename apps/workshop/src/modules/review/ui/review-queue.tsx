'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/messages';


import type { ReactNode } from 'react';

import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';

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



export function ReviewQueue({ queue, packageType, pager }: ReviewQueueProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const typeLabels = Object.freeze({ dlc: translateCopy("typelabels.officialDlc"), mod: translateCopy("typelabels.communityMod") });
  const availableFilters = ['all', ...queue.allowedPackageTypes] as const;
  return (
    <section aria-label={translateCopy("reviewqueue.pendingSubmissions")} className="l-stack l-stack--lg">
      <div className="c-toolbar">
        <nav className="c-review-filters" aria-label={translateCopy("reviewqueue.reviewTypeFilter")}>
          {availableFilters.map((type) => (
            <WorkshopNavigationLink
              aria-current={packageType === type ? 'page' : undefined}
              className="c-review-chip"
              href={reviewQueueFilterPath(type)}
              key={type}
            >
              {type === 'all' ? translateCopy("reviewqueue.all") : typeLabels[type]}
            </WorkshopNavigationLink>
          ))}
        </nav>
        <span className="c-toolbar__spacer" />
      </div>

      {queue.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("reviewqueue.noPendingSubmissions")}</p>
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
                  <span>{translateCopy("reviewqueue.version")}{item.version}</span>
                  <span title={formatAbsoluteTime(item.submittedAt, locale)}>
                    {translateCopy("reviewqueue.submittedAt")}{formatRelativeTime(item.submittedAt, undefined, locale)}
                  </span>
                </div>
              </div>
              <div className="c-review-row__actions">
                <WorkshopNavigationLink
                  className="c-button c-button--outline"
                  href={reviewSubmissionPagePath(item.submissionId, null)}
                >
                  {translateCopy("reviewqueue.openReview")}</WorkshopNavigationLink>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pager}
    </section>
  );
}
