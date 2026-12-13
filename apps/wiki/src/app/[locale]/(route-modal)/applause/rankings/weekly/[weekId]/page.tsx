import { enumerateWeeklyBoardParams } from '@/features/rankings/rankings-board';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { rankingsPeriodMetadata, rankingsPeriodPage } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string; weekId: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, weekId } = yield* portStep(() => params);
    return rankingsPeriodMetadata('weekly', locale, weekId);
  }));
}

// Weekly boards are immutable once the week closes; the weekly cron keeps the
// latest week fresh at the boundary.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return enumerateWeeklyBoardParams(new Date()).map((weekId) => ({ weekId }));
}

export default function WeeklyRankingsBoardPage({
  params,
}: {
  params: Promise<{ weekId: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    return rankingsPeriodPage('weekly', (yield* portStep(() => params)).weekId);
  }));
}
