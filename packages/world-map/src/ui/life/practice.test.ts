import { expect, it } from 'vitest';
import { practiceAt } from './practice';

it('sends the sword up alone, then the rider, before they dive together and finally cross the valley', () => {
  const lesson = Array.from({ length: 300 }, (_, i) => practiceAt(i / 10));
  const blade = lesson.findIndex(({ feet, sword }) => feet[1] < 1 && sword[1] > 4);
  const jump = lesson.findIndex(({ feet, sword }) => feet[1] > 4 && sword[1] < 1);
  const ride = lesson.findIndex(({ feet, sword }) => feet[0] < -5 && feet[1] > 2 && feet[1] === sword[1]);
  const dive = lesson.findIndex(({ feet, balance, lean }) => feet[1] < -5 && balance - lean < -Math.PI / 2);
  const crossing = lesson.findIndex(({ feet, sword, balance }) => feet[0] < -40 && feet[1] > 2 && feet[1] === sword[1] && Math.abs(balance) < .1);
  expect(blade).toBeGreaterThan(-1);
  expect(jump).toBeGreaterThan(blade);
  expect(ride).toBeGreaterThan(jump);
  expect(dive).toBeGreaterThan(ride);
  expect(crossing).toBeGreaterThan(dive);
});
