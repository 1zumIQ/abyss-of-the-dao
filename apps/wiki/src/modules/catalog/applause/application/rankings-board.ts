import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';

export type ApplauseBoardPeriodKind = 'weekly' | 'monthly' | 'yearly';

export type ApplauseRankingsBoardEntry = {
  characterId: number;
  name: string;
  count: number;
};

export type ApplauseRankingsBoardData = {
  period: ApplauseBoardPeriodKind;
  periodId: string;
  generatedAt: string;
  entries: ApplauseRankingsBoardEntry[];
};

/**
 * View-ready board entry: ranked (count>0 only, ordinal rank), enriched with
 * catalog portrait/affiliation and a character page link. Lives in
 * `application` because the server-safe `ui/rankings` components consume it.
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

/** Latest reachable period id per board kind (`yearly` may be the open year). */
export type ApplauseBoardLatestPeriods = Partial<Record<ApplauseBoardPeriodKind, string>>;

/** Full enumerated period ids per board kind, ascending chronological order. */
export type ApplauseBoardPeriodArchive = Readonly<Record<ApplauseBoardPeriodKind, readonly string[]>>;
