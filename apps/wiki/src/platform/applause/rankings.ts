import 'server-only';

import type { ApplauseBoardPeriodKind } from '@daoyuan/applause/application';
import { wikiCatalog } from '@/platform/catalog';
import { createBoardPresentation } from '@/features/rankings/rankings-board-presentation';
import { tryResolveRankingsBoard } from '@/features/rankings/rankings-board';
import { getApplauseRankingServices } from './runtime';

/** A rankings board read from Wiki's Applause store; failures leave the page without a board. */
export function tryResolveWikiRankingsBoard(kind: ApplauseBoardPeriodKind, periodId: string) {
  return tryResolveRankingsBoard(
    kind,
    periodId,
    getApplauseRankingServices,
  );
}

/** Board presentation with portraits and affiliations from the Wiki catalog. */
export const { tryResolveBoardPresentation: tryResolveWikiBoardPresentation } = createBoardPresentation(wikiCatalog);
