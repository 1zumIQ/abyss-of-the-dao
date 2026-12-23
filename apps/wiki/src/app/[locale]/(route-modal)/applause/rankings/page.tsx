import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { formatWikiTitle } from '@/platform/publishing/metadata';
import { enumerateWeeklyBoardParams } from '@/features/rankings/rankings-board';
import { RankingsBoardUnavailable } from '@/features/rankings/RankingsBoardUnavailable';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { rankingsBoardPath } from '@/features/rankings/rankings-presentation';

import { RankingsRouteFrame } from './_components/period-board';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) return {};

    return {
      title: formatWikiTitle(translate(messages, locale, 'rankings')),
      description: translate(messages, locale, 'popularityRankingsHistory'),
    };
  }));
}

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

/** Rankings open the latest weekly period; in-page navigation selects other periods. */
export default function ApplauseRankingsLandingPage() {
  const weeks = enumerateWeeklyBoardParams(new Date());
  const latest = weeks.at(-1);
  if (latest) redirect(rankingsBoardPath('weekly', latest));

  return (
    <RankingsRouteFrame>
      <RankingsBoardUnavailable
        titleId="rankings-landing-unavailable"
        title={<LocalizedMessage message={selectMessage(messages, 'rankings')} />}
      />
    </RankingsRouteFrame>
  );
}
