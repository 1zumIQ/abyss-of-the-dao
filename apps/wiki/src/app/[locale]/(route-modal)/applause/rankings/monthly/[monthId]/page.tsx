import { enumerateMonthlyBoardParams } from '@/features/rankings/rankings-board';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { rankingsPeriodMetadata, rankingsPeriodPage } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string; monthId: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, monthId } = yield* portStep(() => params);
    return rankingsPeriodMetadata('monthly', locale, monthId);
  }));
}

// Closed months are immutable; the weekly cron cascades invalidation to this
// layout subtree so the newest closed month regenerates right after the
// boundary. Like every catalog page, it is otherwise stored for a year.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return enumerateMonthlyBoardParams(new Date()).map((monthId) => ({ monthId }));
}

export default function MonthlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ monthId: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    return rankingsPeriodPage('monthly', (yield* portStep(() => params)).monthId);
  }));
}
