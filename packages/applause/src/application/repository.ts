import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
  ApplausePeriodKey,
} from '@daoyuan/applause/domain';

type AppliedCounts = ApplauseIncrement & { counts: ApplauseCounts };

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
  | { kind: 'global-rate-limited'; retryAfterMs: number };

export type ApplauseRankingPeriod = Exclude<ApplausePeriodKey, 'day'>;

export interface ApplauseRepository {
  readPeriodRankings(
    characterIds: readonly number[],
    period: ApplauseRankingPeriod,
    periodId: string,
  ): Promise<Map<number, number>>;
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
    accountIdentifier: string,
  ): Promise<ApplauseApplyResult>;
}
