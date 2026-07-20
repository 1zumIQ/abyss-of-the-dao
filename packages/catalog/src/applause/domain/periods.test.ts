import { describe, expect, it } from 'vitest';
import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  periodsMatchInstant,
} from './periods';

describe('applause Beijing periods', () => {
  it.each([
    ['2025-12-28T15:59:59.999Z', { day: '2025-12-28', week: '2025-W52', month: '2025-12', year: '2025' }],
    ['2025-12-28T16:00:00.000Z', { day: '2025-12-29', week: '2026-W01', month: '2025-12', year: '2025' }],
    ['2025-12-31T16:00:00.000Z', { day: '2026-01-01', week: '2026-W01', month: '2026-01', year: '2026' }],
    ['2026-07-10T12:00:00.000Z', { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' }],
  ])('derives %s in Asia/Shanghai', (timestamp, expected) => {
    expect(getBeijingPeriods(new Date(timestamp))).toEqual(expected);
    expect(periodsMatchInstant(expected, Date.parse(timestamp))).toBe(true);
  });

  it('returns exact UTC instants for Beijing boundaries', () => {
    expect(getApplausePeriodEndMs('day', '2026-07-10')).toBe(Date.parse('2026-07-10T16:00:00.000Z'));
    expect(getApplausePeriodEndMs('week', '2026-W28')).toBe(Date.parse('2026-07-12T16:00:00.000Z'));
    expect(getApplausePeriodEndMs('month', '2026-07')).toBe(Date.parse('2026-07-31T16:00:00.000Z'));
    expect(getApplausePeriodEndMs('year', '2026')).toBe(Date.parse('2026-12-31T16:00:00.000Z'));
  });

  it.each([
    ['2026-07-10T12:00:00.000Z', '2026-W27'],
    ['2025-12-28T16:00:00.000Z', '2025-W52'],
    ['2026-01-04T16:00:00.000Z', '2026-W01'],
  ])('derives the previous Beijing ISO week for %s', (timestamp, expected) => {
    expect(getPreviousBeijingWeekId(new Date(timestamp))).toBe(expected);
  });

  it('rejects impossible period ids', () => {
    expect(getApplausePeriodEndMs('day', '2026-02-30')).toBeNull();
    expect(getApplausePeriodEndMs('week', '2026-W54')).toBeNull();
    expect(getApplausePeriodEndMs('month', '2026-13')).toBeNull();
    expect(getApplausePeriodEndMs('year', '26')).toBeNull();
  });
});
