import { enumerateYearlyBoardParams } from '@/features/rankings/rankings-board';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { rankingsPeriodMetadata, rankingsPeriodPage } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string; yearId: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, yearId } = yield* portStep(() => params);
    return rankingsPeriodMetadata('yearly', locale, yearId);
  }));
}

// The yearly board is a year-to-date cumulative view while the year is open.
// The weekly cron revalidates this layout subtree, so the open year regenerates
// on the next visit after each Beijing week boundary; a failed cron run is
// reported, and the next week's run regenerates it.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return enumerateYearlyBoardParams(new Date()).map((yearId) => ({ yearId }));
}

export default function YearlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ yearId: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    return rankingsPeriodPage('yearly', (yield* portStep(() => params)).yearId);
  }));
}
