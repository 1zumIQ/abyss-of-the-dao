'use client';

import { useState } from 'react';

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
import { PublicationOperations } from '@/modules/review/ui/publication-operations';
import { ReviewPage } from '@/modules/review/ui/review-page';
import { ReviewQueue } from '@/modules/review/ui/review-queue';
import { PublicationRetry } from '@/modules/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client/review-data-failure';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';

import {
  useReviewPublicationOperations,
  useReviewQueue,
} from './hooks';
import { reviewQueuePagePath } from '@/modules/review/ui/routes';

export function ReviewQueueData({
  query: rawQuery,
}: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery);
  return <ReviewQueueDataPage key={query.data.packageType} query={query} />;
}

function ReviewQueueDataPage({
  query,
}: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const [operationCursors, setOperationCursors] = useState<
    WorkshopPublicationOperationsQuery['cursor'][]
  >([null]);
  const operationCursor = operationCursors.at(-1) ?? null;
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewQueue(query);
  const operationsQuery = {
    packageType: query.data.packageType,
    cursor: operationCursor,
    limit: 20,
  } as const;
  const operations = useReviewPublicationOperations(operationsQuery);

  const withdrawal = [error, operations.error].find(
    (candidate) => candidate && shouldWithdrawWorkshopData(candidate),
  );
  if (withdrawal) {
    return <ReviewDataFailure
      error={withdrawal}
      onRetry={() => Promise.all([mutate(), operations.mutate()])}
      returnTo={reviewQueuePagePath(query)}
    />;
  }

  const nextQuery = data?.nextCursor
    ? listReviewQueueQuerySchemaV1.parse({
        schemaVersion: query.schemaVersion,
        data: {
          ...query.data,
          cursor: data.nextCursor,
        },
      })
    : null;

  return (
    <ReviewPage
      busy={isLoading || operations.isLoading}
      lead="核对作者提交的内容与校验报告，批准后会作为独立任务发布。"
      title="审核队列"
    >
      {data ? (
        error ? (
          <ReviewStaleData error={error} onRetry={mutate}>
            <ReviewQueue
              nextHref={nextQuery ? reviewQueuePagePath(nextQuery) : null}
              packageType={query.data.packageType}
              queue={data}
            />
          </ReviewStaleData>
        ) : (
          <ReviewQueue
            nextHref={nextQuery ? reviewQueuePagePath(nextQuery) : null}
            packageType={query.data.packageType}
            queue={data}
          />
        )
      ) : (
        <StatePanel
          eyebrow="审核队列"
          title={error ? '暂时无法读取待审核提交' : '正在读取待审核提交…'}
          description={error
            ? '发布任务仍可查看；待审核队列可稍后重新读取。'
            : '正在加载当前筛选下的审核队列。'}
        />
      )}
      {operations.data ? (
        <ReviewStaleData
          error={operations.error}
          active={Boolean(operations.error)}
          onRetry={operations.mutate}
        >
          <PublicationOperations
            hasPreviousPage={operationCursors.length > 1}
            onNextPage={operations.data.nextCursor ? () => {
              setOperationCursors((current) => [
                ...current,
                operations.data!.nextCursor,
              ]);
            } : null}
            onPreviousPage={() => {
              setOperationCursors((current) => current.slice(0, -1));
            }}
            operations={operations.data}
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
      ) : (
        <StatePanel
          eyebrow="发布任务"
          title={operations.error ? '暂时无法读取发布任务' : '正在读取发布任务…'}
          description={operations.error
            ? '待审核提交仍可查看；发布任务可稍后重新读取。'
            : '正在加载需要审核者关注的发布状态。'}
        />
      )}
    </ReviewPage>
  );
}
