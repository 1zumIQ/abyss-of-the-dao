import { enumerateWeeklyBoardParams } from '@/features/rankings/rankings-board';

import { rankingsPeriodBoard, rankingsPeriodMetadata } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return rankingsPeriodMetadata('weekly', params);
}

// Weekly boards are immutable once the week closes; the weekly cron and this
// stale-while-revalidate window keep the latest week fresh at the boundary.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateWeeklyBoardParams(new Date()).map((weekId) => ({ weekId }));
}

export default async function WeeklyRankingsBoardPage({
  params,
}: {
  params: Promise<{ weekId: string }>;
}) {
  return rankingsPeriodBoard('weekly', (await params).weekId);
}
