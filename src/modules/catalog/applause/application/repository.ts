import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
} from '@/modules/catalog/applause/domain';

export type AppliedCounts = ApplauseIncrement & { counts: ApplauseCounts };

export type ApplauseWeeklyRankingPair = {
  current: Map<number, number>;
  /** Omitted when any historical field is invalid. */
  previous?: Map<number, number>;
};

export type ApplauseQuotaSnapshot = {
  appliedDelta: number;
  characters: Array<{
    characterId: number;
    appliedDelta: number;
  }>;
  redisNowMs: number;
  resetAtMs: number;
};

export type ApplauseApplyResult =
  | { kind: 'applied'; applied: AppliedCounts[]; quota: ApplauseQuotaSnapshot }
  | { kind: 'quota-rate-limited'; quota: ApplauseQuotaSnapshot }
  | { kind: 'source-rate-limited'; retryAfterMs: number }
  | { kind: 'global-rate-limited'; retryAfterMs: number };

export type ApplauseWriteContext = {
  sourceIdentifier: string;
  sourceUnknown: boolean;
  accountIdentifier: string;
};

export interface ApplauseRepository {
  readWeeklyRankings(
    characterIds: readonly number[],
    weekId: string,
  ): Promise<Map<number, number>>;
  readWeeklyRankingPair(
    characterIds: readonly number[],
    currentWeekId: string,
    previousWeekId: string,
  ): Promise<ApplauseWeeklyRankingPair>;
  readRankings(
    characterIds: readonly number[],
    periods: ApplausePeriods,
  ): Promise<Map<number, ApplauseCounts>>;
  readQuota(
    accountIdentifier: string,
    characterId?: number,
  ): Promise<ApplauseQuotaSnapshot>;
  apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult>;
}
