import { describe, expect, it } from '@jest/globals';

import { formatAbsoluteTime, formatRelativeTime } from './format';

const NOW = new Date('2026-07-19T12:00:00.000Z');

describe('formatRelativeTime', () => {
  it('collapses sub-minute and future differences to 刚刚', () => {
    expect(formatRelativeTime('2026-07-19T11:59:30.000Z', NOW)).toBe('刚刚');
    expect(formatRelativeTime('2026-07-19T12:00:00.000Z', NOW)).toBe('刚刚');
    expect(formatRelativeTime('2026-07-19T12:05:00.000Z', NOW)).toBe('刚刚');
  });

  it('reports whole minutes below one hour', () => {
    expect(formatRelativeTime('2026-07-19T11:59:00.000Z', NOW)).toBe('1 分钟前');
    expect(formatRelativeTime('2026-07-19T11:41:00.000Z', NOW)).toBe('19 分钟前');
    expect(formatRelativeTime('2026-07-19T11:01:00.000Z', NOW)).toBe('59 分钟前');
  });

  it('reports whole hours below one day', () => {
    expect(formatRelativeTime('2026-07-19T11:00:00.000Z', NOW)).toBe('1 小时前');
    expect(formatRelativeTime('2026-07-19T01:00:00.000Z', NOW)).toBe('11 小时前');
    expect(formatRelativeTime('2026-07-18T13:00:00.000Z', NOW)).toBe('23 小时前');
  });

  it('reports whole days below one week', () => {
    expect(formatRelativeTime('2026-07-18T12:00:00.000Z', NOW)).toBe('1 天前');
    expect(formatRelativeTime('2026-07-13T12:00:00.000Z', NOW)).toBe('6 天前');
  });

  it('falls back to an absolute month-day label beyond one week', () => {
    const expected = (value: string) => {
      const date = new Date(value);
      return `${date.getMonth() + 1}月${date.getDate()}日`;
    };
    expect(formatRelativeTime('2026-07-12T12:00:00.000Z', NOW)).toBe(
      expected('2026-07-12T12:00:00.000Z'),
    );
    expect(formatRelativeTime('2025-12-31T16:00:00.000Z', NOW)).toBe(
      expected('2025-12-31T16:00:00.000Z'),
    );
  });
});

describe('formatAbsoluteTime', () => {
  it('formats a zh-CN medium date with a short time', () => {
    const markup = formatAbsoluteTime('2026-07-19T01:00:00.000Z');
    expect(markup).toContain('2026');
    expect(markup).toContain('7');
    expect(markup).toContain('19');
  });
});
