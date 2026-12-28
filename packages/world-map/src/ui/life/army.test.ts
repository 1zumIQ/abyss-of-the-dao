import { describe, expect, it } from 'vitest';
import { FALLS_ON, FIRST_BANNER, GAP, GLIMPSED, LEDGES } from '../art/army';
import { FILMS, FRAMES_A_SECOND } from '../art/films';
import { holds, type Land } from '../art/ground';
import { ARMY_COURSE, driftAt, FALL, FALL_FROM, fallAt, goesByLeft, liesAt, LIGHT, shownAt } from './army';

const LANDS = ['untouched', 'changed'] as const satisfies readonly Land[];
/** Every frame of a screen while it is awake. */
const frames = (land: Land) => Array.from({ length: Math.ceil(ARMY_COURSE.lasts(land) * 60) }, (_, frame) => frame / 60);
const steps = (values: readonly number[]) => values.slice(1).map((value, index) => Math.abs(value - values[index]));

describe('the ice as it falls', () => {
  it('goes in the order in which it breaks', () => {
    const times = Object.values(FALL);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(FALL_FROM).toBeLessThan(FALL.cracks);
  });

  it('is filmed until its snow has settled, while it is still watched', () => {
    const ends = FALL_FROM + FILMS['army-fall'].frames / FRAMES_A_SECOND;
    expect(fallAt(ends - 0.1)?.film).toBe('army-fall');
    expect(fallAt(ends + 0.1)).toBeUndefined();
    expect(ends).toBeGreaterThan(FALL.clears);
    expect(ends).toBeLessThan(ARMY_COURSE.lasts('untouched'));
  });

  it('leaves its new land only once snow hides all of it, and before that clears', () => {
    expect([liesAt(FALL.hidden - 0.01), liesAt(FALL.hidden)]).toEqual(['untouched', 'changed']);
    expect([goesByLeft(FALL.hidden), goesByLeft(FALL.clears)]).toEqual([0, 1]);
  });

  it('shakes the ground around it and no land beyond, and never again once it has fallen', () => {
    const shakes = (land: Land, at: readonly [number, number]) => Math.max(...frames(land).map((since) => ARMY_COURSE.quake(since, land, at)));
    expect(shakes('untouched', [-770, 1550])).toBeGreaterThan(1);
    expect(shakes('untouched', [1500, 0])).toBe(0);
    expect(shakes('changed', [-770, 1550])).toBe(0);
    // It comes to rest before the reader is back.
    expect(ARMY_COURSE.quake(ARMY_COURSE.lasts('untouched') - 3, 'untouched', [-770, 1550])).toBe(0);
  });
});

describe('the camera', () => {
  it('goes without a jump, and never faster than one can follow', () => {
    const shown = frames('untouched').map(shownAt);
    const height = shown.map(([, south, , north]) => north - south);
    const middle = shown.map(([west, , east]) => (west + east) / 2);
    expect(Math.max(...steps(height.map(Math.log2)))).toBeLessThan(0.03);
    expect(Math.max(...steps(middle).map((step, index) => step / height[index]))).toBeLessThan(0.01);
  });

  it('is before the first banner when the snow lets go of that', () => {
    const [west, south, east, north] = shownAt(FALL.clears + 0.8);
    expect(holds([west, south, east, north], FIRST_BANNER)).toBe(true);
    expect(north - south).toBeLessThan(200);
  });

  it('shows the whole host in the end, and stays within what was filmed on the way', () => {
    const [west, , east] = shownAt(ARMY_COURSE.lasts('untouched') - 3);
    expect(west).toBeLessThan(-1010);
    expect(east).toBeGreaterThan(-520);
    for (const since of frames('untouched')) {
      const [, south, , north] = shownAt(since);
      expect(north).toBeLessThan(FALLS_ON[3]);
      expect(south).toBeGreaterThan(FALLS_ON[1]);
    }
  });
});

describe('the snow on the wall', () => {
  it.each(LANDS)('comes and goes without a jump, and drifts in the end as it did before, on the %s land', (land) => {
    const drifts = frames(land).map((since) => driftAt(since, land));
    for (const part of ['amount', 'gust'] as const) expect(Math.max(...steps(drifts.map((drift) => drift[part])))).toBeLessThan(0.06);
    expect(drifts.at(-1)?.amount).toBeCloseTo(drifts[0].amount, 1);
    expect(drifts.at(-1)?.parted).toBeCloseTo(0, 0);
  });

  it('is gone before the first ice moves, and stays away until the snow of that has settled', () => {
    for (const since of [FALL.cracks, FALL.goes, FALL.clears, 13]) expect(driftAt(since, 'untouched').amount).toBeCloseTo(0);
  });

  it('gives way before the light once there is nothing left to fall, and never comes back over a spot at once', () => {
    const drifts = frames('changed').map((since) => ({ since, ...driftAt(since, 'changed') }));
    for (const { since, amount, parted } of drifts) if (amount > 0.01 && since < LIGHT.gathers) expect(parted).toBeGreaterThanOrEqual(LIGHT.speed * since);
    for (const [index, { parted, amount }] of drifts.entries()) if (index > 0 && parted < drifts[index - 1].parted) expect(amount).toBeLessThan(0.01);
  });
});

describe('the light of a touch', () => {
  it('has come to every corner of the wall and gone out before another touch wakes it, wherever that is', () => {
    const farthest = Math.max(...GAP.line.flatMap(([east, north]) => GAP.line.map(([x, y]) => Math.hypot(x - east, y - north))));
    expect(farthest / LIGHT.speed + 2.5).toBeLessThan(ARMY_COURSE.lasts('changed'));
    expect(LIGHT.gathers).toBeLessThan(ARMY_COURSE.lasts('changed'));
  });

  it('shakes snow loose that lies right under the edge of the snowfield, and has it gone before it is at the foot of the wall', () => {
    const edge = GAP.line.slice(0, 20);
    for (const [east, north, wide, deep] of LEDGES) {
      const next = edge.findIndex(([x]) => x > east);
      const [[west, from], [until, to]] = [edge[next - 1], edge[next]];
      const over = from + ((to - from) * (east - west)) / (until - west);
      expect(over - north).toBeGreaterThan(-3);
      expect(over - north).toBeLessThan(12);
      expect(holds(GAP.bounds, [east - wide, north - deep])).toBe(true);
    }
  });
});

it('has the banner in the middle of what one sees through the ice', () => {
  const [west, south, east, north] = GLIMPSED;
  expect(Math.hypot(FIRST_BANNER[0] - (west + east) / 2, FIRST_BANNER[1] - (south + north) / 2)).toBeLessThan(40);
});
