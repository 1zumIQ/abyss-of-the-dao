import { describe, expect, it } from 'vitest';
import {
  formatApplauseAnnouncement,
  getApplauseDisplayValue,
} from './display';
import { messages } from './messages';
import { translate } from '@daoyuan/i18n/core';

describe('getApplauseDisplayValue', () => {
  it('uses absolute confirmed copy when displayWeek is present, even with pending optimistic delta', () => {
    // displayWeek already folds optimisticDelta (confirmedWeek + pending + inFlight).
    const display = getApplauseDisplayValue({
      displayWeek: 11,
      optimisticDelta: 1,
      readState: 'ready',
    });

    expect(display).toEqual({
      kind: 'confirmed',
      numericValue: 11,
      text: '11',
    });
    expect(formatApplauseAnnouncement(display)).toBe(translate(messages, 'en', 'weeklyApplauseTotal', { p0: '11' }));
  });

  it('uses relative optimistic copy only when no absolute week baseline exists', () => {
    const display = getApplauseDisplayValue({
      displayWeek: undefined,
      optimisticDelta: 3,
      readState: 'loading',
    });

    expect(display).toEqual({
      kind: 'optimistic',
      numericValue: 3,
      text: '+3',
    });
    expect(formatApplauseAnnouncement(display)).toBe(translate(messages, 'en', 'applausePendingConfirmation', { p0: '3' }));
  });

  it('announces account and current-character quota independently', () => {
    const display = getApplauseDisplayValue({
      displayWeek: 20,
      optimisticDelta: 0,
      readState: 'ready',
    });

    const announcement = formatApplauseAnnouncement(display, {
      state: 'authoritative',
      limit: 200,
      remaining: 120,
      pending: 0,
      inFlight: 0,
      hasLocalAuthority: true,
      character: {
        characterId: 2,
        state: 'exhausted',
        limit: 80,
        remaining: 0,
        pending: 0,
        inFlight: 0,
        hasLocalAuthority: true,
      },
      effectiveRemaining: 0,
      limitingDimension: 'character',
    });
    expect(announcement).toContain('20');
    expect(announcement).toContain('120');
    expect(announcement).toMatch(/character quota used up/iu);
  });

  it('surfaces failed and loading placeholders without a week total', () => {
    expect(getApplauseDisplayValue({
      displayWeek: undefined,
      optimisticDelta: 0,
      readState: 'failed',
    })).toEqual({ kind: 'failed', text: '—' });
    expect(getApplauseDisplayValue({
      displayWeek: undefined,
      optimisticDelta: 0,
      readState: 'loading',
    })).toEqual({ kind: 'loading', text: '…' });
  });
});
