import 'server-only';

import type { ApplausePeriods } from '@daoyuan/applause/domain';
import type { ApplauseEnvironment, ApplauseRankingPeriod } from '@daoyuan/applause/application';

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

function getApplauseTotalField(characterId: number): string {
  return `t:${characterId}`;
}

export function getApplausePeriodField(characterId: number, period: ApplauseRankingPeriod, id: string): string {
  return `${period[0]}:${id}:${characterId}`;
}

export function getApplauseCountFields(
  characterId: number,
  periods: ApplausePeriods,
): [string, string, string, string, string] {
  return [
    `d:${periods.day}:${characterId}`,
    getApplausePeriodField(characterId, 'week', periods.week),
    getApplausePeriodField(characterId, 'month', periods.month),
    getApplausePeriodField(characterId, 'year', periods.year),
    getApplauseTotalField(characterId),
  ];
}
