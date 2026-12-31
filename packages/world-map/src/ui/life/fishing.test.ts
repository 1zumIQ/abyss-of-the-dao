import { expect, it } from 'vitest';
import { castingTime, fishingAt, FLOAT } from './fishing';

it('lifts the man off the bank, lowers both hats through the water and leaves just one man fishing again', () => {
  const haul = { what: 'angler', at: 0, bite: .32 } as const;
  const duration = castingTime(haul.what);
  const scene = Array.from({ length: 120 }, (_, i) => fishingAt(i * duration / 120, haul));
  const together = scene.findIndex(({ man, other }) => other && man.y > 0 && other.y > 0 && man.x > 1 && man.x < other.x);
  const under = scene.findIndex(({ man, other }) => other && Math.max(man.hat(0, 1)[1], other.hat(0, 1)[1]) < FLOAT[1]);
  expect(together).toBeGreaterThan(0);
  expect(under).toBeGreaterThan(together);
  const back = fishingAt(duration, haul);
  expect(back.other).toBeUndefined();
  expect(back.man.at(0, 0)).toEqual([0, 0]);
  expect(back.bite).toBeLessThan(0);
});
