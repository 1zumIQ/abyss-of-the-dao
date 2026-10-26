/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import type { ApplauseRepository } from '@daoyuan/applause/application';
import {
  enumerateMonthlyBoardParams,
  enumerateWeeklyBoardParams,
  enumerateYearlyBoardParams,
  isBoardPeriodId,
  monthIdFor,
  resolveMonthlyRankingsBoard,
  resolveWeeklyRankingsBoard,
  resolveYearlyRankingsBoard,
  tryResolveRankingsBoard,
} from "./rankings-board";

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

  it('accepts only well-formed period ids', () => {
    expect(isBoardPeriodId('weekly', '2026-W31')).toBe(true);
    expect(isBoardPeriodId('weekly', '2026-W1')).toBe(false);
    expect(isBoardPeriodId('weekly', '2026-07')).toBe(false);
    expect(isBoardPeriodId('monthly', '2026-07')).toBe(true);
    expect(isBoardPeriodId('monthly', '2026-W31')).toBe(false);
    expect(isBoardPeriodId('yearly', '2026')).toBe(true);
    expect(isBoardPeriodId('yearly', '26')).toBe(false);
  });

  it('formats month ids with zero padding', () => {
    expect(monthIdFor(2026, 7)).toBe('2026-07');
    expect(monthIdFor(2026, 12)).toBe('2026-12');
  });
});

describe('rankings board resolvers', () => {
  it('sorts the weekly board by count desc with character id tie-break', async () => {
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const third = ACTIVE_APPLAUSE_CHARACTERS[2];
    const repository = {
      readWeeklyRankings: vi.fn(async () => new Map([
        [second.characterId, 5],
        [first.characterId, 5],
        [third.characterId, 9],
      ])),
    };

    const board = await resolveWeeklyRankingsBoard('2026-W31', repository);

    expect(repository.readWeeklyRankings).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
      '2026-W31',
    );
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

  it('reads month boards with placeholder day and week fields and the month dimension', async () => {
    const repository = {
      readRankings: vi.fn<ApplauseRepository['readRankings']>(async () => new Map(
        ACTIVE_APPLAUSE_CHARACTERS.map((character) => [character.characterId, {
          day: 0,
          week: 0,
          month: 4,
          year: 0,
          total: 4,
        }]),
      )),
    };

    const board = await resolveMonthlyRankingsBoard('2026-07', repository);

    const periods = repository.readRankings.mock.calls[0]?.[1];
    expect(periods).toMatchObject({ day: '2026-07-01', month: '2026-07', year: '2026' });
    expect(periods.week).toBe(getBeijingPeriods(new Date('2026-07-01T00:00:00.000Z')).week);
    expect(board.entries[0].count).toBe(4);
  });

  it('reads year boards with placeholder periods and the year dimension', async () => {
    const repository = {
      readRankings: vi.fn<ApplauseRepository['readRankings']>(async () => new Map(
        ACTIVE_APPLAUSE_CHARACTERS.map((character) => [character.characterId, {
          day: 0,
          week: 0,
          month: 0,
          year: 12,
          total: 12,
        }]),
      )),
    };

    const board = await resolveYearlyRankingsBoard('2026', repository);

    expect(repository.readRankings.mock.calls[0][1]).toMatchObject({
      day: '2026-01-01',
      month: '2026-01',
      year: '2026',
    });
    expect(board.entries[0].count).toBe(12);
  });

  it('resolves runtime or repository failures to undefined instead of throwing', async () => {
    await expect(tryResolveRankingsBoard('weekly', '2026-W31', () => {
      throw new Error('Applause runtime is not configured');
    })).resolves.toBeUndefined();
    await expect(tryResolveRankingsBoard('weekly', '2026-W31', () => ({
      readWeeklyRankings: async () => { throw new Error('Redis unavailable'); },
      readRankings: async () => new Map(),
    }))).resolves.toBeUndefined();
  });
});
