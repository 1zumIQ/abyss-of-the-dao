import { describe, expect, it } from 'vitest';
import type { Storm } from './living';
import { boltOf, chargeAt, flare, flashesAt, type Strike, strikesAt } from './storm';

const HOUR = 3600;
const storm = (east: number, every = 8): Storm => ({ kind: 'storm', at: [east, 0], radius: 30, hue: [1, 1, 1], every, reach: [20, 60], forks: 5, strength: 1 });

/** When each strike begins, watched often enough to miss none. */
function beginnings(seconds: number, storms?: readonly Storm[]): Readonly<{ at: number; storm: Storm }>[] {
  const seen = new Map<number, Readonly<{ at: number; storm: Storm }>>();
  for (let clock = 0; clock < seconds; clock += 0.1) for (const { seed, age, storm } of strikesAt(clock, storms)) if (!seen.has(seed)) seen.set(seed, { at: clock - age, storm });
  return [...seen.values()].sort((a, b) => a.at - b.at);
}
const pauses = (times: readonly number[]) => times.slice(1).map((at, index) => at - times[index]);

describe('strikesAt', () => {
  it('gives the same strikes for the same moment, whatever was asked before', () => {
    const moments = Array.from({ length: 200 }, (_, index) => index * 0.31);
    const forwards = moments.map((clock) => strikesAt(clock));
    expect([...moments].reverse().map((clock) => strikesAt(clock)).reverse()).toEqual(forwards);
  });

  it('lets every storm of the map strike as often as it asks, at uneven intervals with some long pauses', () => {
    const strikes = beginnings(4 * HOUR);
    for (const each of new Set(strikes.map((strike) => strike.storm))) {
      const between = pauses(strikes.filter((strike) => strike.storm === each).map(({ at }) => at));
      const mean = between.reduce((sum, pause) => sum + pause, 0) / between.length;
      expect(mean / each.every).toBeGreaterThan(0.85);
      expect(mean / each.every).toBeLessThan(1.15);
      expect(Math.min(...between)).toBeLessThan(each.every * 0.2);
      expect(Math.max(...between)).toBeGreaterThan(each.every * 3);
    }
  });
});

describe('the light of all strikes together', () => {
  it('never flashes more than twice in any second, for a quarter of an hour', () => {
    // The sum of what every strike of the map gives, as someone sees it who has the whole map in view.
    const STEP = 0.01;
    const flashes: number[] = [];
    let [last, low, rising] = [0, 0, false];
    for (let clock = 0; clock < HOUR / 4; clock += STEP) {
      const light = strikesAt(clock).reduce((sum, strike) => sum + flare(strike), 0);
      if (light < last) [low, rising] = [light, false];
      else if (!rising && light > low + 0.05) {
        flashes.push(clock);
        rising = true;
      }
      last = light;
    }
    expect(flashes.length).toBeGreaterThan(HOUR / 4 / 2);
    expect(flashes.filter((at, index) => flashes[index + 2] - at <= 1)).toEqual([]);
  });
});

describe('a strike', () => {
  const strike = (seed: number, age = 0): Strike => ({ seed, age, storm: storm(0) });

  it('flares at once and only once, and its afterglow is gone after little more than a second', () => {
    const light = Array.from({ length: 130 }, (_, index) => flare(strike(0, index * 0.01)));
    const height = Math.max(...light.slice(0, 5));
    expect(height).toBeGreaterThan(0.7);
    expect(light.filter((value, index) => index > 0 && value > light[index - 1] && value >= (light[index + 1] ?? 0))).toEqual([height]);
    expect(light.slice(120).every((value) => value <= 0)).toBe(true);
  });

  it('has a shape of its own, no longer than its storm allows', () => {
    const shapes = Array.from({ length: 30 }, (_, seed) => boltOf(strike(seed)));
    expect(new Set(shapes.map((shape) => JSON.stringify(shape))).size).toBe(30);
    for (const [main, ...forks] of shapes) {
      const [first, last] = [main.points[0], main.points[main.points.length - 1]];
      const reach = Math.hypot(last[0] - first[0], last[1] - first[1]);
      expect(reach).toBeGreaterThanOrEqual(20);
      expect(reach).toBeLessThanOrEqual(60);
      // It falls, and every fork is thinner than the channel and starts on another.
      expect(last[1]).toBeLessThan(first[1]);
      expect(forks).toHaveLength(5);
      for (const fork of forks) expect(fork.width).toBeLessThan(main.width);
    }
  });
});

describe('flashesAt', () => {
  it('reports at most four, the brightest first', () => {
    const moments = Array.from({ length: 4000 }, (_, index) => flashesAt(index * 0.09));
    expect(moments.some(({ length }) => length > 0)).toBe(true);
    expect(moments.every(({ length }) => length <= 4)).toBe(true);
    for (const flashes of moments) expect(flashes.every(({ brightness }, index) => index === 0 || brightness <= flashes[index - 1].brightness)).toBe(true);
  });

  it('leaves out strikes whose light falls elsewhere', () => {
    const here = { at: [1e6, 0], radius: 1000 } as const;
    expect(Array.from({ length: 400 }, (_, index) => flashesAt(index * 0.3, here)).flat()).toEqual([]);
  });
});

describe('a storm with a source', () => {
  const orb = { ...storm(0), source: 5 };

  it('gathers light before a strike and is spent after it', () => {
    const strikes = beginnings(600, [orb]).map(({ at }) => at);
    expect(strikes.length).toBeGreaterThan(20);
    for (const at of strikes.filter((each, index) => index === 0 || each - strikes[index - 1] > 5)) {
      expect(chargeAt(orb, at - 0.3, [orb])).toBeGreaterThan(0.8);
      expect(chargeAt(orb, at - 0.3, [orb])).toBeGreaterThan(chargeAt(orb, at - 2, [orb]));
    }
  });

  it('sends its bolts upward from its middle', () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const [{ points }] = boltOf({ seed, age: 0, storm: orb });
      expect(points[0]).toEqual([0, 0]);
      expect(points[points.length - 1][1]).toBeGreaterThan(0);
    }
  });
});
