'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { messages } from './messages';


import type { ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { packageTypeBadgeVariant } from '@daoyuan/workshop-client/static-ui';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { formatAbsoluteTime, formatRelativeTime } from './display/format';
import {
  reviewQueueFilterPath,
  reviewSubmissionPagePath,
} from '@daoyuan/review/ui/routes';

import type { ReviewQueueTransportV1 } from '@daoyuan/review/domain';

type ReviewQueueProps = Readonly<{
  queue: ReviewQueueTransportV1;
  packageType: 'all' | WorkshopPackageType;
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
        <nav className="c-segmented" aria-label={translateCopy("reviewqueue.reviewTypeFilter")}>
          {availableFilters.map((type) => (
            <NavigationLink
              aria-current={packageType === type ? 'page' : undefined}
              className="c-segmented__item"
              href={reviewQueueFilterPath(type)}
              key={type}
              // A filter is a view of the queue, not a page of its own: Back leaves the queue.
              replace
            >
              {type === 'all' ? translateCopy("reviewqueue.all") : typeLabels[type]}
            </NavigationLink>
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
              <div className="c-rowlist__main">
                <div className="c-rowlist__title">
                  <h3 className="c-rowlist__name">{item.displayName}</h3>
                  <Badge variant={packageTypeBadgeVariant(item.packageType)}>
                    {typeLabels[item.packageType]}
                  </Badge>
                </div>
                <p className="c-rowlist__id c-mono c-truncate">{item.packageId}</p>
                <div className="c-rowlist__meta">
                  <span>{translateCopy("reviewqueue.version", { value1: item.version })}</span>
                  <span title={formatAbsoluteTime(item.submittedAt, locale)}>
                    {translateCopy("reviewqueue.submittedAt", { value1: formatRelativeTime(item.submittedAt, undefined, locale) })}
                  </span>
                </div>
              </div>
              <div className="c-rowlist__actions">
                <Button asChild variant="outline">
                  <NavigationLink href={reviewSubmissionPagePath(item.submissionId, null)}>
                    {translateCopy("reviewqueue.openReview")}</NavigationLink>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pager}
    </section>
  );
}
