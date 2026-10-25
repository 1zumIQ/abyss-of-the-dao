'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { CatalogResultsState } from '@daoyuan/wiki-ui/shell/CatalogResultsState';

export function RankingsBoardUnavailable({
  titleId,
  title,
}: {
  titleId: string;
  title: ReactNode;
}) {
  const t = useTranslations(messages);
  return (
    <CatalogResultsState
      as="section"
      className="c-rankings-board__unavailable c-state-view c-state-view--empty"
      role="status"
      ariaLive="polite"
      titleId={titleId}
      title={title}
      description={t('rankingsDataUnavailable')}
      icon={<CircleAlert />}
    />
  );
}
