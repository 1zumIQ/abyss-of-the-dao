import { describe, expect, it } from 'vitest';
import {
  formatApplauseAnnouncement,
  getApplauseDisplayValue,
} from './display';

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
    expect(formatApplauseAnnouncement(display)).toBe("11 applause this week");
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
    expect(formatApplauseAnnouncement(display)).toBe(
      "3 applause in this session; confirming the weekly total",
    );
  });

  it('does not treat optimisticDelta as an extra addend on top of displayWeek', () => {
    const withPending = getApplauseDisplayValue({
      displayWeek: 20,
      optimisticDelta: 5,
      readState: 'ready',
    });
    const settled = getApplauseDisplayValue({
      displayWeek: 20,
      optimisticDelta: 0,
      readState: 'ready',
    });

    expect(withPending.numericValue).toBe(settled.numericValue);
    expect(withPending.kind).toBe('confirmed');
    expect(settled.kind).toBe('confirmed');
  });

  it('announces account and current-character quota independently', () => {
    const display = getApplauseDisplayValue({
      displayWeek: 20,
      optimisticDelta: 0,
      readState: 'ready',
    });

    expect(formatApplauseAnnouncement(display, {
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
    })).toBe('20 applause this week, 120 applause remaining for your account today, The daily quota for this character is exhausted');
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
