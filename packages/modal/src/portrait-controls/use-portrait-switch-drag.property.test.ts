import { describe, expect, it } from 'vitest';

import { resolvePortraitSwitchTarget } from './use-portrait-switch-drag';

const PITCH = 44;
/** Release speeds around the shipped flick threshold of 0.45 px/ms. */
const VELOCITIES = [-1, -0.45, -0.44, 0, 0.44, 0.45, 1];
/** Drags in eighths of a segment, up to three segments either way. */
const EIGHTHS = Array.from({ length: 49 }, (_, index) => index - 24);

describe('resolvePortraitSwitchTarget', () => {
  it('for every track of up to six segments, start, drag and release speed, lands on a segment no further than the finger or one flick', () => {
    for (let count = 1; count <= 6; count += 1) {
      for (let startIndex = 0; startIndex < count; startIndex += 1) {
        for (const velocityPxPerMs of VELOCITIES) {
          let previous = -1;
          for (const eighths of EIGHTHS) {
            const deltaPx = (eighths * PITCH) / 8;
            const target = resolvePortraitSwitchTarget({ startIndex, count, deltaPx, pitchPx: PITCH, velocityPxPerMs });
            const flick = Math.abs(velocityPxPerMs) >= 0.45;

            expect(Number.isInteger(target)).toBe(true);
            expect(target).toBeGreaterThanOrEqual(0);
            expect(target).toBeLessThanOrEqual(count - 1);
            // Dragging further never lands on an earlier segment.
            expect(target).toBeGreaterThanOrEqual(previous);
            previous = target;
            expect(Math.abs(target - startIndex)).toBeLessThanOrEqual(Math.max(Math.ceil(Math.abs(eighths) / 8), flick ? 1 : 0));
            // Past half a segment the drag reaches the neighbour it moved toward.
            if (Math.abs(eighths) > 4 && velocityPxPerMs === 0) {
              const neighbour = startIndex + Math.sign(eighths);
              if (neighbour >= 0 && neighbour < count) expect(Math.sign(target - startIndex)).toBe(Math.sign(eighths));
            }
            // Under half a segment, a fast enough release moves exactly one segment its way.
            if (Math.abs(eighths) < 4 && flick) {
              const neighbour = startIndex + Math.sign(velocityPxPerMs);
              expect(target).toBe(neighbour >= 0 && neighbour < count ? neighbour : startIndex);
            }
          }
        }
      }
    }
  });

  it('for every start, keeps the segment when the track has one segment or no measured pitch', () => {
    for (const pitchPx of [0, -PITCH]) {
      for (let startIndex = 0; startIndex < 4; startIndex += 1) {
        for (const eighths of EIGHTHS) {
          for (const velocityPxPerMs of VELOCITIES) {
            expect(resolvePortraitSwitchTarget({ startIndex, count: 4, deltaPx: (eighths * PITCH) / 8, pitchPx, velocityPxPerMs })).toBe(startIndex);
            expect(resolvePortraitSwitchTarget({ startIndex: 0, count: 1, deltaPx: (eighths * PITCH) / 8, pitchPx: PITCH, velocityPxPerMs })).toBe(0);
          }
        }
      }
    }
  });
});
