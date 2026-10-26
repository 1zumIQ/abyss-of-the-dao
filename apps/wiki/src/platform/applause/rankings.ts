import 'server-only';

import type { ApplauseBoardPeriodKind } from '@daoyuan/applause/application';
import { wikiCatalog } from '@/platform/catalog';
import { applauseCatalogRuntime } from './catalog-runtime';
import { createBoardPresentation } from '@/features/rankings/rankings-board-presentation';
import { tryResolveRankingsBoard } from '@/features/rankings/rankings-board';
import { getApplauseRuntimeServices } from './runtime';

/** A rankings board read from Wiki's Applause store; failures leave the page without a board. */
export function tryResolveWikiRankingsBoard(kind: ApplauseBoardPeriodKind, periodId: string) {
  return tryResolveRankingsBoard(
    kind,
    periodId,
    () => getApplauseRuntimeServices(applauseCatalogRuntime).repository,
  );
}

/** Board presentation with portraits and affiliations from the Wiki catalog. */
export const { tryResolveBoardPresentation: tryResolveWikiBoardPresentation } = createBoardPresentation(wikiCatalog);
