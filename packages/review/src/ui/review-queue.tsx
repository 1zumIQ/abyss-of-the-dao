'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  REVIEW_QUEUE_OVERDUE_HOURS,
  type ListReviewQueueQueryV1,
  type ReviewQueueLaneV1,
  type ReviewQueueRowTransportV1,
  type ReviewQueueTransportV1,
} from '@daoyuan/review/domain';
import {
  reviewQueuePagePath,
  reviewSubmissionPagePath,
} from '@daoyuan/review/ui/routes';

import {
  AdministrationCoverMark,
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
} from '@daoyuan/workshop-governance/administration/ui/administration-list';
import { DeskTypeFilter } from './desk-list';
import { formatAbsoluteTime, formatWaitingDuration } from './display/format';

type ReviewQueueProps = Readonly<{
  queue: ReviewQueueTransportV1;
  query: ListReviewQueueQueryV1;
  pager?: ReactNode;
  /** The moment waiting times are measured to. */
  now?: Date;
}>;

const OVERDUE_MS = REVIEW_QUEUE_OVERDUE_HOURS * 60 * 60 * 1000;

/**
 * The desk's Waiting tab: triage lanes that count and filter waiting submissions, then the
 * submissions oldest first, each with its publisher, whether it is new or an update, its
 * submission-time checks, what it carries and how long it has waited.
 */
export function ReviewQueue({ queue, query, pager, now = new Date() }: ReviewQueueProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { packageType, lane, limit } = query.data;
  const pathFor = (next: Readonly<{ packageType?: typeof packageType; lane?: ReviewQueueLaneV1 }>) => (
    reviewQueuePagePath({
      schemaVersion: query.schemaVersion,
      data: { packageType, lane, limit, ...next, cursor: null },
    })
  );
  const lanes: readonly Readonly<{
    lane: ReviewQueueLaneV1;
    count: number;
    label: string;
    meta: string;
  }>[] = [
    {
      lane: 'all',
      count: queue.lanes.waiting,
      label: translateCopy('reviewqueue.waiting'),
      meta: translateCopy('reviewqueue.oldestFirst'),
    },
    {
      lane: 'overdue',
      count: queue.lanes.overdue,
      label: translateCopy('reviewqueue.overFortyEightHours'),
      meta: translateCopy('reviewqueue.pastTheReviewTarget'),
    },
    {
      lane: 'stale',
      count: queue.lanes.stale,
      label: translateCopy('reviewqueue.checksChanged'),
      meta: translateCopy('reviewqueue.rulesOrDependenciesChangedRecheckedAtApproval'),
    },
    {
      lane: 'scripts',
      count: queue.lanes.scripts,
      label: translateCopy('reviewqueue.withScripts'),
      meta: translateCopy('reviewqueue.readTheScriptAnalysisFirst'),
    },
  ];

  const overdue = (row: ReviewQueueRowTransportV1) => (
    now.getTime() - new Date(row.submission.submittedAt).getTime() >= OVERDUE_MS
  );
  const publisherName = (row: ReviewQueueRowTransportV1) => (
    row.publisher ? row.publisher.displayName : translateCopy('reviewqueue.official')
  );
  const kindLabel = (row: ReviewQueueRowTransportV1) => (
    row.baseVersion === null
      ? translateCopy('reviewqueue.newWork')
      : translateCopy('reviewqueue.updateFrom', { value1: row.baseVersion })
  );
  const counted = (count: number, one: Parameters<typeof translateCopy>[0], other: Parameters<typeof translateCopy>[0]) => (
    translateCopy(count === 1 ? one : other, { count })
  );
  const reviewerName = (reviewer: ReviewQueueRowTransportV1['reviewers'][number]) => (
    reviewer.viewer ? translateCopy('reviewqueue.you') : `${reviewer.displayName} @${reviewer.username}`
  );
  const reviewing = (row: ReviewQueueRowTransportV1) => (
    row.reviewers.length === 0
      ? null
      : translateCopy('reviewqueue.reviewing', { value1: row.reviewers.map(reviewerName).join(', ') })
  );
  const contents = (row: ReviewQueueRowTransportV1) => {
    const parts = [
      row.contents.imageCount > 0 ? counted(row.contents.imageCount, 'reviewqueue.image', 'reviewqueue.images') : null,
      row.contents.scriptCount > 0 ? counted(row.contents.scriptCount, 'reviewqueue.script', 'reviewqueue.scripts') : null,
      row.contents.regexCount > 0 ? counted(row.contents.regexCount, 'reviewqueue.regexScript', 'reviewqueue.regexScripts') : null,
    ].filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join(' · ') : translateCopy('reviewqueue.noImagesOrScripts');
  };

  return (
    <section aria-label={translateCopy("reviewqueue.pendingSubmissions")} className="l-stack l-stack--lg">
      <div aria-label={translateCopy('reviewqueue.triage')} className="c-review-lanes" role="group">
        {lanes.map((item) => (
          <NavigationLink
            aria-current={lane === item.lane ? 'true' : undefined}
            className="c-review-lane"
            data-tone={item.lane !== 'all' && item.count > 0 ? 'attention' : undefined}
            href={pathFor({ lane: item.lane })}
            key={item.lane}
            replace
          >
            <span className="c-review-lane__count">{item.count}</span>
            <span className="c-review-lane__label">{item.label}</span>
            <span className="c-review-lane__meta">{item.meta}</span>
          </NavigationLink>
        ))}
      </div>

      <div className="c-toolbar">
        <DeskTypeFilter
          allowedPackageTypes={queue.allowedPackageTypes}
          hrefFor={(type) => pathFor({ packageType: type })}
          packageType={packageType}
        />
        <span className="c-toolbar__spacer" />
      </div>

      {queue.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">
            {lane === 'all' && packageType === 'all'
              ? translateCopy("reviewqueue.noPendingSubmissions")
              : translateCopy("reviewqueue.noWaitingSubmissionMatchesThisView")}
          </p>
        </div>
      ) : (
        <AdministrationList
          label={translateCopy('reviewqueue.waitingSubmissions')}
          rows={queue.items.map((row) => (
            <AdministrationStackRow
              context={[
                `v${row.submission.version}`,
                kindLabel(row),
                publisherName(row),
                reviewing(row),
              ].filter((part) => part !== null).join(' · ')}
              end={(
                <span className={overdue(row) ? 'c-review-desk__overdue' : undefined}>
                  {formatWaitingDuration(row.submission.submittedAt, now, locale)}
                </span>
              )}
              href={reviewSubmissionPagePath(row.submission.submissionId, null)}
              key={row.submission.submissionId}
              title={row.submission.displayName}
              toneKey={row.submission.packageId}
            />
          ))}
          table={(
            <table>
              <thead>
                <tr>
                  <th scope="col">{translateCopy('reviewqueue.work')}</th>
                  <th scope="col">{translateCopy('reviewqueue.submission')}</th>
                  <th scope="col">{translateCopy('reviewqueue.checks')}</th>
                  <th scope="col">{translateCopy('reviewqueue.contents')}</th>
                  <th aria-sort="descending" scope="col">{translateCopy('reviewqueue.waitingColumn')}</th>
                  <th scope="col">{translateCopy('reviewqueue.reviewer')}</th>
                  <th data-cell="actions" scope="col">
                    <span className="sr-only">{translateCopy('reviewqueue.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {queue.items.map((row) => {
                  const href = reviewSubmissionPagePath(row.submission.submissionId, null);
                  const { checks } = row;
                  return (
                    <tr key={row.submission.submissionId}>
                      <td data-cell="primary">
                        <AdministrationIdentity
                          context={row.publisher
                            ? translateCopy('reviewqueue.byPublisher', { value1: row.publisher.displayName })
                            : translateCopy('reviewqueue.official')}
                          href={href}
                          title={row.submission.displayName}
                          toneKey={row.submission.packageId}
                        />
                      </td>
                      <td>
                        <div className="c-admin-ident__text">
                          <span>v{row.submission.version}</span>
                          <span className="c-admin-ident__sub">{kindLabel(row)}</span>
                        </div>
                      </td>
                      <td>
                        <div className="c-review-desk__checks">
                          <span>
                            {checks.warningCount > 0
                              ? counted(checks.warningCount, 'reviewqueue.passedWithAWarning', 'reviewqueue.passedWithWarnings')
                              : translateCopy('reviewqueue.passed')}
                          </span>
                          {checks.staleReasons.length > 0 ? (
                            <Badge variant="warning">
                              {checks.staleReasons.includes('ruleset_changed')
                                ? translateCopy('reviewqueue.rulesChanged')
                                : translateCopy('reviewqueue.dependenciesChanged')}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td><span className="c-admin-ident__sub">{contents(row)}</span></td>
                      <td title={formatAbsoluteTime(row.submission.submittedAt, locale)}>
                        <span className={overdue(row) ? 'c-review-desk__overdue' : undefined}>
                          {formatWaitingDuration(row.submission.submittedAt, now, locale)}
                        </span>
                      </td>
                      <td>
                        {row.reviewers.length === 0 ? (
                          <span className="c-admin-table__none">
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">{translateCopy('reviewqueue.noOneHasItOpen')}</span>
                          </span>
                        ) : (
                          <ul className="c-review-desk__reviewers">
                            {row.reviewers.map((reviewer) => (
                              <li key={reviewer.publisherId}>
                                <AdministrationCoverMark
                                  cover={{ shape: 'round', toneKey: reviewer.publisherId }}
                                  title={reviewer.displayName}
                                />
                                {reviewerName(reviewer)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          <Button asChild size="sm" variant="outline">
                            <NavigationLink
                              aria-label={translateCopy('reviewqueue.openReviewOf', {
                                value1: `${row.submission.displayName} v${row.submission.version}`,
                              })}
                              href={href}
                            >
                              {translateCopy("reviewqueue.openReview")}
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
      )}

      {pager}
    </section>
  );
}
