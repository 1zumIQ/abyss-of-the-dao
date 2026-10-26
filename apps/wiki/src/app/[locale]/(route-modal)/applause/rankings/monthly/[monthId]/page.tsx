import { enumerateMonthlyBoardParams } from '@/features/rankings/rankings-board';

import { rankingsPeriodBoard, rankingsPeriodMetadata } from '../../_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return rankingsPeriodMetadata('monthly', params);
}

// Closed months are immutable; the weekly cron cascades invalidation to this
// layout subtree so the newest closed month regenerates right after the
// boundary, and this window backstops the gap between month changes.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateMonthlyBoardParams(new Date()).map((monthId) => ({ monthId }));
}

export default async function MonthlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ monthId: string }>;
}) {
  return rankingsPeriodBoard('monthly', (await params).monthId);
}
