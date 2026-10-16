import { messages } from '@/app/composition/route-messages';
import { DEFAULT_LOCALE, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import { enumerateWeeklyBoardParams } from '@/modules/catalog/applause/server';
import { RankingsBoardUnavailable } from '@/modules/catalog/applause/ui/rankings';

export const metadata: Metadata = {
  title: formatWikiTitle(translate(messages, DEFAULT_LOCALE, 'rankings')),
  description: translate(messages, DEFAULT_LOCALE, 'popularityRankingsHistory'),
};

export const dynamic = 'force-static';
export const revalidate = 604800;

/** Rankings open the latest weekly period; in-page navigation selects other periods. */
export default function ApplauseRankingsLandingPage() {
  const weeks = enumerateWeeklyBoardParams(new Date());
  const latest = weeks[weeks.length - 1];
  if (latest) redirect(`/applause/rankings/weekly/${latest}` as Route);

  return (
    <RankingsBoardUnavailable
      titleId="rankings-landing-unavailable"
      title={<LocalizedMessage message={selectMessage(messages, 'rankings')} />}
    />
  );
}
