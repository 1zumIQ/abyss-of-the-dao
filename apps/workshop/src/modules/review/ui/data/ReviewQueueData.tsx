'use client';

import { notFound } from 'next/navigation';

import {
  listReviewQueueQuerySchemaV1,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';
import {
  shouldWithdrawWorkshopData,
  workshopDataAccessKind,
} from '@/modules/client-data';
import {
  ReviewPage,
  ReviewQueue,
} from '@/modules/review/ui';
import {
  ReviewAccessNotice,
  ReviewErrorView,
} from '@/modules/review/ui/client';
import { StatePanel } from '@/modules/shell/ui';

import { useReviewQueue } from './hooks';
import { reviewQueuePagePath } from './routes';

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
    const access = workshopDataAccessKind(error);
    if (access === 'not_found') notFound();
    if (access === 'authentication' || access === 'forbidden') {
      return (
        <ReviewAccessNotice
          kind={access}
          returnTo={reviewQueuePagePath(query)}
        />
      );
    }
    return (
      <ReviewErrorView
        errorName={error instanceof Error ? error.name : 'ReviewQueueError'}
        reset={() => { void mutate(); }}
      />
    );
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
        <ReviewQueue
          nextHref={nextQuery ? reviewQueuePagePath(nextQuery) : null}
          packageType={query.data.packageType}
          queue={data}
        />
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
