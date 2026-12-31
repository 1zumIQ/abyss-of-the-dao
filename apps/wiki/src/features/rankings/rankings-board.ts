import 'server-only';

import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  getApplauseMonthId,
  type ApplausePeriodKey,
} from '@daoyuan/applause/domain';
import type { ApplauseRepository } from '@daoyuan/applause/application';
import type { ApplauseBoardPeriodKind, ApplauseRankingsBoardData } from '@/features/rankings/rankings-presentation';
import type { ApplauseRankingSnapshots } from '@daoyuan/applause/server/ranking-snapshots';
import { orReducedView } from '@/platform/applause/optional-read';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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

const BOARD_PERIODS = {
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
} as const satisfies Record<ApplauseBoardPeriodKind, ApplausePeriodKey>;

/** Whether the id names a real calendar period of the board's kind. */
export function isBoardPeriodId(kind: ApplauseBoardPeriodKind, value: string): boolean {
  return getApplausePeriodEndMs(BOARD_PERIODS[kind], value) !== null;
}

/**
 * Board reads are optional page content: any failure (missing runtime config
 * at prerender, Redis outage) resolves to `undefined` and the page renders a
 * skeleton instead of throwing.
 */
export function tryResolveRankingsBoard(
  kind: ApplauseBoardPeriodKind,
  periodId: string,
  openReads: () => {
    repository: Pick<ApplauseRepository, 'readPeriodRankings'>;
    rankingSnapshots: Pick<ApplauseRankingSnapshots, 'readWeekly'>;
  },
  now: () => Date = () => new Date(),
): Promise<ApplauseRankingsBoardData | undefined> {
  return runPromise(Effect.gen(function* () {
    // Opening reads the runtime configuration, which a prerender may lack.
    const { repository, rankingSnapshots } = yield* portStep(openReads);
    switch (kind) {
      case 'weekly':
        return yield* portStep(() => resolveWeeklyRankingsBoard(periodId, rankingSnapshots, now));
      case 'monthly':
      case 'yearly':
        return yield* resolvePeriodBoard(kind, periodId, repository);
    }
  }).pipe(orReducedView<ApplauseRankingsBoardData | undefined>('rankings_board', () => undefined)));
}

function projectEntries(counts: ReadonlyMap<number, number>): ApplauseRankingsBoardData['entries'] {
  return ACTIVE_APPLAUSE_CHARACTERS
    .map(({ characterId, name }) => ({ characterId, name, count: counts.get(characterId) ?? 0 }))
    .sort((left, right) => right.count - left.count || left.characterId - right.characterId);
}

export function resolveWeeklyRankingsBoard(
  weekId: string,
  rankingSnapshots: Pick<ApplauseRankingSnapshots, 'readWeekly'>,
  now: () => Date = () => new Date(),
): Promise<ApplauseRankingsBoardData> {
  return runPromise(Effect.gen(function* () {
    const snapshot = yield* portStep(() => rankingSnapshots.readWeekly(now(), weekId));
    const counts = new Map(snapshot.characters.map(({ characterId, week }) => [characterId, week]));
    return {
      period: 'weekly',
      periodId: weekId,
      entries: projectEntries(counts),
    };
  }));
}

const resolvePeriodBoard = Effect.fn('wiki.rankings.resolve-period-board')(function* (
  kind: 'monthly' | 'yearly',
  periodId: string,
  repository: Pick<ApplauseRepository, 'readPeriodRankings'>,
): Effect.fn.Return<ApplauseRankingsBoardData, unknown> {
  const counts = yield* portStep(() => repository.readPeriodRankings(
    ACTIVE_CHARACTER_IDS, BOARD_PERIODS[kind], periodId,
  ));
  return {
    period: kind,
    periodId,
    entries: projectEntries(counts),
  };
});

/** Closed week ids from the origin week through the week before the current one. */
export function enumerateWeeklyBoardParams(now: Date): string[] {
  const lastClosedWeekId = getPreviousBeijingWeekId(now);
  const weekIds: string[] = [];
  for (
    let at = new Date(Date.UTC(APPLAUSE_RANKINGS_HISTORY_ORIGIN.year, APPLAUSE_RANKINGS_HISTORY_ORIGIN.month - 1, 1));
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
    for (let month = from; month <= to; month += 1) monthIds.push(getApplauseMonthId(year, month));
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
