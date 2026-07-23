import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  ReviewPage,
  ReviewQueue,
} from '@/modules/review/ui';
import { ReviewAccessNotice } from '@/modules/review/ui/client';
import {
  encodeWorkshopReviewQueueCursor,
  parseWorkshopReviewQueueQuery,
} from '@/app/workshop/api/review/_lib/query';

import {
  captureReviewPageAccess,
  readReviewQueuePage,
  ReviewPageAccessError,
} from './_lib/page-data';
import { reviewQueueRoute } from './_lib/routes';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

type ReviewQueuePageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function queueQueryRequest(
  searchParams: Record<string, string | string[] | undefined>,
): Request {
  const query = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(searchParams)) {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      if (value !== undefined) query.append(key, value);
    }
  }
  return new Request(
    `http://workshop.internal/workshop/api/review/submissions?${query.toString()}`,
  );
}

export default async function WorkshopReviewQueuePage({
  searchParams,
}: ReviewQueuePageProps) {
  noStore();
  const query = parseWorkshopReviewQueueQuery(
    queueQueryRequest(await searchParams),
  );
  if (!query) notFound();

  const queue = await captureReviewPageAccess(() => readReviewQueuePage(query));
  if (queue instanceof ReviewPageAccessError) {
    if (queue.access === 'not_found') notFound();
    return (
      <ReviewAccessNotice
        kind={queue.access}
        returnTo={reviewQueueRoute(query)}
      />
    );
  }

  const nextCursor = queue.nextCursor === null
    ? null
    : encodeWorkshopReviewQueueCursor(queue.nextCursor);
  const nextSearch = new URLSearchParams();
  if (query.data.packageType !== 'all') {
    nextSearch.set('packageType', query.data.packageType);
  }
  if (nextCursor) nextSearch.set('cursor', nextCursor);

  return (
    <ReviewPage
      lead="核对作者提交的内容与校验报告,批准后会作为独立任务发布。"
      title="审核队列"
    >
      <ReviewQueue
        nextHref={nextCursor ? `/workshop/review?${nextSearch.toString()}` : null}
        packageType={query.data.packageType}
        queue={queue}
      />
    </ReviewPage>
  );
}
