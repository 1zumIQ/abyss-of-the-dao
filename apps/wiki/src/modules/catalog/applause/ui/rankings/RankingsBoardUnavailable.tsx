import { CircleAlert } from 'lucide-react';

import { CatalogResultsState } from '@/shared/ui/CatalogResultsState';

export function RankingsBoardUnavailable({
  titleId,
  title,
}: {
  titleId: string;
  title: string;
}) {
  return (
    <CatalogResultsState
      as="section"
      className="c-rankings-board__unavailable c-state-view c-state-view--empty"
      role="status"
      ariaLive="polite"
      titleId={titleId}
      title={title}
      description="榜单数据暂不可用，请稍后再试。"
      icon={<CircleAlert />}
    />
  );
}
