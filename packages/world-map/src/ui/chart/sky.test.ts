import { expect, it } from 'vitest';
import { ENCOUNTER_IDS } from '../art/encounters';
import { LINES, SKY, starsOf, WINDOW, windowOn } from './sky';

it('has one star for every encounter', () => {
  expect(SKY.flatMap(starsOf).map(([id]) => id).sort()).toEqual([...ENCOUNTER_IDS].sort());
});

it('joins every star to another of its own quarter', () => {
  const quarterBy = new Map(SKY.flatMap((sky) => starsOf(sky).map(([id]) => [id, sky.quarter] as const)));
  for (const { from, to } of LINES) expect(quarterBy.get(from)).toBe(quarterBy.get(to));
  expect(new Set(LINES.flatMap(({ from, to }) => [from, to])).size).toBe(ENCOUNTER_IDS.length);
});

it.each(ENCOUNTER_IDS)('shows the whole constellation of %s in the round window of the slip', (id) => {
  const { stars } = windowOn(id);
  expect(stars.map((star) => star.id)).toContain(id);
  for (const { x, y, radius } of stars) expect(Math.hypot(x - WINDOW / 2, y - WINDOW / 2) + radius).toBeLessThan(WINDOW / 2);
});
