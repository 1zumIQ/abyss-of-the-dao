import { notFound } from 'next/navigation';

import {
  QueueData,
  type ReviewDeskQuery,
} from '@daoyuan/review/ui/data/QueueData';
import {
  parseWorkshopReviewDecisionsQuery,
  parseWorkshopReviewQueueQuery,
} from '@/app/workshop/api/review/_lib/query';
import type { WorkshopSearchParams } from '@/app/workshop/_lib/query';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ReviewQueuePageProps = Readonly<{
  searchParams: Promise<WorkshopSearchParams>;
}>;

/**
 * The desk's tab from `view` (Waiting when absent), with the rest of the search as that tab's
 * query, parsed as its own API parses it. Publishing takes only a type filter.
 */
function deskQuery(
  searchParams: WorkshopSearchParams,
): ReviewDeskQuery | null {
  const { view, ...rest } = searchParams;
  if (view === undefined) {
    const query = parseWorkshopReviewQueueQuery(rest);
    return query ? { view: 'waiting', query } : null;
  }
  if (view === 'decided') {
    const query = parseWorkshopReviewDecisionsQuery(rest);
    return query ? { view: 'decided', query } : null;
  }
  if (view === 'publishing' && Object.keys(rest).every((key) => key === 'packageType')) {
    const query = parseWorkshopReviewQueueQuery(rest);
    return query ? { view: 'publishing', packageType: query.data.packageType } : null;
  }
  return null;
}

export default function WorkshopReviewQueuePage({
  searchParams,
}: ReviewQueuePageProps) {
  return runPromise(Effect.gen(function* () {
    const desk = deskQuery((yield* portStep(() => searchParams)));
    if (!desk) notFound();
    return <QueueData desk={desk} />;
  }));
}
