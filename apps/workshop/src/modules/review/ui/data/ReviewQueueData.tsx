'use client';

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
  // 待审核提交的游标在地址栏(深链可回放);发布任务是活动队列,页码只留在内存。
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
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewQueue({
    schemaVersion: query.schemaVersion,
    data: { ...query.data, cursor: queuePages.cursors.queue },
  });
  const operationsQuery = {
    packageType: query.data.packageType,
    cursor: operationsPages.cursors.operations,
    limit: 20,
  } as const;
  const operations = useReviewPublicationOperations(operationsQuery);
  const operationsNextCursor = operations.data?.nextCursor ?? null;

  const withdrawal = [error, operations.error].find(
    (candidate) => candidate && shouldWithdrawWorkshopData(candidate),
  );
  if (withdrawal) {
    return <ReviewDataFailure
      error={withdrawal}
      onRetry={() => Promise.all([mutate(), operations.mutate()])}
      returnTo={reviewQueuePagePath({
        schemaVersion: query.schemaVersion,
        data: { ...query.data, cursor: queuePages.cursors.queue },
      })}
    />;
  }

  return (
    <ReviewPage
      busy={isLoading || operations.isLoading}
      lead="核对作者提交的内容与校验报告，批准后会作为独立任务发布。"
      title="审核队列"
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
