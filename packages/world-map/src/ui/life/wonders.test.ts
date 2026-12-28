import { describe, expect, it } from 'vitest';
import { overlap, type Land } from '../art/ground';
import { WONDER_IDS, WONDERS, type WonderId } from '../art/wonders';
import { COURSES, shotAt } from './wonders';

/** Every wonder on every land from which it wakes, where the camera goes with it. */
const SHOWN = WONDER_IDS.flatMap((id) => (COURSES[id].changes ? ['untouched', 'changed'] as const : ['untouched'] as const).map((land): [WonderId, Land] => [id, land])).filter(([id, land]) => shotAt(COURSES[id], 0, land, 1.6));

describe('what the camera shows of a wonder', () => {
  it('is nothing where that stays with the reader: over the dragon, and over the host once that lies bare', () => {
    expect(SHOWN.map(([id, land]) => `${id} ${land}`)).toEqual(['veins untouched', 'city untouched', 'kun untouched', 'deer untouched', 'deer changed', 'army untouched']);
  });

  it.each(SHOWN)('begins and ends in the view of the reader for the %s from the %s land', (id, land) => {
    const course = COURSES[id];
    const [first, last] = [0, course.lasts(land)].map((since) => shotAt(course, since, land, 1.6)?.share);
    expect(first).toBe(0);
    expect(last).toBe(0);
  });

  it.each(SHOWN)('gets there without a jump, and stays for a while for the %s from the %s land', (id, land) => {
    const course = COURSES[id];
    const shares = Array.from({ length: Math.ceil(course.lasts(land) * 60) }, (_, frame) => shotAt(course, frame / 60, land, 1.6)?.share ?? NaN);
    expect(Math.max(...shares.slice(1).map((share, index) => Math.abs(share - shares[index])))).toBeLessThan(0.03);
    expect(shares.filter((share) => share === 1).length).toBeGreaterThan(300);
  });

  it.each(SHOWN)('is where the %s lies when it goes there, on the %s land', (id, land) => {
    const { bounds } = shotAt(COURSES[id], 0, land, 1.6) ?? {};
    expect(bounds && overlap(bounds, WONDERS[id].bounds)).toBe(true);
  });
});
