'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { ReactNode } from 'react';

import type {
  ReviewPublicationTaskV1,
  ReviewPublicationTasksV1,
} from '@daoyuan/review/domain';
import {
  reviewPublicationPagePath,
  reviewSubmissionPagePath,
} from '@daoyuan/review/ui/routes';
import { ListPager } from '@daoyuan/workshop-client/shell/ListPager';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';


import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';
import {
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
} from '@daoyuan/workshop-administration/ui/administration-list';
import { getPublicationStatusPresentation } from './display/PublicationFailureNotice';
import { formatAbsoluteTime, formatMonthDay } from '@daoyuan/release-presentation/domain/format-time';

const statusTones = { pending: 'none', running: 'gold', failed: 'error' } as const;

/** The first sentence of a failure's presentation, without its closing stop: what failed. */
function failureSummary(presentation: string): string {
  const [first = presentation] = presentation.split(/(?<=[.。])\s*/u);
  return first.replace(/[.。]$/u, '');
}

/**
 * The desk's Publishing tab: approved versions on their way to the public directory, each named
 * by its work and linked to the review that approved it, with its retry and publication record.
 */
export function PublicationOperations({
  operations,
  hasPreviousPage,
  onNextPage,
  onPreviousPage,
  pending = false,
  renderRetry,
}: Readonly<{
  operations: ReviewPublicationTasksV1;
  hasPreviousPage: boolean;
  onNextPage: (() => void) | null;
  onPreviousPage: () => void;
  pending?: boolean;
  renderRetry: (task: ReviewPublicationTaskV1) => ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const byline = ({ operation, approval }: ReviewPublicationTaskV1) => translateCopy(
    'publicationoperations.versionBy',
    {
      value1: operation.version,
      value2: approval.publisher?.displayName ?? translateCopy('publicationoperations.official'),
    },
  );
  const statusLabel = (status: ReviewPublicationTaskV1['operation']['status']) => (
    status === 'pending'
      ? translateCopy('publicationoperations.waitingToPublish')
      : getPublicationStatusPresentation(status, locale).label
  );
  return (
    <section aria-label={translateCopy("publicationoperations.publicationTasks")} className="c-review-desk">
      <p className="c-review-desk__lead">{translateCopy("publicationoperations.pendingRunningAndFailedPublicationsRemainHere")}</p>
      {operations.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("publicationoperations.noPublicationTasksNeedAttention")}</p>
        </div>
      ) : (
        <AdministrationList
          label={translateCopy("publicationoperations.publicationTasks")}
          rows={operations.items.map((task) => {
            const presentation = getPublicationStatusPresentation(task.operation.status, locale);
            return (
              <AdministrationStackRow
                context={byline(task)}
                end={<Badge variant={presentation.variant}>{statusLabel(task.operation.status)}</Badge>}
                href={reviewPublicationPagePath(task.operation.releasePublicationId)}
                key={task.operation.releasePublicationId}
                title={task.approval.displayName}
                toneKey={task.operation.packageId}
              />
            );
          })}
          table={(
            <table>
              <thead>
                <tr>
                  <th scope="col">{translateCopy("publicationoperations.work")}</th>
                  <th scope="col">{translateCopy("publicationoperations.status")}</th>
                  <th aria-sort="descending" scope="col">
                    {translateCopy("publicationoperations.updated")}<span aria-hidden="true"> ↓</span>
                  </th>
                  <th scope="col">{translateCopy("publicationoperations.approvedIn")}</th>
                  <th data-cell="actions" scope="col">
                    <span className="sr-only">{translateCopy("publicationoperations.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {operations.items.map((task) => {
                  const { operation, approval } = task;
                  const target = `${approval.displayName} v${operation.version}`;
                  const failure = operation.failure
                    ? presentPublicationFailure(operation.failure, locale)
                    : null;
                  const detail = operation.failure && failure
                    ? translateCopy('publicationoperations.failureDetail', {
                      value1: failureSummary(failure),
                      value2: operation.failure.retryable
                        ? translateCopy('publicationoperations.canBeRetried')
                        : translateCopy('publicationoperations.canBeRestartedFromItsRecord'),
                    })
                    : null;
                  return (
                    <tr key={operation.releasePublicationId}>
                      <td data-cell="primary">
                        <AdministrationIdentity
                          context={byline(task)}
                          title={approval.displayName}
                          toneKey={operation.packageId}
                        />
                      </td>
                      <td
                        data-cell="detail"
                        title={operation.failure && failure ? `${failure} ${operation.failure.code}` : undefined}
                      >
                        <span className="c-admin-table__detail c-review-desk__status">
                          <span className="c-admin-dot" data-tone={statusTones[operation.status]}>
                            {statusLabel(operation.status)}
                          </span>
                          {detail ? <small>{detail}</small> : null}
                        </span>
                      </td>
                      <td>{formatAbsoluteTime(operation.updatedAt, locale)}</td>
                      <td>
                        <span className="c-review-desk__approval">
                          <NavigationLink
                            href={reviewSubmissionPagePath(approval.submissionId, null)}
                            title={formatAbsoluteTime(approval.decidedAt, locale)}
                          >
                            {translateCopy("publicationoperations.approvedBy", {
                              value1: approval.reviewer.displayName,
                              value2: formatMonthDay(approval.decidedAt, locale),
                            })}
                          </NavigationLink>
                        </span>
                      </td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          <div className="c-review-desk__actions">
                            {renderRetry(task)}
                            <Button asChild size="sm" variant="ghost">
                              <NavigationLink
                                aria-label={translateCopy("publicationoperations.publicationRecordOf", { value1: target })}
                                href={reviewPublicationPagePath(operation.releasePublicationId)}
                              >
                                {translateCopy("publicationoperations.record")}
                              </NavigationLink>
                            </Button>
                          </div>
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
      <ListPager
        ariaLabel={translateCopy("publicationoperations.publicationTaskPagination")}
        nextAvailable={onNextPage !== null}
        onNext={() => onNextPage?.()}
        onPrevious={onPreviousPage}
        pending={pending}
        previousAvailable={hasPreviousPage}
      />
    </section>
  );
}
