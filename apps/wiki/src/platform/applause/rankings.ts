import 'server-only';

import type { ApplauseBoardPeriodKind } from '@/features/rankings/rankings-presentation';
import { wikiCatalog } from '@/platform/catalog';
import { createBoardPresentation } from '@/features/rankings/rankings-board-presentation';
import { tryResolveRankingsBoard } from '@/features/rankings/rankings-board';
import { getApplauseRankingServices } from './runtime';

/**
 * A rankings board read from Wiki's Applause store; failures leave the page without a board.
 * `now` is the wall clock that decides which weeks are closed; tests pass a fixed one.
 */
export function tryResolveWikiRankingsBoard(
  kind: ApplauseBoardPeriodKind,
  periodId: string,
  now?: () => Date,
) {
  return tryResolveRankingsBoard(
    kind,
    periodId,
    getApplauseRankingServices,
    now,
  );
}

/** Board presentation with portraits and affiliations from the Wiki catalog. */
export const { tryResolveBoardPresentation: tryResolveWikiBoardPresentation } = createBoardPresentation(wikiCatalog);
