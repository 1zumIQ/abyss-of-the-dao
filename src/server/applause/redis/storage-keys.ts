import type { ApplausePeriods } from '../../../applause/contracts';
import type { ApplauseEnvironment } from '../config';

export type ApplauseStorageKeyspace = {
  counts: string;
  sourceLimit(sourceIdentifier: string): string;
  accountDayLimit(accountIdentifier: string): string;
};

export const APPLAUSE_GLOBAL_LIMIT_FIELDS = Object.freeze({
  bucket: '_:rl:global:v1:bucket',
  writes: '_:rl:global:v1:writes',
  deltas: '_:rl:global:v1:deltas',
});

export function createApplauseStorageKeyspace(
  environment: ApplauseEnvironment,
  root = 'applause:v2',
): ApplauseStorageKeyspace {
  const namespace = `${root}:${environment}`;
  return Object.freeze({
    counts: `${namespace}:counts`,
    sourceLimit: (sourceIdentifier: string) => `${namespace}:rl:source:${sourceIdentifier}`,
    accountDayLimit: (accountIdentifier: string) => (
      `${namespace}:rl:account-day:v1:${accountIdentifier}`
    ),
  });
}

export function getApplauseCountsKey(environment: ApplauseEnvironment): string {
  return createApplauseStorageKeyspace(environment).counts;
}

export function getApplauseTotalField(characterId: number): string {
  return `t:${characterId}`;
}

export function getApplauseWeekField(characterId: number, weekId: string): string {
  return `w:${weekId}:${characterId}`;
}

export function getApplauseCountFields(
  characterId: number,
  periods: ApplausePeriods,
): [string, string, string, string, string] {
  return [
    `d:${periods.day}:${characterId}`,
    getApplauseWeekField(characterId, periods.week),
    `m:${periods.month}:${characterId}`,
    `y:${periods.year}:${characterId}`,
    getApplauseTotalField(characterId),
  ];
}

export function getApplauseWriteKeys(
  environment: ApplauseEnvironment,
  sourceIdentifier: string,
  accountIdentifier: string,
): [string, string, string] {
  return getApplauseWriteKeysFor(
    createApplauseStorageKeyspace(environment),
    sourceIdentifier,
    accountIdentifier,
  );
}

export function getApplauseWriteKeysFor(
  keyspace: ApplauseStorageKeyspace,
  sourceIdentifier: string,
  accountIdentifier: string,
): [string, string, string] {
  return [
    keyspace.counts,
    keyspace.sourceLimit(sourceIdentifier),
    keyspace.accountDayLimit(accountIdentifier),
  ];
}

export function getApplauseQuotaKeyFor(
  keyspace: ApplauseStorageKeyspace,
  accountIdentifier: string,
): string {
  return keyspace.accountDayLimit(accountIdentifier);
}
