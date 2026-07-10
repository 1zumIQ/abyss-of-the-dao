import type { ApplausePeriods } from '../../applause/contracts';
import type { ApplauseEnvironment } from './config';

export function getApplauseCountsKey(environment: ApplauseEnvironment): string {
  return `applause:v2:${environment}:counts`;
}

export function getApplauseTotalField(characterId: number): string {
  return `t:${characterId}`;
}

export function getApplauseCountFields(
  characterId: number,
  periods: ApplausePeriods,
): [string, string, string, string, string] {
  return [
    `d:${periods.day}:${characterId}`,
    `w:${periods.week}:${characterId}`,
    `m:${periods.month}:${characterId}`,
    `y:${periods.year}:${characterId}`,
    getApplauseTotalField(characterId),
  ];
}

export function getApplauseWriteKeys(
  environment: ApplauseEnvironment,
  sourceIdentifier: string,
): [string, string, string] {
  return [
    getApplauseCountsKey(environment),
    `applause:v2:${environment}:rl:source:${sourceIdentifier}`,
    `applause:v2:${environment}:rl:global`,
  ];
}
