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
    expect(formatApplauseAnnouncement(display)).toBe('本周共 11 次点赞');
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
      '本次已点赞 3 次，本周总数正在确认',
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
