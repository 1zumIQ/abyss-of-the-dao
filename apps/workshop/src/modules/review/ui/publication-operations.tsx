'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/messages';


import type { ReactNode } from 'react';

import type {
  WorkshopPublicationOperationsData,
} from '@/modules/publication/domain/browser-transport';
import { reviewPublicationPagePath } from '@/modules/review/ui/routes';
import { ListPager } from '@/modules/shell/ui/ListPager';
import { NavigationLink } from '@/modules/shell/ui/NavigationLink';

import { ReviewBadge as Badge } from './display/ReviewBadge';
import {
  getPublicationExecutionAttention,
  getPublicationStatusPresentation,
  PublicationFailureNotice,
} from './display/PublicationFailureNotice';
import { formatAbsoluteTime, formatRelativeTime } from './display/format';

export function PublicationOperations({
  operations,
  hasPreviousPage,
  onNextPage,
  onPreviousPage,
  pending = false,
  renderRetry,
}: Readonly<{
  operations: WorkshopPublicationOperationsData;
  hasPreviousPage: boolean;
  onNextPage: (() => void) | null;
  onPreviousPage: () => void;
  pending?: boolean;
  renderRetry: (operation: WorkshopPublicationOperationsData['items'][number]) => ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <section aria-label={translateCopy("publicationoperations.publicationTasks")} className="c-panel c-review-section">
      <div className="c-panel__head c-review-section__head">
        <div>
          <h2 className="c-panel__title">{translateCopy("publicationoperations.publicationTasks")}</h2>
          <p className="c-panel__meta">{translateCopy("publicationoperations.pendingRunningAndFailedPublicationsRemainHere")}</p>
        </div>
      </div>
      <div className="c-panel__body">
        {operations.items.length === 0 ? (
          <p className="c-review-empty">{translateCopy("publicationoperations.noPublicationTasksNeedAttention")}</p>
        ) : (
          <ul className="c-rowlist">
            {operations.items.map((operation) => {
              const attention = getPublicationExecutionAttention(operation);
              const displayFailure = operation.failure ?? attention;
              const presentation = getPublicationStatusPresentation(
                operation.status,
                attention, locale,
              );
              return (
                <li className="c-rowlist__row" key={operation.releasePublicationId}>
                  <div className="c-review-row__main">
                    <div className="c-review-row__title">
                      <h3
                        className="c-review-row__name"
                        title={`${operation.packageId}@${operation.version}`}
                      >
                        {operation.packageId}@{operation.version}
                      </h3>
                      <Badge variant={presentation.variant}>{presentation.label}</Badge>
                    </div>
                    <p className="c-review-row__id c-mono c-truncate">
                      {operation.releasePublicationId}
                    </p>
                    <p className="c-panel__meta" title={formatAbsoluteTime(operation.updatedAt, locale)}>
                      {translateCopy("publicationoperations.updatedAt")}{formatRelativeTime(operation.updatedAt, undefined, locale)}
                    </p>
                    {displayFailure ? (
                      <PublicationFailureNotice
                        failure={displayFailure}
                      />
                    ) : null}
                  </div>
                  <div className="c-review-row__actions">
                    <NavigationLink
                      className="c-button c-button--outline"
                      href={reviewPublicationPagePath(operation.releasePublicationId)}
                    >
                      {translateCopy("publicationoperations.viewDetails")}</NavigationLink>
                    {renderRetry(operation)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <ListPager
          ariaLabel={translateCopy("publicationoperations.publicationTaskPagination")}
          nextAvailable={onNextPage !== null}
          onNext={() => onNextPage?.()}
          onPrevious={onPreviousPage}
          pending={pending}
          previousAvailable={hasPreviousPage}
        />
      </div>
    </section>
  );
}
