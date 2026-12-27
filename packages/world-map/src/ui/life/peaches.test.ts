import { expect, it } from 'vitest';
import { peachesAt } from './peaches';

it('hides the leader first and brings the couple out of the mist hand in hand', () => {
  const walk = Array.from({ length: 220 }, (_, tick) => peachesAt(tick / 10));
  const chasing = walk.findIndex(({ red, jade }) => red.shown && jade.shown && red.at(0, 0)[0] > jade.at(0, 0)[0]);
  const following = walk.findIndex(({ red, jade }) => !red.shown && jade.shown);
  const hidden = walk.findIndex(({ red, jade, mist }) => !red.shown && !jade.shown && mist > .95);
  const returning = walk.findIndex(({ red, jade }) => red.old && red.shown && jade.shown);
  expect(chasing).toBeGreaterThan(-1);
  expect(following).toBeGreaterThan(chasing);
  expect(hidden).toBeGreaterThan(following);
  expect(returning).toBeGreaterThan(hidden);
  const gaps = walk.slice(returning).map(({ red, jade }) => {
    const [x, y] = red.hand(-1);
    const [u, v] = jade.hand(1);
    return Math.hypot(x - u, y - v);
  });
  expect(Math.max(...gaps)).toBe(0);
});
