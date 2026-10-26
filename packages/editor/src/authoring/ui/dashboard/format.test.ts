import { describe, expect, it } from 'vitest';

import { formatAbsoluteTime, formatRelativeTime } from './format';

const NOW = new Date('2026-07-19T12:00:00.000Z');

describe('formatRelativeTime', () => {
  it("collapses sub-minute and future differences to just now", () => {
    expect(formatRelativeTime('2026-07-19T11:59:30.000Z', NOW)).toBe("Just now");
    expect(formatRelativeTime('2026-07-19T12:00:00.000Z', NOW)).toBe("Just now");
    expect(formatRelativeTime('2026-07-19T12:05:00.000Z', NOW)).toBe("Just now");
  });

  it('reports whole minutes below one hour', () => {
    expect(formatRelativeTime('2026-07-19T11:59:00.000Z', NOW)).toBe("1 minute ago");
    expect(formatRelativeTime('2026-07-19T11:41:00.000Z', NOW)).toBe("19 minutes ago");
    expect(formatRelativeTime('2026-07-19T11:01:00.000Z', NOW)).toBe("59 minutes ago");
    expect(formatRelativeTime('2026-07-19T11:59:00.000Z', NOW, 'zh')).toBe(
      new Intl.RelativeTimeFormat('zh-CN').format(-1, 'minute'),
    );
  });

  it('reports whole hours below one day', () => {
    expect(formatRelativeTime('2026-07-19T11:00:00.000Z', NOW)).toBe("1 hour ago");
    expect(formatRelativeTime('2026-07-19T01:00:00.000Z', NOW)).toBe("11 hours ago");
    expect(formatRelativeTime('2026-07-18T13:00:00.000Z', NOW)).toBe("23 hours ago");
  });

  it('reports whole days below one week', () => {
    expect(formatRelativeTime('2026-07-18T12:00:00.000Z', NOW)).toBe("1 day ago");
    expect(formatRelativeTime('2026-07-13T12:00:00.000Z', NOW)).toBe("6 days ago");
  });

  it('falls back to an absolute month-day label beyond one week', () => {
    const expected = (value: string) => {
      const date = new Date(value);
      return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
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
  it('formats an English medium date with a short time', () => {
    // The tooltip uses the reader's time zone, so choose a local calendar date
    // instead of assuming a UTC timestamp is July 19 on every test host.
    const markup = formatAbsoluteTime(new Date(2026, 6, 19, 1).toISOString());
    expect(markup).toContain('2026');
    expect(markup).toContain('Jul');
    expect(markup).toContain('19');
  });
});
