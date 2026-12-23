'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';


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
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
  AdministrationToolbar,
} from '@daoyuan/workshop-administration/ui/administration-list';
import { DeskTypeFilter, DeskUnavailableRows } from './desk-list';
import { formatAbsoluteTime } from '@daoyuan/release-presentation/domain/format-time';
import { formatWaitingDuration } from './display/format';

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
  const { packageType, lane, limit, cursor } = query.data;
  const pathFor = (next: Readonly<{ packageType?: typeof packageType; lane?: ReviewQueueLaneV1 }>) => (
    reviewQueuePagePath({
      schemaVersion: query.schemaVersion,
      data: { packageType, lane, limit, ...next, cursor: null },
    })
  );
  // Pages run oldest first, so the first page of the whole queue (or of its overdue lane, which
  // holds the oldest submission whenever it holds any) opens with the longest wait.
  // An unverifiable row still waits, so it counts when it is the oldest.
  const oldest = cursor === null && (lane === 'all' || lane === 'overdue')
    ? [queue.items[0]?.submission.submittedAt, queue.unavailable[0]?.submittedAt]
      .filter((submittedAt) => submittedAt !== undefined)
      .sort()[0]
    : undefined;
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
      meta: oldest
        ? translateCopy('reviewqueue.oldestWaited', {
          value1: formatWaitingDuration(oldest, now, locale),
        })
        : translateCopy('reviewqueue.oldestFirst'),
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
      meta: translateCopy('reviewqueue.recheckedAtApproval'),
    },
    {
      lane: 'scripts',
      count: queue.lanes.scripts,
      label: translateCopy('reviewqueue.withScripts'),
      meta: translateCopy('reviewqueue.readTheAnalysisFirst'),
    },
  ];
  const laneTone = (item: (typeof lanes)[number]) => (
    item.lane === 'all' ? undefined : item.count > 0 ? 'attention' : 'clear'
  );
  const filtered = lane !== 'all' || packageType !== 'all';
  const shownCount = lanes.find((item) => item.lane === lane)?.count ?? queue.items.length;

  const overdue = (row: ReviewQueueRowTransportV1) => (
    now.getTime() - new Date(row.submission.submittedAt).getTime() >= OVERDUE_MS
  );
  const typeLabel = (row: ReviewQueueRowTransportV1) => (
    row.submission.packageType === 'dlc'
      ? translateCopy('typelabels.officialDlc')
      : translateCopy('typelabels.communityMod')
  );
  const publisherName = (row: ReviewQueueRowTransportV1) => (
    row.publisher ? row.publisher.displayName : translateCopy('reviewqueue.official')
  );
  const workContext = (row: ReviewQueueRowTransportV1) => translateCopy('reviewqueue.contextWithType', {
    value1: row.publisher
      ? translateCopy('reviewqueue.byPublisher', { value1: row.publisher.displayName })
      : translateCopy('reviewqueue.official'),
    value2: typeLabel(row),
  });
  const kindLabel = (row: ReviewQueueRowTransportV1) => (
    row.baseVersion === null
      ? translateCopy('reviewqueue.newWork')
      : translateCopy('reviewqueue.updateFrom', { value1: row.baseVersion })
  );
  const counted = (count: number, one: Parameters<typeof translateCopy>[0], other: Parameters<typeof translateCopy>[0]) => (
    translateCopy(count === 1 ? one : other, { count })
  );
  const reviewing = (reviewer: ReviewQueueRowTransportV1['reviewers'][number]) => (
    reviewer.viewer
      ? translateCopy('reviewqueue.youAreReviewing')
      : translateCopy('reviewqueue.reviewing', { value1: reviewer.displayName })
  );
  const reviewerName = (reviewer: ReviewQueueRowTransportV1['reviewers'][number]) => (
    reviewer.viewer ? translateCopy('reviewqueue.you') : reviewer.displayName
  );
  const reviewingContext = (row: ReviewQueueRowTransportV1) => (
    row.reviewers.length === 0 ? null : row.reviewers.map(reviewing).join(locale === 'zh' ? '、' : ', ')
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
    <section aria-label={translateCopy("reviewqueue.pendingSubmissions")} className="c-review-desk">
      <div aria-label={translateCopy('reviewqueue.triage')} className="c-review-lanes" role="group">
        {lanes.map((item) => (
          <NavigationLink
            aria-current={lane === item.lane ? 'true' : undefined}
            className="c-review-lane"
            data-tone={laneTone(item)}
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

      <AdministrationToolbar>
        <DeskTypeFilter
          allowedPackageTypes={queue.allowedPackageTypes}
          hrefFor={(type) => pathFor({ packageType: type })}
          packageType={packageType}
        />
        <span className="c-admin-toolbar__count" role="status">
          {filtered
            ? translateCopy('reviewqueue.shownCount', { count: shownCount })
            : translateCopy('reviewqueue.waitingCount', { count: queue.lanes.waiting })}
        </span>
      </AdministrationToolbar>

      <DeskUnavailableRows
        rows={queue.unavailable.map((row) => ({ id: row.submissionId, at: row.submittedAt }))}
      />

      {queue.items.length === 0 && queue.unavailable.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">
            {lane === 'all' && packageType === 'all'
              ? translateCopy("reviewqueue.noPendingSubmissions")
              : translateCopy("reviewqueue.noWaitingSubmissionMatchesThisView")}
          </p>
        </div>
      ) : null}
      {queue.items.length > 0 ? (
        <AdministrationList
          label={translateCopy('reviewqueue.waitingSubmissions')}
          rows={queue.items.map((row) => (
            <AdministrationStackRow
              context={[
                `v${row.submission.version}`,
                kindLabel(row),
                publisherName(row),
                reviewingContext(row),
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
                  <th aria-sort="descending" scope="col">
                    {translateCopy('reviewqueue.waitingColumn')}<span aria-hidden="true"> ↓</span>
                  </th>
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
                  const scriptCount = row.contents.scriptCount;
                  return (
                    <tr key={row.submission.submissionId}>
                      <td data-cell="primary">
                        <AdministrationIdentity
                          context={workContext(row)}
                          href={href}
                          title={row.submission.displayName}
                          toneKey={row.submission.packageId}
                        />
                      </td>
                      <td>
                        <div className="c-admin-ident__text">
                          <span className="c-review-desk__version">v{row.submission.version}</span>
                          <span className="c-review-desk__sub">{kindLabel(row)}</span>
                        </div>
                      </td>
                      <td>
                        <div className="c-review-desk__checks">
                          {checks.warningCount > 0 ? (
                            <span className="c-admin-dot" data-tone="warning">
                              {counted(checks.warningCount, 'reviewqueue.warning', 'reviewqueue.warnings')}
                            </span>
                          ) : (
                            <span className="c-admin-dot" data-tone="ok">{translateCopy('reviewqueue.passed')}</span>
                          )}
                          {checks.staleReasons.length > 0 ? (
                            <span className="c-admin-dot" data-tone="warning">
                              {checks.staleReasons.includes('ruleset_changed')
                                ? translateCopy('reviewqueue.rulesChanged')
                                : translateCopy('reviewqueue.dependenciesChanged')}
                            </span>
                          ) : null}
                          {scriptCount > 0 ? (
                            <span className="c-admin-dot">
                              {counted(scriptCount, 'reviewqueue.script', 'reviewqueue.scripts')}
                            </span>
                          ) : (
                            <span className="c-admin-dot" data-tone="none">{translateCopy('reviewqueue.noScripts')}</span>
                          )}
                        </div>
                      </td>
                      <td><span className="c-review-desk__contents">{contents(row)}</span></td>
                      <td title={formatAbsoluteTime(row.submission.submittedAt, locale)}>
                        <span className={overdue(row) ? 'c-review-desk__overdue' : undefined}>
                          {formatWaitingDuration(row.submission.submittedAt, now, locale)}
                        </span>
                      </td>
                      <td>
                        {row.reviewers.length === 0 ? (
                          <span className="c-review-desk__sub">
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">{translateCopy('reviewqueue.noOneHasItOpen')}</span>
                          </span>
                        ) : (
                          <ul className="c-review-desk__reviewers">
                            {row.reviewers.map((reviewer) => (
                              <li key={reviewer.publisherId} title={`@${reviewer.username}`}>
                                <span aria-hidden="true" className="c-admin-ident__cover" data-shape="round">
                                  {Array.from(reviewer.displayName)[0]}
                                </span>
                                <span>{reviewerName(reviewer)}</span>
                                {reviewer.viewer
                                  ? translateCopy('reviewqueue.areReviewing')
                                  : translateCopy('reviewqueue.isReviewing')}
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
      ) : null}

      {pager}
    </section>
  );
}
