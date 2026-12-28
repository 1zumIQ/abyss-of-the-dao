import { expect, it } from 'vitest';
import { weddingAt } from './wedding';

it('plants both pairs at the foot of the bridge until the last basket has passed, then carries the chair up to the wall', () => {
  const walk = Array.from({ length: 260 }, (_, i) => weddingAt(i / 10));
  const stop = walk.findIndex(({ front, rear }) => front.rest === 1 && rear.rest === 1);
  const clear = walk.findIndex(({ elder, rear }) => elder.x + 30 < rear.x);
  expect(stop).toBeGreaterThan(0);
  expect(walk[stop].elder.x).toBeGreaterThan(walk[stop].front.x);
  expect(clear).toBeGreaterThan(stop);
  const waiting = walk.slice(stop, clear);
  expect(waiting.every(({ front, rear }) => front.x === walk[stop].front.x && rear.x === walk[stop].rear.x)).toBe(true);
  expect(walk.slice(clear).some(({ chair: [x, y] }) => x > 540 && y < 150)).toBe(true);
});
