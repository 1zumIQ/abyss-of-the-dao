import { expect, it } from 'vitest';
import { LINK } from '../art/link';
import { aheadAt, LINK_TIME, opensAt } from './link';

const moments = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 60) }, (_, frame) => from + frame / 60);

it('takes the reader on without a stop, through the wall and up to the title', () => {
  const steps = moments(0, LINK_TIME.stands).map((since) => aheadAt(since) - aheadAt(since + 1 / 60));
  expect(Math.min(...steps)).toBeGreaterThan(0);
  expect(aheadAt(LINK_TIME.bare)).toBeGreaterThan(0);
  expect(steps[steps.length - 1]).toBeLessThan(1);
});

// The camera goes elsewhere from then on, and nobody may see that.
it.each([['a desktop', .8, .5], ['a phone held upright', .5, 1.08], ['a very wide screen', 1.2, .5]])('has torn the wall open beyond the corners of %s before the camera leaves it', (_, wide, high) => {
  const [ahead, open] = [aheadAt(LINK_TIME.bare), opensAt(LINK_TIME.bare)];
  for (const [east, north] of [[wide, high], [wide, -high]]) {
    const [cos, sin] = [Math.cos(LINK.leans), Math.sin(LINK.leans)];
    const [along, across] = [(east * cos + north * sin) * ahead, Math.abs(north * cos - east * sin) * ahead];
    // It follows threads that lie up to 6 亿里 beside a straight line.
    expect(across + 6).toBeLessThan((1 - LINK.wavers) * open * (1 - (along / LINK.reach) ** 2) ** LINK.narrows);
  }
});
