const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/**
 * zh-CN relative time for dashboard rows: 刚刚 / N 分钟前 / N 小时前 / N 天前,
 * falling back to an absolute M月d日 once the change is older than a week.
 * Future timestamps (clock skew) collapse to 刚刚.
 */
export function formatRelativeTime(value: string, now: Date = new Date()): string {
  const then = new Date(value).getTime();
  const diff = now.getTime() - then;
  if (diff < MINUTE_MS) return '刚刚';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`;
  if (diff < WEEK_MS) return `${Math.floor(diff / DAY_MS)} 天前`;
  const date = new Date(then);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** Absolute timestamp for `title` tooltips, in the reader's locale. */
export function formatAbsoluteTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
