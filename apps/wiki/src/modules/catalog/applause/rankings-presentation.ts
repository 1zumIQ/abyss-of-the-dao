import type { WikiPortraitSource } from '@daoyuan/catalog-data/domain/character';
import type { ApplauseBoardPeriodKind } from '@daoyuan/applause/application';

/**
 * View-ready board entry: ranked (count>0 only, ordinal rank), enriched with
 * catalog portrait/affiliation and a character page link. Shared by
 * the server presentation builder and the server-safe `ui/rankings` components.
 */
export type RankingsBoardPresentationEntry = {
  rank: number;
  characterId: number;
  name: string;
  count: number;
  formattedCount: string;
  href: string;
  portrait?: WikiPortraitSource;
  affiliation?: string;
};

export type RankingsBoardPresentation = {
  period: ApplauseBoardPeriodKind;
  periodId: string;
  entries: RankingsBoardPresentationEntry[];
};
