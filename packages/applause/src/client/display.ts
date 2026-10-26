'use client';
import { messages } from './messages';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import type { ApplauseCharacterSnapshot } from './client-store-contract';
import type { ApplauseQuotaSnapshot } from './quota';

const fullFormatter = new Intl.NumberFormat('en');

export type ApplauseDisplayValue = {
  /**
   * Display mode for the button / popover copy:
   * - `confirmed`: absolute week total is available. `displayWeek` already
   *   folds in any in-flight optimistic delta (see client-store), so this is
   *   absolute-total copy — not a claim that every click is server-acked.
   * - `optimistic`: no absolute baseline yet; show relative `+delta` only.
   * - `loading` / `failed`: no usable number.
   */
  kind: 'confirmed' | 'optimistic' | 'loading' | 'failed';
  numericValue?: number;
  text: string;
};

export function formatFullApplauseCount(value: number): string {
  return fullFormatter.format(value);
}

/**
 * Maps a character snapshot to UI display.
 *
 * Important: when `displayWeek` is defined it already equals
 * `confirmedWeek + optimisticDelta`. Returning `kind: 'confirmed'` in that
 * branch is intentional absolute-total presentation and must not be flipped
 * to `optimistic` solely because `optimisticDelta > 0` (that would either
 * double-count or change announcement copy to treat the absolute total as a
 * relative click count).
 */
export function getApplauseDisplayValue(
  snapshot: Pick<ApplauseCharacterSnapshot, 'displayWeek' | 'optimisticDelta' | 'readState'>,
): ApplauseDisplayValue {
  if (snapshot.displayWeek !== undefined) {
    return {
      kind: 'confirmed',
      numericValue: snapshot.displayWeek,
      text: formatFullApplauseCount(snapshot.displayWeek),
    };
  }
  if (snapshot.optimisticDelta > 0) {
    return {
      kind: 'optimistic',
      numericValue: snapshot.optimisticDelta,
      text: `+${formatFullApplauseCount(snapshot.optimisticDelta)}`,
    };
  }
  if (snapshot.readState === 'failed') return { kind: 'failed', text: '—' };
  return { kind: 'loading', text: '…' };
}

export function formatApplauseAnnouncement(
  display: ApplauseDisplayValue,
  quota?: ApplauseQuotaSnapshot,
  locale: Locale = DEFAULT_LOCALE,
): string {
  let message: string;
  if (display.kind === 'confirmed' && display.numericValue !== undefined) {
    message = translate(messages, locale, 'weeklyApplauseTotal', { p0: formatFullApplauseCount(display.numericValue) });
  } else if (display.kind === 'optimistic' && display.numericValue !== undefined) {
    message = translate(messages, locale, 'applausePendingConfirmation', { p0: formatFullApplauseCount(display.numericValue) });
  } else if (display.kind === 'failed') {
    message = translate(messages, locale, 'applauseCountUnavailable');
  } else {
    message = translate(messages, locale, 'loadingApplauseCount');
  }
  if (!quota) return message;

  const quotaMessages: string[] = [];
  if (quota.state === 'exhausted') {
    quotaMessages.push(translate(messages, locale, 'accountQuotaExhausted'));
  } else if (quota.state === 'authoritative') {
    quotaMessages.push(translate(messages, locale, 'accountQuotaRemaining', { p0: formatFullApplauseCount(quota.remaining) }));
  }
  if (quota.character?.state === 'exhausted') {
    quotaMessages.push(translate(messages, locale, 'characterQuotaExhausted'));
  } else if (quota.character?.state === 'authoritative') {
    quotaMessages.push(
      translate(messages, locale, 'characterQuotaRemaining', { p0: formatFullApplauseCount(quota.character.remaining) }),
    );
  }
  return quotaMessages.length > 0 ? `${message}, ${quotaMessages.join(', ')}` : message;
}

export function applauseDisplayEquals(left: ApplauseDisplayValue, right: ApplauseDisplayValue): boolean {
  return left.kind === right.kind
    && left.numericValue === right.numericValue
    && left.text === right.text;
}
