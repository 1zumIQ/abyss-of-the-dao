import { messages } from './publisher-messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import type { WorkshopProfileStatus, WorkshopRole } from '@daoyuan/workshop-governance/identity/domain';

const dateFormats = new Map<Locale, Intl.DateTimeFormat>();
const dateTimeFormats = new Map<Locale, Intl.DateTimeFormat>();

/** Administration times read in one zone, so every list and detail agrees on the day. */
function administrationDateFormat(locale: Locale, withTime: boolean): Intl.DateTimeFormat {
  const formats = withTime ? dateTimeFormats : dateFormats;
  let format = formats.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: withTime ? 'short' : undefined,
      timeZone: 'Asia/Shanghai',
    });
    formats.set(locale, format);
  }
  return format;
}

export function formatAdministrationDateTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return administrationDateFormat(locale, true)
    .format(new Date(value));
}

export function formatAdministrationDate(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return administrationDateFormat(locale, false).format(new Date(value));
}

/** An account's roles as lists show them: the administrator role before the reviewer role. */
export function rolesByRank<Role extends WorkshopRole>(roles: readonly Role[]): Role[] {
  return [...roles].sort((left, right) => Number(right === 'admin') - Number(left === 'admin'));
}

export function roleLabel(role: WorkshopRole, locale: Locale = DEFAULT_LOCALE): string {
  return role === 'admin' ? translate(messages, locale, "administrator") : translate(messages, locale, "reviewer");
}

export function statusLabel(status: WorkshopProfileStatus, locale: Locale = DEFAULT_LOCALE): string {
  return status === 'active' ? translate(messages, locale, "active") : translate(messages, locale, "banned");
}

/** An active account is available and a banned one blocked, in the design system's status tones. */
export function statusBadgeVariant(status: WorkshopProfileStatus): 'success' | 'destructive' {
  return status === 'active' ? 'success' : 'destructive';
}
