import { messages } from './publisher-messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

/** Administration times read in one zone, so every list and detail agrees on the day. */
function administrationDateFormat(
  locale: Locale,
  options: Pick<Intl.DateTimeFormatOptions, 'dateStyle' | 'timeStyle'>,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    ...options,
    timeZone: 'Asia/Shanghai',
  });
}

export function formatAdministrationDateTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return administrationDateFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

export function formatAdministrationDate(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return administrationDateFormat(locale, { dateStyle: 'medium' }).format(new Date(value));
}

/** An account's roles as lists show them: the administrator role before the reviewer role. */
export function rolesByRank<Role extends 'admin' | 'moderator'>(roles: readonly Role[]): Role[] {
  return [...roles].sort((left, right) => Number(right === 'admin') - Number(left === 'admin'));
}

export function roleLabel(role: 'admin' | 'moderator', locale: Locale = DEFAULT_LOCALE): string {
  return role === 'admin' ? translate(messages, locale, "administrator") : translate(messages, locale, "reviewer");
}

export function statusLabel(status: 'active' | 'banned', locale: Locale = DEFAULT_LOCALE): string {
  return status === 'active' ? translate(messages, locale, "active") : translate(messages, locale, "banned");
}

/** An active account is available and a banned one blocked, in the design system's status tones. */
export function statusBadgeVariant(status: 'active' | 'banned'): 'success' | 'destructive' {
  return status === 'active' ? 'success' : 'destructive';
}
