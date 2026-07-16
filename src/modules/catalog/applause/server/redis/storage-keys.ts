import 'server-only';

import type { ApplausePeriods } from '@/modules/catalog/applause/domain';
import type { ApplauseEnvironment } from '../config';

export { APPLAUSE_GLOBAL_LIMIT_FIELDS } from './scripts/contracts';

export type ApplauseStorageKeyspace = {
  counts: string;
  sourceLimit(sourceIdentifier: string): string;
  accountDayLimit(accountIdentifier: string): string;
  accountCharacterDayLimit(accountIdentifier: string): string;
};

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
    accountCharacterDayLimit: (accountIdentifier: string) => (
      `${namespace}:rl:account-character-day:v1:${accountIdentifier}`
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
): [string, string, string, string] {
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
): [string, string, string, string] {
  return [
    keyspace.counts,
    keyspace.sourceLimit(sourceIdentifier),
    keyspace.accountDayLimit(accountIdentifier),
    keyspace.accountCharacterDayLimit(accountIdentifier),
  ];
}

export function getApplauseQuotaKeysFor(
  keyspace: ApplauseStorageKeyspace,
  accountIdentifier: string,
): [string, string] {
  return [
    keyspace.accountDayLimit(accountIdentifier),
    keyspace.accountCharacterDayLimit(accountIdentifier),
  ];
}
