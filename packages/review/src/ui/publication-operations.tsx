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
import {
  AdministrationIdentity,
  AdministrationList,
  AdministrationStackRow,
} from '@daoyuan/workshop-governance/administration/ui/administration-list';
import {
  getPublicationStatusPresentation,
  PublicationFailureNotice,
} from './display/PublicationFailureNotice';
import { formatAbsoluteTime, formatRelativeTime } from './display/format';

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
  return (
    <section aria-label={translateCopy("publicationoperations.publicationTasks")} className="l-stack">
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
                end={<Badge variant={presentation.variant}>{presentation.label}</Badge>}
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
                  <th aria-sort="descending" scope="col">{translateCopy("publicationoperations.updated")}</th>
                  <th scope="col">{translateCopy("publicationoperations.approvedIn")}</th>
                  <th data-cell="actions" scope="col">
                    <span className="sr-only">{translateCopy("publicationoperations.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {operations.items.map((task) => {
                  const { operation, approval } = task;
                  const presentation = getPublicationStatusPresentation(operation.status, locale);
                  const target = `${approval.displayName} v${operation.version}`;
                  return (
                    <tr key={operation.releasePublicationId}>
                      <td data-cell="primary">
                        <AdministrationIdentity
                          context={byline(task)}
                          title={approval.displayName}
                          toneKey={operation.packageId}
                        />
                      </td>
                      <td data-cell="detail">
                        <div className="c-review-desk__status">
                          <Badge variant={presentation.variant}>{presentation.label}</Badge>
                          {operation.failure ? <PublicationFailureNotice failure={operation.failure} /> : null}
                        </div>
                      </td>
                      <td title={formatAbsoluteTime(operation.updatedAt, locale)}>
                        {formatRelativeTime(operation.updatedAt, undefined, locale)}
                      </td>
                      <td>
                        <NavigationLink
                          className="c-review-desk__approval"
                          href={reviewSubmissionPagePath(approval.submissionId, null)}
                          title={formatAbsoluteTime(approval.decidedAt, locale)}
                        >
                          {translateCopy("publicationoperations.approvedBy", {
                            value1: approval.reviewer.displayName,
                            value2: formatRelativeTime(approval.decidedAt, undefined, locale),
                          })}
                        </NavigationLink>
                      </td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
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
