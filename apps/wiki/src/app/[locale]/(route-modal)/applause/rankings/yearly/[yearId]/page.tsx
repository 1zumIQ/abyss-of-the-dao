import { enumerateYearlyBoardParams } from '@/features/rankings/rankings-board';

import { rankingsPeriodMetadata, rankingsPeriodPage } from '../../_components/period-board';

export async function generateMetadata({ params }: { params: Promise<{ locale: string; yearId: string }> }) {
  const { locale, yearId } = await params;
  return rankingsPeriodMetadata('yearly', locale, yearId);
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

export default async function YearlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ yearId: string }>;
}) {
  return rankingsPeriodPage('yearly', (await params).yearId);
}
