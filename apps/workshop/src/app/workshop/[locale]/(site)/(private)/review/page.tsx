import { notFound } from 'next/navigation';

import {
  QueueData,
  type ReviewDeskQuery,
} from '@daoyuan/review/ui/data/QueueData';
import {
  parseWorkshopReviewDecisionsQuery,
  parseWorkshopReviewQueueQuery,
} from '@/app/workshop/api/review/_lib/query';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type ReviewQueuePageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function listQueryRequest(
  pathname: string,
  searchParams: Readonly<Record<string, string | string[] | undefined>>,
): Request {
  const query = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(searchParams)) {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      if (value !== undefined) query.append(key, value);
    }
  }
  return new Request(`http://workshop.internal${pathname}?${query.toString()}`);
}

/**
 * The desk's tab from `view` (Waiting when absent), with the rest of the search as that tab's
 * query, parsed as its own API parses it. Publishing takes only a type filter.
 */
function deskQuery(
  searchParams: Readonly<Record<string, string | string[] | undefined>>,
): ReviewDeskQuery | null {
  const { view, ...rest } = searchParams;
  if (view === undefined) {
    const query = parseWorkshopReviewQueueQuery(listQueryRequest('/workshop/api/review/submissions', rest));
    return query ? { view: 'waiting', query } : null;
  }
  if (view === 'decided') {
    const query = parseWorkshopReviewDecisionsQuery(listQueryRequest('/workshop/api/review/decisions', rest));
    return query ? { view: 'decided', query } : null;
  }
  if (view === 'publishing' && Object.keys(rest).every((key) => key === 'packageType')) {
    const query = parseWorkshopReviewQueueQuery(listQueryRequest('/workshop/api/review/submissions', rest));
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
