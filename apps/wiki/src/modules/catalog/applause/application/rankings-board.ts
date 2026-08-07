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
