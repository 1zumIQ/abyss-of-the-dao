import 'server-only';

import type { ApplausePeriodKey, ApplausePeriods, ApplauseRankingDimension } from '@daoyuan/applause/domain';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';

export type ApplauseStorageKeyspace = {
  counts: string;
  accountDayLimit(accountIdentifier: string): string;
};

export function createApplauseStorageKeyspace(
  environment: ApplauseEnvironment,
  root = 'applause:v2',
): ApplauseStorageKeyspace {
  const namespace = `${root}:${environment}`;
  return Object.freeze({
    counts: `${namespace}:counts`,
    accountDayLimit: (accountIdentifier: string) => (
      `${namespace}:rl:account-day:v1:${accountIdentifier}`
    ),
  });
}

export function getApplausePeriodField(characterId: number, period: ApplausePeriodKey, id: string): string {
  return `${period[0]}:${id}:${characterId}`;
}

/** The counts-hash field of each dimension, in the order the write script stores them. */
export function getApplauseCountFields(
  characterId: number,
  periods: ApplausePeriods,
): Readonly<Record<ApplauseRankingDimension, string>> {
  return {
    day: getApplausePeriodField(characterId, 'day', periods.day),
    week: getApplausePeriodField(characterId, 'week', periods.week),
    month: getApplausePeriodField(characterId, 'month', periods.month),
    year: getApplausePeriodField(characterId, 'year', periods.year),
    total: `t:${characterId}`,
  };
}
