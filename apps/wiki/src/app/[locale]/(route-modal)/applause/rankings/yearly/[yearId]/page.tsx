import { enumerateYearlyBoardParams } from '@/features/rankings/rankings-board';

import { rankingsPeriodBoard, rankingsPeriodMetadata } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return rankingsPeriodMetadata('yearly', params);
}

// The yearly board is a year-to-date cumulative view while the year is open.
// The weekly cron revalidates this layout subtree, so the open year regenerates
// on the next visit after each Beijing week boundary; this window backstops
// the gap when the cron is unavailable.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateYearlyBoardParams(new Date()).map((yearId) => ({ yearId }));
}

export default async function YearlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ yearId: string }>;
}) {
  return rankingsPeriodBoard('yearly', (await params).yearId);
}
