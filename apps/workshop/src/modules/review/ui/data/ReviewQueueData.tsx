'use client';

import {
  listReviewQueueQuerySchemaV1,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';
import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import {
  ReviewPage,
  ReviewQueue,
} from '@/modules/review/ui';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client';
import { StatePanel } from '@/modules/shell/ui';

import { useReviewQueue } from './hooks';
import { reviewQueuePagePath } from '@/modules/review/ui/routes';

export function ReviewQueueData({
  query: rawQuery,
}: Readonly<{ query: ListReviewQueueQueryV1 }>) {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery);
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewQueue(query);

  if (error && (shouldWithdrawWorkshopData(error) || !data)) {
    return <ReviewDataFailure
      error={error}
      onRetry={mutate}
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
      busy={isLoading}
      lead="核对作者提交的内容与校验报告,批准后会作为独立任务发布。"
      title="审核队列"
    >
      {data ? (
        error ? (
          <ReviewStaleData onRetry={mutate}>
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
          title="正在读取待审核提交…"
          description="正在加载当前筛选下的审核队列。"
        />
      )}
    </ReviewPage>
  );
}
