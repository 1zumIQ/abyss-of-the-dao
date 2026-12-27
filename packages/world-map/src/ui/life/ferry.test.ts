import { expect, it } from 'vitest';
import { ferryAt, TRAVELLERS } from './ferry';

it('gathers the reflections in order and takes the weight only after the last one steps aboard', () => {
  const frames = Array.from({ length: 220 }, (_, i) => ferryAt(12 + i / 20, i / 20));
  const left = TRAVELLERS.map(({ feet: [x, y] }, i) => frames.findIndex(({ shadows }) =>
    Math.hypot(shadows[i].x - x, shadows[i].y - y) > .1));
  const line = frames.findIndex(({ shadows }) => shadows.every(({ rise }) => rise === 1));
  const aboard = TRAVELLERS.map((_, i) => frames.findIndex(({ shadows }) => shadows[i].board === 1));
  const low = frames.findIndex(({ boat }) => boat.on(0, 0)[1] < boat.y - .2);
  const gone = frames.findIndex(({ boat }) => boat.x < frames[0].boat.x - 1);
  const order = [0, ...left, line, ...aboard, low, gone];
  for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
  const { shadows, boat } = frames[frames.length - 1];
  for (const [i, { seat }] of TRAVELLERS.entries()) expect(shadows[i].x).toBeCloseTo(boat.on(seat, 0)[0]);
});
