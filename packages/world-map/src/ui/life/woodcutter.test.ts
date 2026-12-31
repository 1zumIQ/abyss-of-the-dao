import { expect, it } from 'vitest';
import { STRIKE, woodcutterAt } from './woodcutter';

it('keeps the grip in his hand as he drives the point in, then leaves the sword behind', () => {
  const press = Array.from({ length: 29 }, (_, i) => woodcutterAt(STRIKE + (i - 14) / 20));
  const gaps = press.map(({ hand: [x, y], sword: { grip: [u, v] } }) => Math.hypot(x - u, y - v));
  expect(Math.max(...gaps)).toBeCloseTo(0);
  expect(press[press.length - 1].sword.length).toBeLessThan(press[0].sword.length);

  const resting = woodcutterAt(STRIKE + 2);
  const leaving = woodcutterAt(STRIKE + 6);
  expect(resting.hand[0]).toBeGreaterThan(resting.sword.grip[0]);
  expect(leaving.at(0, 0)[0]).toBeLessThan(resting.sword.grip[0]);
  expect(leaving.sword.grip).toEqual(resting.sword.grip);
});
