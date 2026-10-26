import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { formatWikiTitle } from '@/platform/publishing/metadata';
import { isBoardPeriodId } from '@/features/rankings/rankings-board';
import { type ApplauseBoardPeriodKind } from '@daoyuan/applause/application';
import {
  tryResolveWikiBoardPresentation,
  tryResolveWikiRankingsBoard,
} from '@/platform/applause';
import { RankingsBoard } from '@/features/rankings/RankingsBoard';
import { RankingsBoardUnavailable } from '@/features/rankings/RankingsBoardUnavailable';

export async function rankingsPeriodMetadata(
  kind: ApplauseBoardPeriodKind,
  params: Promise<{ locale: string }>,
): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};

  return {
    title: formatWikiTitle(translate(messages, locale, `${kind}PopularityRankings`)),
    description: translate(messages, locale, `${kind}PopularityHistory`),
  };
}

/** Resolves one period's board body; the persistent chrome lives in the rankings layout. */
export async function rankingsPeriodBoard(kind: ApplauseBoardPeriodKind, periodId: string) {
  if (!isBoardPeriodId(kind, periodId)) notFound();

  const board = await tryResolveWikiRankingsBoard(kind, periodId);
  const presentation = board ? await tryResolveWikiBoardPresentation(board) : undefined;

  if (!presentation) {
    return (
      <RankingsBoardUnavailable
        titleId={`rankings-${kind}-unavailable`}
        title={<LocalizedMessage message={selectMessage(messages, `${kind}RankingsPeriod`)} params={{ p0: periodId }} />}
      />
    );
  }
  return <RankingsBoard entries={presentation.entries} />;
}
