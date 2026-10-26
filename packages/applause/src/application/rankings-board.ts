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

/** Latest reachable period id per board kind (`yearly` may be the open year). */
export type ApplauseBoardLatestPeriods = Partial<Record<ApplauseBoardPeriodKind, string>>;

/** Full enumerated period ids per board kind, ascending chronological order. */
export type ApplauseBoardPeriodArchive = Readonly<Record<ApplauseBoardPeriodKind, readonly string[]>>;
