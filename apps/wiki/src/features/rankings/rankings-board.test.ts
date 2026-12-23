/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { APPLAUSE_SCHEMA_VERSION } from '@daoyuan/applause/protocol';
import type { ApplauseRepository } from '@daoyuan/applause/application';
import {
  enumerateMonthlyBoardParams,
  enumerateWeeklyBoardParams,
  enumerateYearlyBoardParams,
  isBoardPeriodId,
  resolveWeeklyRankingsBoard,
  tryResolveRankingsBoard,
} from "./rankings-board";

vi.mock('next/cache', () => import('vinext/shims/cache'));

const NOW = new Date('2026-08-07T12:00:00.000Z');

describe('rankings board period enumeration', () => {
  it('enumerates closed weeks from the fixed origin week through the previous week', () => {
    const weekIds = enumerateWeeklyBoardParams(NOW);
    expect(weekIds[0]).toBe('2026-W27');
    expect(weekIds.at(-1)).toBe('2026-W31');
    expect(weekIds).toHaveLength(5);
  });

  it('enumerates closed months from the origin month through the previous month', () => {
    expect(enumerateMonthlyBoardParams(NOW)).toEqual(['2026-07']);
  });

  it('enumerates years from the origin year through the current year', () => {
    expect(enumerateYearlyBoardParams(NOW)).toEqual(['2026']);
  });

  it('accepts only ids of real calendar periods', () => {
    expect(isBoardPeriodId('weekly', '2026-W31')).toBe(true);
    expect(isBoardPeriodId('weekly', '2026-W1')).toBe(false);
    expect(isBoardPeriodId('weekly', '2026-07')).toBe(false);
    expect(isBoardPeriodId('monthly', '2026-07')).toBe(true);
    expect(isBoardPeriodId('monthly', '2026-W31')).toBe(false);
    expect(isBoardPeriodId('yearly', '2026')).toBe(true);
    expect(isBoardPeriodId('yearly', '26')).toBe(false);
    expect(isBoardPeriodId('weekly', '2026-W54')).toBe(false);
    expect(isBoardPeriodId('monthly', '2026-13')).toBe(false);
  });
});

describe('rankings board resolvers', () => {
  it('sorts the weekly board by count desc with character id tie-break', async () => {
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const third = ACTIVE_APPLAUSE_CHARACTERS[2];
    const rankingSnapshots = {
      readWeekly: vi.fn(async () => ({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: NOW.toISOString(),
        timezone: 'Asia/Shanghai' as const,
        periods: { week: '2026-W31' },
        characters: [
          { characterId: second.characterId, week: 5 },
          { characterId: first.characterId, week: 5 },
          { characterId: third.characterId, week: 9 },
        ],
      })),
    };

    const board = await resolveWeeklyRankingsBoard('2026-W31', rankingSnapshots);

    expect(rankingSnapshots.readWeekly).toHaveBeenCalledWith(expect.any(Date), '2026-W31');
    expect(board.period).toBe('weekly');
    expect(board.periodId).toBe('2026-W31');
    expect(board.entries.slice(0, 3).map(({ characterId, name, count }) => ({
      characterId,
      name,
      count,
    }))).toEqual([
      { characterId: third.characterId, name: third.name, count: 9 },
      { characterId: first.characterId, name: first.name, count: 5 },
      { characterId: second.characterId, name: second.name, count: 5 },
    ]);
    expect(board.entries).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
  });

  it.each([
    ['monthly', '2026-07', 'month'],
    ['yearly', '2026', 'year'],
  ] as const)('reads only the %s board period', async (kind, periodId, period) => {
    const repository = {
      readPeriodRankings: vi.fn<ApplauseRepository['readPeriodRankings']>(
        async (ids) => new Map([[ids[0], 4]]),
      ),
    };
    const rankingSnapshots = { readWeekly: vi.fn() };

    const board = await tryResolveRankingsBoard(kind, periodId, () => ({ repository, rankingSnapshots }));

    expect(repository.readPeriodRankings).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId), period, periodId,
    );
    expect(rankingSnapshots.readWeekly).not.toHaveBeenCalled();
    expect(board?.entries[0].count).toBe(4);
  });

  it('leaves the board out when its read fails: a warning for an outage, an error for a bug', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const weekly = (readWeekly: () => Promise<never>) => tryResolveRankingsBoard('weekly', '2026-W31', () => ({
      repository: { readPeriodRankings: async () => new Map() },
      rankingSnapshots: { readWeekly },
    }));

    await expect(tryResolveRankingsBoard('weekly', '2026-W31', () => {
      throw new Error('Applause runtime is not configured');
    })).resolves.toBeUndefined();
    await expect(weekly(async () => { throw new Error('Redis unavailable'); })).resolves.toBeUndefined();
    expect(warnings).toHaveBeenCalledOnce();
    expect(errors).not.toHaveBeenCalled();

    await expect(weekly(async () => ({}) as never)).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalledOnce();
  });
});
