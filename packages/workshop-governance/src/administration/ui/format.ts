import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
export function formatAdministrationDateTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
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
