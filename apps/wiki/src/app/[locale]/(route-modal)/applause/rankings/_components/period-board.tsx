import { Suspense, type ReactNode } from 'react';
import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import {
  enumerateMonthlyBoardParams,
  enumerateWeeklyBoardParams,
  enumerateYearlyBoardParams,
  isBoardPeriodId,
} from '@/features/rankings/rankings-board';
import { type ApplauseBoardPeriodKind } from '@daoyuan/applause/application';
import { tryResolveWikiBoardPresentation, tryResolveWikiRankingsBoard } from '@/platform/applause';
import { RankingsBoard } from '@/features/rankings/RankingsBoard';
import { RankingsBoardChrome } from '@/features/rankings/RankingsBoardChrome';
import { RankingsBoardLoading } from '@/features/rankings/RankingsBoardLoading';
import { RankingsBoardShell } from '@/features/rankings/RankingsBoardShell';
import { RankingsBoardUnavailable } from '@/features/rankings/RankingsBoardUnavailable';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function rankingsPeriodMetadata(
  kind: ApplauseBoardPeriodKind,
  rawLocale: string,
  periodId: string,
): Metadata {
  const locale = parseLocale(rawLocale);
  if (!locale || !isBoardPeriodId(kind, periodId)) return {};

  return {
    title: formatWikiTitle(translate(messages, locale, `${kind}PopularityRankings`)),
    description: translate(messages, locale, `${kind}PopularityHistory`),
    ...localizedPageMetadata(`/applause/rankings/${kind}/${periodId}`, locale),
  };
}

/**
 * The route header, shell and board chrome of every rankings page, rendered
 * by the page itself. A rankings board is the background of its character
 * modals, and the `/modal/**` transport keeps a background's page leaf only:
 * a rankings layout or `loading.tsx` is dropped when a modal route commits,
 * taking the header, the shell and the board with it. The page names its own
 * period to the chrome, which a URL that names a modal's target cannot.
 */
export function RankingsRouteFrame({
  period,
  children,
}: {
  /** The board the page shows; none on the landing page. */
  period?: Readonly<{ kind: ApplauseBoardPeriodKind; periodId: string }>;
  children: ReactNode;
}) {
  const now = new Date();
  const weeks = enumerateWeeklyBoardParams(now);
  const months = enumerateMonthlyBoardParams(now);
  const years = enumerateYearlyBoardParams(now);

  return (
    <WikiRouteHeader version={DEFAULT_VERSION_KEY} section="rankings">
      <RankingsBoardShell>
        <RankingsBoardChrome
          period={period}
          latest={{
            ...(weeks.length > 0 ? { weekly: weeks[weeks.length - 1] } : {}),
            ...(months.length > 0 ? { monthly: months[months.length - 1] } : {}),
            ...(years.length > 0 ? { yearly: years[years.length - 1] } : {}),
          }}
          periods={{ weekly: weeks, monthly: months, yearly: years }}
        />
        {children}
      </RankingsBoardShell>
    </WikiRouteHeader>
  );
}

/** One period's board body, or its unavailable state. */
export function RankingsPeriodBoard({ kind, periodId }: { kind: ApplauseBoardPeriodKind; periodId: string }) {
  return runPromise(Effect.gen(function* () {
    const board = yield* portStep(() => tryResolveWikiRankingsBoard(kind, periodId));
    const presentation = board ? (yield* portStep(() => tryResolveWikiBoardPresentation(board))) : undefined;

    if (!presentation) {
      return (
        <RankingsBoardUnavailable
          titleId={`rankings-${kind}-unavailable`}
          title={<LocalizedMessage message={selectMessage(messages, `${kind}RankingsPeriod`)} params={{ p0: periodId }} />}
        />
      );
    }
    return <RankingsBoard entries={presentation.entries} />;
  }));
}

/**
 * A period's page: the frame at once, and the board body behind the page's
 * own loading boundary, so the chrome never suspends or shows a skeleton.
 */
export function rankingsPeriodPage(kind: ApplauseBoardPeriodKind, periodId: string) {
  if (!isBoardPeriodId(kind, periodId)) notFound();

  return (
    <RankingsRouteFrame period={{ kind, periodId }}>
      <Suspense key={`${kind}:${periodId}`} fallback={<><AppEntranceHold /><RankingsBoardLoading /></>}>
        <RankingsPeriodBoard kind={kind} periodId={periodId} />
      </Suspense>
    </RankingsRouteFrame>
  );
}
