'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type {
  ListReviewDecisionsQueryV1,
  ReviewDecidedItemV1,
  ReviewDecisionsTransportV1,
} from '@daoyuan/review/domain';
import {
  reviewDecisionsPagePath,
  reviewSubmissionPagePath,
} from '@daoyuan/review/ui/routes';

import {
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
} from '@daoyuan/workshop-administration/ui/administration-list';
import { DeskTypeFilter, DeskUnavailableRows } from './desk-list';
import { reviewDecisionBadgeVariant } from './display/decision-badge';
import { formatAbsoluteTime, formatRelativeTime } from '@daoyuan/release-presentation/domain/format-time';

/**
 * The desk's Decided tab: the last thirty days of decisions, newest first, each with its work,
 * outcome and the reviewer who decided it, opening the decided submission's review.
 */
export function ReviewDecisions({
  decisions,
  query,
  pager,
}: Readonly<{
  decisions: ReviewDecisionsTransportV1;
  query: ListReviewDecisionsQueryV1;
  pager?: ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const outcome = (item: ReviewDecidedItemV1) => (
    <Badge variant={reviewDecisionBadgeVariant(item.outcome)}>
      {translateCopy(item.outcome === 'approved' ? 'reviewdecisions.approved' : 'reviewdecisions.rejected')}
    </Badge>
  );
  const publisherName = (item: ReviewDecidedItemV1) => (
    item.publisher ? item.publisher.displayName : translateCopy('reviewqueue.official')
  );
  return (
    <section aria-label={translateCopy('reviewdecisions.recentDecisions')} className="l-stack l-stack--lg">
      <p className="c-review-desk__lead">{translateCopy('reviewdecisions.decisionsOfTheLastThirtyDaysNewestFirst')}</p>
      <div className="c-toolbar">
        <DeskTypeFilter
          allowedPackageTypes={decisions.allowedPackageTypes}
          hrefFor={(packageType) => reviewDecisionsPagePath({
            schemaVersion: query.schemaVersion,
            data: { ...query.data, packageType, cursor: null },
          })}
          packageType={query.data.packageType}
        />
        <span className="c-toolbar__spacer" />
      </div>
      <DeskUnavailableRows
        rows={decisions.unavailable.map((row) => ({ id: row.submissionId, at: row.decidedAt }))}
      />
      {decisions.items.length === 0 && decisions.unavailable.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy('reviewdecisions.noDecisionsInTheLastThirtyDays')}</p>
        </div>
      ) : null}
      {decisions.items.length > 0 ? (
        <AdministrationList
          label={translateCopy('reviewdecisions.recentDecisions')}
          rows={decisions.items.map((item) => (
            <AdministrationStackRow
              context={`v${item.version} · ${publisherName(item)} · ${item.reviewer.displayName}`}
              end={outcome(item)}
              href={reviewSubmissionPagePath(item.submissionId, null)}
              key={item.decisionId}
              title={item.displayName}
              toneKey={item.packageId}
            />
          ))}
          table={(
            <table>
              <thead>
                <tr>
                  <th scope="col">{translateCopy('reviewqueue.work')}</th>
                  <th scope="col">{translateCopy('reviewdecisions.version')}</th>
                  <th scope="col">{translateCopy('reviewdecisions.decision')}</th>
                  <th scope="col">{translateCopy('reviewdecisions.reviewer')}</th>
                  <th aria-sort="descending" scope="col">{translateCopy('reviewdecisions.decided')}</th>
                  <th data-cell="actions" scope="col">
                    <span className="sr-only">{translateCopy('reviewqueue.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {decisions.items.map((item) => {
                  const href = reviewSubmissionPagePath(item.submissionId, null);
                  return (
                    <tr key={item.decisionId}>
                      <td data-cell="primary">
                        <AdministrationIdentity
                          context={item.publisher
                            ? translateCopy('reviewqueue.byPublisher', { value1: item.publisher.displayName })
                            : translateCopy('reviewqueue.official')}
                          href={href}
                          title={item.displayName}
                          toneKey={item.packageId}
                        />
                      </td>
                      <td>v{item.version}</td>
                      <td>{outcome(item)}</td>
                      <td>
                        <div className="c-admin-ident__text">
                          <span>{item.reviewer.displayName}</span>
                          <span className="c-admin-ident__sub">@{item.reviewer.username}</span>
                        </div>
                      </td>
                      <td title={formatAbsoluteTime(item.decidedAt, locale)}>
                        {formatRelativeTime(item.decidedAt, undefined, locale)}
                      </td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          <Button asChild size="sm" variant="ghost">
                            <NavigationLink
                              aria-label={translateCopy('reviewdecisions.openDecisionOf', {
                                value1: `${item.displayName} v${item.version}`,
                              })}
                              href={href}
                            >
                              {translateCopy('reviewdecisions.open')}
                            </NavigationLink>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        />
      ) : null}
      {pager}
    </section>
  );
}
