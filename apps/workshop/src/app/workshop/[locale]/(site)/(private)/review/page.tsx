import { notFound } from 'next/navigation';

import {
  ReviewQueueData,
} from '@/modules/review/ui/data/ReviewQueueData';
import {
  parseWorkshopReviewQueueQuery,
} from '@/app/workshop/api/review/_lib/query';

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
  const query = parseWorkshopReviewQueueQuery(
    queueQueryRequest(await searchParams),
  );
  if (!query) notFound();
  return <ReviewQueueData query={query} />;
}
