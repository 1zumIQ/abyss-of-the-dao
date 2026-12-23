import { APPLAUSE_PERIOD_KEYS, type ApplausePeriodKey, type ApplausePeriods } from './contracts';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function shiftedUtcParts(timestampMs: number) {
  const shifted = new Date(timestampMs + BEIJING_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function isoWeekForCalendarDate(year: number, month: number, day: number): { weekYear: number; week: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek);
  const weekYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(weekYear, 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / DAY_MS) + 1) / 7);
  return { weekYear, week };
}

/** The period ID of a calendar month, numbered from 1. */
export function getApplauseMonthId(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

export function getBeijingPeriods(date: Date): ApplausePeriods {
  const timestampMs = date.getTime();
  if (!Number.isFinite(timestampMs)) {
    throw new Error('Invalid applause period date');
  }
  const { year, month, day } = shiftedUtcParts(timestampMs);
  const { weekYear, week } = isoWeekForCalendarDate(year, month, day);
  return {
    day: `${year}-${pad2(month)}-${pad2(day)}`,
    week: `${weekYear}-W${pad2(week)}`,
    month: getApplauseMonthId(year, month),
    year: String(year),
  };
}

/** Returns the ISO week immediately preceding the Beijing-local week containing `date`. */
export function getPreviousBeijingWeekId(date: Date): string {
  const timestampMs = date.getTime();
  if (!Number.isFinite(timestampMs)) {
    throw new Error('Invalid applause period date');
  }
  return getBeijingPeriods(new Date(timestampMs - 7 * DAY_MS)).week;
}

function parseDateParts(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) return null;
  return { year, month, day };
}

function isoWeekOneMonday(weekYear: number): number {
  const jan4 = new Date(Date.UTC(weekYear, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  return Date.UTC(weekYear, 0, 4 - dayOfWeek + 1);
}

function weeksInIsoYear(year: number): number {
  return Math.round((isoWeekOneMonday(year + 1) - isoWeekOneMonday(year)) / (7 * DAY_MS));
}

export function getApplausePeriodEndMs(period: ApplausePeriodKey, id: string): number | null {
  if (period === 'day') {
    const parts = parseDateParts(id);
    if (!parts) return null;
    return Date.UTC(parts.year, parts.month - 1, parts.day + 1) - BEIJING_OFFSET_MS;
  }

  if (period === 'week') {
    const match = /^(\d{4})-W(\d{2})$/.exec(id);
    if (!match) return null;
    const weekYear = Number(match[1]);
    const week = Number(match[2]);
    if (week < 1 || week > weeksInIsoYear(weekYear)) return null;
    return isoWeekOneMonday(weekYear) + week * 7 * DAY_MS - BEIJING_OFFSET_MS;
  }

  if (period === 'month') {
    const match = /^(\d{4})-(\d{2})$/.exec(id);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return Date.UTC(year, month, 1) - BEIJING_OFFSET_MS;
  }

  const match = /^(\d{4})$/.exec(id);
  if (!match) return null;
  return Date.UTC(Number(match[1]) + 1, 0, 1) - BEIJING_OFFSET_MS;
}

/** The Monday an ISO week starts on, as a UTC-midnight calendar date; null for an invalid ID. */
export function getApplauseWeekMonday(id: string): Date | null {
  const endMs = getApplausePeriodEndMs('week', id);
  return endMs === null ? null : new Date(endMs + BEIJING_OFFSET_MS - 7 * DAY_MS);
}

export function applausePeriodsEqual(left: ApplausePeriods, right: ApplausePeriods): boolean {
  return APPLAUSE_PERIOD_KEYS.every((period) => left[period] === right[period]);
}

export function periodsMatchInstant(periods: ApplausePeriods, timestampMs: number): boolean {
  if (!Number.isFinite(timestampMs)) return false;
  return applausePeriodsEqual(periods, getBeijingPeriods(new Date(timestampMs)));
}
