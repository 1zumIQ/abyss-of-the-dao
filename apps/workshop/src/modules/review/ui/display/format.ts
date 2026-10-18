const workshopDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});

export function formatWorkshopDate(value: string): string {
  return workshopDateFormatter.format(new Date(value));
}

export function formatStructuredValue(value: unknown): string {
  const serialized = JSON.stringify(value, null, 2);
  return serialized ?? String(value);
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/**
 * 队列行用的相对时间:刚刚 / N 分钟前 / N 小时前 / N 天前,
 * 超过一周回落到绝对日期。未来时间(时钟偏差)归为刚刚。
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

/** 绝对时间,用于相对时间的 title 悬浮提示。 */
export function formatAbsoluteTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
