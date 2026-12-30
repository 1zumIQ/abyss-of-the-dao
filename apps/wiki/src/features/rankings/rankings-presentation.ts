import type { ImageSource } from '@daoyuan/ui/image';
import type { Route } from 'next';

/** The places a board shows as its podium; the list below it holds the rest. */
export const PODIUM_SIZE = 3;

export type ApplauseBoardPeriodKind = 'weekly' | 'monthly' | 'yearly';

/** Every period id with a board, in ascending order; the last of each kind is the latest. */
export type ApplauseBoardPeriodArchive = Readonly<Record<ApplauseBoardPeriodKind, readonly string[]>>;

/** One period's counts of every active character, highest first. */
export type ApplauseRankingsBoardData = Readonly<{
  period: ApplauseBoardPeriodKind;
  periodId: string;
  entries: ReadonlyArray<Readonly<{ characterId: number; name: string; count: number }>>;
}>;

export function rankingsBoardPath(kind: ApplauseBoardPeriodKind, periodId: string): Route {
  return `/applause/rankings/${kind}/${periodId}` as Route;
}

/**
 * View-ready board entry: ranked (count>0 only, ordinal rank), enriched with
 * catalog portrait/affiliation and a character page link. Shared by
 * the server presentation builder and the server-safe `ui/rankings` components.
 */
export type RankingsBoardPresentationEntry = ApplauseRankingsBoardData['entries'][number] & {
  rank: number;
  formattedCount: string;
  href: string;
  portrait?: ImageSource;
  /** Only present when the board artwork differs from the character's default. */
  detailPortrait?: ImageSource;
  affiliation?: string;
};
