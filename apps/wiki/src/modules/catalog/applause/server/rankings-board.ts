import 'server-only';

import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  type ApplausePeriods,
} from '@daoyuan/catalog/applause/domain';
import { getApplauseRuntimeServices } from '@/modules/catalog/applause/server/runtime';
import { applauseCatalogRuntime } from '@/modules/catalog/applause/server/catalog-runtime';
import type {
  ApplauseBoardPeriodKind,
  ApplauseRepository,
  ApplauseRankingsBoardEntry,
  ApplauseRankingsBoardData,
} from '@/modules/catalog/applause/application';

export type {
  ApplauseBoardPeriodKind,
  ApplauseRankingsBoardEntry,
  ApplauseRankingsBoardData,
} from '@/modules/catalog/applause/application';

/**
 * Fixed first historical period. Weeks/months begin at 2026-07; the yearly
 * board starts at 2026 (year-to-date while the year is still open).
 */
const APPLAUSE_RANKINGS_HISTORY_ORIGIN = Object.freeze({
  year: 2026,
  month: 7,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_CHARACTER_IDS = Object.freeze(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);
const NAME_BY_CHARACTER_ID = new Map(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId, name }) => [characterId, name]),
);

const PERIOD_ID_PATTERNS: Record<ApplauseBoardPeriodKind, RegExp> = {
  weekly: /^\d{4}-W\d{2}$/,
  monthly: /^\d{4}-\d{2}$/,
  yearly: /^\d{4}$/,
};

export function isBoardPeriodId(kind: ApplauseBoardPeriodKind, value: string): boolean {
  return PERIOD_ID_PATTERNS[kind].test(value);
}

/**
 * Board reads are optional page content: any failure (missing runtime config
 * at prerender, Redis outage) resolves to `undefined` and the page renders a
 * skeleton instead of throwing.
 */
export async function tryResolveRankingsBoard(
  kind: ApplauseBoardPeriodKind,
  periodId: string,
): Promise<ApplauseRankingsBoardData | undefined> {
  try {
    const { repository } = getApplauseRuntimeServices(applauseCatalogRuntime);
    switch (kind) {
      case 'weekly':
        return await resolveWeeklyRankingsBoard(periodId, repository);
      case 'monthly':
        return await resolveMonthlyRankingsBoard(periodId, repository);
      case 'yearly':
        return await resolveYearlyRankingsBoard(periodId, repository);
    }
  } catch {
    return undefined;
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function monthIdFor(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

function sortByCountDesc(entries: ApplauseRankingsBoardEntry[]): ApplauseRankingsBoardEntry[] {
  return entries.sort((left, right) => {
    const countDelta = right.count - left.count;
    if (countDelta !== 0) return countDelta;
    return left.characterId - right.characterId;
  });
}

function projectEntries(
  countFor: (characterId: number) => number | undefined,
): ApplauseRankingsBoardEntry[] {
  return sortByCountDesc(ACTIVE_CHARACTER_IDS.map((characterId) => ({
    characterId,
    name: NAME_BY_CHARACTER_ID.get(characterId) ?? "Unknown character",
    count: countFor(characterId) ?? 0,
  })));
}

/**
 * Reads one closed week's counts for every active applause character and
 * sorts the board (count desc, character id asc). Closed weeks are immutable,
 * so the result is cacheable until re-render decides otherwise.
 */
export async function resolveWeeklyRankingsBoard(
  weekId: string,
  repository: Pick<ApplauseRepository, 'readWeeklyRankings'>,
): Promise<ApplauseRankingsBoardData> {
  const counts = await repository.readWeeklyRankings(ACTIVE_CHARACTER_IDS, weekId);
  return {
    period: 'weekly',
    periodId: weekId,
    generatedAt: new Date().toISOString(),
    entries: projectEntries((characterId) => counts.get(characterId)),
  };
}

/**
 * Reads one month's counts. The day/week fields of the persisted periods are
 * opaque placeholders: only the month dimension is consumed by the board.
 */
export async function resolveMonthlyRankingsBoard(
  monthId: string,
  repository: Pick<ApplauseRepository, 'readRankings'>,
): Promise<ApplauseRankingsBoardData> {
  const [year, month] = monthId.split('-');
  const periods: ApplausePeriods = {
    day: `${monthId}-01`,
    week: getBeijingPeriods(new Date(Date.UTC(Number(year), Number(month) - 1, 1))).week,
    month: monthId,
    year,
  };
  const counts = await repository.readRankings(ACTIVE_CHARACTER_IDS, periods);
  return {
    period: 'monthly',
    periodId: monthId,
    generatedAt: new Date().toISOString(),
    entries: projectEntries((characterId) => counts.get(characterId)?.month),
  };
}

/**
 * Reads one year's counts (year-to-date while the year is still open).
 */
export async function resolveYearlyRankingsBoard(
  yearId: string,
  repository: Pick<ApplauseRepository, 'readRankings'>,
): Promise<ApplauseRankingsBoardData> {
  const periods: ApplausePeriods = {
    day: `${yearId}-01-01`,
    week: getBeijingPeriods(new Date(Date.UTC(Number(yearId), 0, 1))).week,
    month: `${yearId}-01`,
    year: yearId,
  };
  const counts = await repository.readRankings(ACTIVE_CHARACTER_IDS, periods);
  return {
    period: 'yearly',
    periodId: yearId,
    generatedAt: new Date().toISOString(),
    entries: projectEntries((characterId) => counts.get(characterId)?.year),
  };
}

/** Closed week ids from the origin week through the week before the current one. */
export function enumerateWeeklyBoardParams(now: Date): string[] {
  const lastClosedWeekId = getPreviousBeijingWeekId(now);
  const weekIds: string[] = [];
  for (
    let at = new Date(Date.UTC(APPLAUSE_RANKINGS_HISTORY_ORIGIN.year, 6, 1));
    getBeijingPeriods(at).week <= lastClosedWeekId;
    at = new Date(at.getTime() + 7 * DAY_MS)
  ) {
    const weekId = getBeijingPeriods(at).week;
    if (weekIds[weekIds.length - 1] !== weekId) weekIds.push(weekId);
  }
  return weekIds;
}

/** Closed month ids from the origin month through the month before the current one. */
export function enumerateMonthlyBoardParams(now: Date): string[] {
  const periods = getBeijingPeriods(now);
  const currentYear = Number(periods.year);
  const currentMonth = Number(periods.month.slice(5));
  const monthIds: string[] = [];
  for (let year = APPLAUSE_RANKINGS_HISTORY_ORIGIN.year; year <= currentYear; year += 1) {
    const from = year === APPLAUSE_RANKINGS_HISTORY_ORIGIN.year
      ? APPLAUSE_RANKINGS_HISTORY_ORIGIN.month
      : 1;
    const to = year === currentYear ? currentMonth - 1 : 12;
    for (let month = from; month <= to; month += 1) monthIds.push(monthIdFor(year, month));
  }
  return monthIds;
}

/**
 * Year ids from the origin year through the current year. Closed years before
 * the origin do not exist; the current year renders as a year-to-date board.
 */
export function enumerateYearlyBoardParams(now: Date): string[] {
  const currentYear = Number(getBeijingPeriods(now).year);
  const yearIds: string[] = [];
  for (let year = APPLAUSE_RANKINGS_HISTORY_ORIGIN.year; year <= currentYear; year += 1) {
    yearIds.push(String(year));
  }
  return yearIds;
}
