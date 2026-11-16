'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { ReactNode } from 'react';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
} from '@daoyuan/review/domain';
import type {
  WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';
import {
  shouldWithdrawWorkshopData,
} from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';
import { DeskTabs } from '@daoyuan/review/ui/desk-list';
import { PublicationOperations } from '@daoyuan/review/ui/publication-operations';
import { ReviewDecisions } from '@daoyuan/review/ui/review-decisions';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { ReviewQueue } from '@daoyuan/review/ui/review-queue';
import { PublicationRetry } from '@daoyuan/review/ui/client/publication-retry';
import {
  ReviewStaleData,
} from '@daoyuan/review/ui/client/review-data-failure';
import { ManagementLoading } from '@daoyuan/workshop-governance/administration/ui/management-loading';
import {
  reviewDecisionsPagePath,
  reviewDeskViewPath,
  reviewQueuePagePath,
} from '@daoyuan/review/ui/routes';

import {
  useReviewDecisions,
  useReviewPublicationOperations,
  useReviewQueue,
} from './hooks';
import { ReviewFrameFailure } from './review-frame';

/** Which desk tab a page shows, with that tab's query. */
export type ReviewDeskQuery =
  | Readonly<{ view: 'waiting'; query: ListReviewQueueQueryV1 }>
  | Readonly<{ view: 'publishing'; packageType: 'all' | WorkshopPackageType }>
  | Readonly<{ view: 'decided'; query: ListReviewDecisionsQueryV1 }>;

/**
 * The review desk: Waiting, Publishing and Decided tabs under one page head. Every failure,
 * an access failure included, stays inside the desk's frame.
 */
export function QueueData({ desk }: Readonly<{ desk: ReviewDeskQuery }>) {
  if (desk.view === 'waiting') {
    const query = listReviewQueueQuerySchemaV1.parse(desk.query);
    return <WaitingData key={`${query.data.packageType}:${query.data.lane}`} query={query} />;
  }
  if (desk.view === 'decided') {
    const query = listReviewDecisionsQuerySchemaV1.parse(desk.query);
    return <DecidedData key={query.data.packageType} query={query} />;
  }
  return <PublishingData key={desk.packageType} packageType={desk.packageType} />;
}

function DeskPage({
  view,
  packageType,
  busy,
  waitingCount,
  publishingFailures,
  children,
}: Readonly<{
  view: 'waiting' | 'publishing' | 'decided';
  packageType: 'all' | WorkshopPackageType;
  busy: boolean;
  waitingCount?: number;
  publishingFailures?: number;
  children: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewPage
      busy={busy}
      lead={translateCopy("reviewqueuedatapage.reviewSubmittedContentAndValidationReportsApprovedContentIs")}
      title={translateCopy("reviewqueuedatapage.reviewQueue")}
    >
      <DeskTabs
        packageType={packageType}
        publishingFailures={publishingFailures}
        view={view}
        waitingCount={waitingCount}
      />
      {children}
    </ReviewPage>
  );
}

/** An access failure withdraws the tabs, which it would deny as well, but keeps the desk frame. */
function DeskAccessFailure({
  error,
  onRetry,
  returnTo,
}: Readonly<{ error: unknown; onRetry: () => Promise<unknown>; returnTo: string }>) {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewPage
      lead={translateCopy("reviewqueuedatapage.reviewSubmittedContentAndValidationReportsApprovedContentIs")}
      title={translateCopy("reviewqueuedatapage.reviewQueue")}
    >
      <ReviewFrameFailure error={error} onRetry={onRetry} returnTo={returnTo} />
    </ReviewPage>
  );
}

function WaitingData({ query }: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  // Queue cursors live in the URL for deep links.
  const queuePages = useCursorPages({
    initial: { queue: query.data.cursor },
    hrefFor: (cursors) => reviewQueuePagePath({
      schemaVersion: query.schemaVersion,
      data: { ...query.data, cursor: cursors.queue },
    }),
  });
  const queueQuery = {
    schemaVersion: query.schemaVersion,
    data: { ...query.data, cursor: queuePages.cursors.queue },
  };
  const { data, error, isLoading, mutate } = useReviewQueue(queueQuery);
  const returnTo = reviewQueuePagePath(queueQuery);

  if (error && shouldWithdrawWorkshopData(error)) {
    return <DeskAccessFailure error={error} onRetry={mutate} returnTo={returnTo} />;
  }
  return (
    <DeskPage
      busy={isLoading}
      packageType={query.data.packageType}
      view="waiting"
      waitingCount={data?.lanes.waiting}
    >
      {data ? (
        <ReviewStaleData error={error} onRetry={mutate}>
          <ReviewQueue
            pager={queuePages.pager('queue', {
              nextCursor: data.nextCursor,
              pending: isLoading,
              caption: translateCopy('reviewqueuedatapage.oldestFirstPerPage', { count: query.data.limit }),
            })}
            query={queueQuery}
            queue={data}
          />
        </ReviewStaleData>
      ) : error ? (
        <ReviewFrameFailure
          error={error}
          fallbackTitle={translateCopy("reviewqueuedatapage.pendingSubmissionsCouldNotBeLoaded")}
          onRetry={mutate}
          returnTo={returnTo}
          scopeLabel={translateCopy("reviewqueuedatapage.reviewQueue")}
        />
      ) : (
        <ManagementLoading
          description={translateCopy("reviewqueuedatapage.loadingTheReviewQueueForTheCurrentFilters")}
          title={translateCopy("reviewqueuedatapage.loadingPendingSubmissions")}
        />
      )}
    </DeskPage>
  );
}

function PublishingData({ packageType }: Readonly<{ packageType: 'all' | WorkshopPackageType }>) {
  const translateCopy = useTranslations(messages);
  // Publication tasks are a live queue with pagination kept in memory.
  const operationsPages = useCursorPages<{
    operations: WorkshopPublicationOperationsQuery['cursor'];
  }>({
    initial: { operations: null },
  });
  const operations = useReviewPublicationOperations({
    packageType,
    cursor: operationsPages.cursors.operations,
    limit: 20,
  });
  const operationsNextCursor = operations.data?.nextCursor ?? null;
  const returnTo = reviewDeskViewPath('publishing', packageType);

  if (operations.error && shouldWithdrawWorkshopData(operations.error)) {
    return <DeskAccessFailure error={operations.error} onRetry={operations.mutate} returnTo={returnTo} />;
  }
  return (
    <DeskPage
      busy={operations.isLoading}
      packageType={packageType}
      // The page's failed tasks, which the tab counts while it is open.
      publishingFailures={operations.data?.items.filter(({ operation }) => operation.status === 'failed').length}
      view="publishing"
    >
      {operations.data ? (
        <ReviewStaleData error={operations.error} onRetry={operations.mutate}>
          <PublicationOperations
            hasPreviousPage={operationsPages.canPrevious('operations')}
            onNextPage={operationsNextCursor ? () => {
              operationsPages.advance('operations', operationsNextCursor);
            } : null}
            onPreviousPage={() => operationsPages.previous('operations')}
            operations={operations.data}
            pending={operations.isLoading}
            renderRetry={({ operation, approval }) => operation.canRetry ? (
              <PublicationRetry
                disabled={Boolean(operations.error)}
                key={operation.latestAttemptId}
                onProjectionRefresh={operations.mutate}
                releasePublicationId={operation.releasePublicationId}
                targetLabel={`${approval.displayName} v${operation.version}`}
                variant="row"
              />
            ) : null}
          />
        </ReviewStaleData>
      ) : operations.error ? (
        <ReviewFrameFailure
          error={operations.error}
          fallbackTitle={translateCopy("reviewqueuedatapage.publicationTasksCouldNotBeLoaded")}
          onRetry={operations.mutate}
          returnTo={returnTo}
          scopeLabel={translateCopy("reviewqueuedatapage.publicationTaskList")}
        />
      ) : (
        <ManagementLoading
          description={translateCopy("reviewqueuedatapage.loadingPublicationStatesRequiringReviewerAttention")}
          shape="lane"
          title={translateCopy("reviewqueuedatapage.loadingPublicationTasks")}
        />
      )}
    </DeskPage>
  );
}

function DecidedData({ query }: Readonly<{ query: ListReviewDecisionsQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  const decisionPages = useCursorPages({
    initial: { decisions: query.data.cursor },
    hrefFor: (cursors) => reviewDecisionsPagePath({
      schemaVersion: query.schemaVersion,
      data: { ...query.data, cursor: cursors.decisions },
    }),
  });
  const decisionsQuery = {
    schemaVersion: query.schemaVersion,
    data: { ...query.data, cursor: decisionPages.cursors.decisions },
  };
  const { data, error, isLoading, mutate } = useReviewDecisions(decisionsQuery);
  const returnTo = reviewDecisionsPagePath(decisionsQuery);

  if (error && shouldWithdrawWorkshopData(error)) {
    return <DeskAccessFailure error={error} onRetry={mutate} returnTo={returnTo} />;
  }
  return (
    <DeskPage busy={isLoading} packageType={query.data.packageType} view="decided">
      {data ? (
        <ReviewStaleData error={error} onRetry={mutate}>
          <ReviewDecisions
            decisions={data}
            pager={decisionPages.pager('decisions', {
              nextCursor: data.nextCursor,
              pending: isLoading,
            })}
            query={decisionsQuery}
          />
        </ReviewStaleData>
      ) : error ? (
        <ReviewFrameFailure
          error={error}
          fallbackTitle={translateCopy("reviewqueuedatapage.recentDecisionsCouldNotBeLoaded")}
          onRetry={mutate}
          returnTo={returnTo}
          scopeLabel={translateCopy("reviewqueuedatapage.reviewQueue")}
        />
      ) : (
        <ManagementLoading
          description={translateCopy("reviewqueuedatapage.loadingTheDecisionsOfTheLastThirtyDays")}
          title={translateCopy("reviewqueuedatapage.loadingRecentDecisions")}
        />
      )}
    </DeskPage>
  );
}
