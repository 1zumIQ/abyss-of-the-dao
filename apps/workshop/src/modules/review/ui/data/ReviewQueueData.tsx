'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import {
  listReviewQueueQuerySchemaV1,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';
import type {
  WorkshopPublicationOperationsQuery,
} from '@/modules/publication/domain/browser-transport';
import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';
import { PublicationOperations } from '@/modules/review/ui/publication-operations';
import { ReviewPage } from '@/modules/review/ui/review-page';
import { ReviewQueue } from '@/modules/review/ui/review-queue';
import { PublicationRetry } from '@/modules/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client/review-data-failure';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';
import { reviewQueuePagePath } from '@/modules/review/ui/routes';

import {
  useReviewPublicationOperations,
  useReviewQueue,
} from './hooks';

export function ReviewQueueData({
  query: rawQuery,
}: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery);
  return <ReviewQueueDataPage key={query.data.packageType} query={query} />;
}

function ReviewQueueDataPage({
  query,
}: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  // Pending review cursors live in the URL for deep links. Publication tasks are a live queue with pagination kept in memory.
  const queuePages = useCursorPages({
    initial: { queue: query.data.cursor },
    hrefFor: (cursors) => reviewQueuePagePath({
      schemaVersion: query.schemaVersion,
      data: { ...query.data, cursor: cursors.queue },
    }),
  });
  const operationsPages = useCursorPages<{
    operations: WorkshopPublicationOperationsQuery['cursor'];
  }>({
    initial: { operations: null },
  });
  const queueQuery = {
    schemaVersion: query.schemaVersion,
    data: { ...query.data, cursor: queuePages.cursors.queue },
  };
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewQueue(queueQuery);
  const operationsQuery = {
    packageType: query.data.packageType,
    cursor: operationsPages.cursors.operations,
    limit: 20,
  } as const;
  const operations = useReviewPublicationOperations(operationsQuery);
  const operationsNextCursor = operations.data?.nextCursor ?? null;
  const returnTo = reviewQueuePagePath(queueQuery);

  const withdrawal = [error, operations.error].find(
    (candidate) => candidate && shouldWithdrawWorkshopData(candidate),
  );
  if (withdrawal) {
    return <ReviewDataFailure
      error={withdrawal}
      onRetry={() => Promise.all([mutate(), operations.mutate()])}
      returnTo={returnTo}
    />;
  }

  return (
    <ReviewPage
      busy={isLoading || operations.isLoading}
      lead={translateCopy("reviewqueuedatapage.reviewSubmittedContentAndValidationReportsApprovedContentIs")}
      title={translateCopy("reviewqueuedatapage.reviewQueue")}
    >
      {data ? (
        <ReviewStaleData active={Boolean(error)} error={error} onRetry={mutate}>
          <ReviewQueue
            packageType={query.data.packageType}
            pager={queuePages.pager('queue', {
              nextCursor: data.nextCursor,
              pending: isLoading,
            })}
            queue={data}
          />
        </ReviewStaleData>
      ) : error ? (
        <ReviewDataFailure
          error={error}
          fallbackTitle={translateCopy("reviewqueuedatapage.pendingSubmissionsCouldNotBeLoaded")}
          contextDescription={operations.data
            ? translateCopy("reviewqueuedatapage.publicationTasksRemainAvailableReloadTheReviewQueueLater")
            : undefined}
          onRetry={mutate}
          returnTo={returnTo}
          scopeLabel={translateCopy("reviewqueuedatapage.reviewQueue")}
        />
      ) : (
        <StatePanel
          eyebrow={translateCopy("reviewqueuedatapage.reviewQueue")}
          title={translateCopy("reviewqueuedatapage.loadingPendingSubmissions")}
          description={translateCopy("reviewqueuedatapage.loadingTheReviewQueueForTheCurrentFilters")}
        />
      )}
      {operations.data ? (
        <ReviewStaleData
          error={operations.error}
          active={Boolean(operations.error)}
          onRetry={operations.mutate}
        >
          <PublicationOperations
            hasPreviousPage={operationsPages.canPrevious('operations')}
            onNextPage={operationsNextCursor ? () => {
              operationsPages.advance('operations', operationsNextCursor);
            } : null}
            onPreviousPage={() => operationsPages.previous('operations')}
            operations={operations.data}
            pending={operations.isLoading}
            renderRetry={(operation) => operation.canRetry ? (
              <PublicationRetry
                disabled={Boolean(operations.error)}
                key={operation.latestAttemptId}
                onProjectionRefresh={operations.mutate}
                releasePublicationId={operation.releasePublicationId}
                targetLabel={`${operation.packageId}@${operation.version}`}
              />
            ) : null}
          />
        </ReviewStaleData>
      ) : operations.error ? (
        <ReviewDataFailure
          error={operations.error}
          fallbackTitle={translateCopy("reviewqueuedatapage.publicationTasksCouldNotBeLoaded")}
          contextDescription={data
            ? translateCopy("reviewqueuedatapage.pendingSubmissionsRemainAvailableReloadPublicationTasksLater")
            : undefined}
          onRetry={operations.mutate}
          returnTo={returnTo}
          scopeLabel={translateCopy("reviewqueuedatapage.publicationTaskList")}
        />
      ) : (
        <StatePanel
          eyebrow={translateCopy("reviewqueuedatapage.publicationTasks")}
          title={translateCopy("reviewqueuedatapage.loadingPublicationTasks")}
          description={translateCopy("reviewqueuedatapage.loadingPublicationStatesRequiringReviewerAttention")}
        />
      )}
    </ReviewPage>
  );
}
