import { describe, expect, it } from 'vitest';
import { resolvePortraitSwitchTarget } from './use-portrait-switch-drag';

describe('resolvePortraitSwitchTarget', () => {
  it('snaps to the nearest segment by drag distance', () => {
    expect(resolvePortraitSwitchTarget({ startIndex: 0, count: 2, deltaPx: 26, pitchPx: 44 })).toBe(1);
    expect(resolvePortraitSwitchTarget({ startIndex: 0, count: 2, deltaPx: 20, pitchPx: 44 })).toBe(0);
    expect(resolvePortraitSwitchTarget({ startIndex: 2, count: 3, deltaPx: -50, pitchPx: 44 })).toBe(1);
  });

  it('clamps the target to the track ends', () => {
    expect(resolvePortraitSwitchTarget({ startIndex: 0, count: 2, deltaPx: -120, pitchPx: 44 })).toBe(0);
    expect(resolvePortraitSwitchTarget({ startIndex: 1, count: 2, deltaPx: 120, pitchPx: 44 })).toBe(1);
  });

  it('moves exactly one segment on a fast flick below half a pitch', () => {
    expect(
      resolvePortraitSwitchTarget({ startIndex: 1, count: 3, deltaPx: 8, pitchPx: 44, velocityPxPerMs: 0.6 }),
    ).toBe(2);
    expect(
      resolvePortraitSwitchTarget({ startIndex: 1, count: 3, deltaPx: -8, pitchPx: 44, velocityPxPerMs: -0.6 }),
    ).toBe(0);
    expect(
      resolvePortraitSwitchTarget({ startIndex: 1, count: 3, deltaPx: 8, pitchPx: 44, velocityPxPerMs: 0.1 }),
    ).toBe(1);
  });

  it('stays put when the track cannot be measured', () => {
    expect(resolvePortraitSwitchTarget({ startIndex: 1, count: 3, deltaPx: 60, pitchPx: 0 })).toBe(1);
    expect(resolvePortraitSwitchTarget({ startIndex: 0, count: 1, deltaPx: 60, pitchPx: 44 })).toBe(0);
  });
});
