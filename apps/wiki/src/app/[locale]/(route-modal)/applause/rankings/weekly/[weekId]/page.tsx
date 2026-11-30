import { enumerateWeeklyBoardParams } from '@/features/rankings/rankings-board';

import { rankingsPeriodMetadata, rankingsPeriodPage } from '../../_components/period-board';

export async function generateMetadata({ params }: { params: Promise<{ locale: string; weekId: string }> }) {
  const { locale, weekId } = await params;
  return rankingsPeriodMetadata('weekly', locale, weekId);
}

// Weekly boards are immutable once the week closes; the weekly cron keeps the
// latest week fresh at the boundary.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return enumerateWeeklyBoardParams(new Date()).map((weekId) => ({ weekId }));
}

export default async function WeeklyRankingsBoardPage({
  params,
}: {
  params: Promise<{ weekId: string }>;
}) {
  return rankingsPeriodPage('weekly', (await params).weekId);
}
