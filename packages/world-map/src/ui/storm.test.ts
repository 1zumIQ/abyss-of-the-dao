import { describe, expect, it } from 'vitest';
import type { Storm } from './living';
import { boltOf, chargeAt, flare, flashesAt, type Strike, strikesAt } from './storm';

const HOUR = 3600;
const storm = (east: number, every = 8): Storm => ({ kind: 'storm', at: [east, 0], radius: 30, hue: [1, 1, 1], every, reach: [20, 60], forks: 5, strength: 1 });

/** When each strike of a storm begins, watched often enough to miss none. */
function beginnings(watched: Storm, seconds: number): number[] {
  const seen = new Map<number, number>();
  for (let clock = 0; clock < seconds; clock += 0.1) for (const { seed, age } of strikesAt(watched, clock)) if (!seen.has(seed)) seen.set(seed, clock - age);
  return [...seen.values()].sort((a, b) => a - b);
}
/** Strikes that follow each other at once belong to one volley. */
const volleys = (strikes: readonly number[]) => strikes.filter((at, index) => index === 0 || at - strikes[index - 1] > 0.6);
const pauses = (times: readonly number[]) => times.slice(1).map((at, index) => at - times[index]);

describe('strikesAt', () => {
  it('gives the same strikes for the same moment, whatever was asked before', () => {
    const moments = Array.from({ length: 200 }, (_, index) => index * 0.31);
    const forwards = moments.map((clock) => strikesAt(storm(0), clock));
    expect([...moments].reverse().map((clock) => strikesAt(storm(0), clock)).reverse()).toEqual(forwards);
  });

  it('strikes as often as asked on average, at uneven intervals with some long pauses', () => {
    const between = pauses(volleys(beginnings(storm(0), HOUR)));
    const mean = between.reduce((sum, pause) => sum + pause, 0) / between.length;
    expect(mean).toBeGreaterThan(8 * 0.8);
    expect(mean).toBeLessThan(8 * 1.2);
    expect(Math.min(...between)).toBeLessThan(8 * 0.4);
    expect(Math.max(...between)).toBeGreaterThan(8 * 2.5);
  });

  it('strikes two or three times over now and then', () => {
    const quick = pauses(beginnings(storm(0), HOUR)).filter((pause) => pause < 0.6);
    expect(quick.length).toBeGreaterThan(40);
  });

  it('keeps storms of the same kind out of step', () => {
    const skies = [0, 40, 900, -2000].map((east) => beginnings(storm(east), HOUR));
    for (const [index, sky] of skies.entries()) {
      for (const other of skies.slice(index + 1)) {
        const together = sky.filter((at) => other.some((there) => Math.abs(there - at) < 0.1));
        // By chance alone about one in forty falls that close to a strike elsewhere.
        expect(together.length / sky.length).toBeLessThan(0.08);
      }
    }
  });
});

describe('a strike', () => {
  const strike = (seed: number, age = 0): Strike => ({ seed, age, storm: storm(0) });

  it('flares at once, flickers and is gone within about half a second', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const light = Array.from({ length: 60 }, (_, index) => flare(strike(seed, index * 0.01)));
      expect(Math.max(...light.slice(0, 4))).toBeGreaterThan(0.7);
      const flickers = light.filter((value, index) => index > 0 && value > light[index - 1] && value >= (light[index + 1] ?? 0)).length;
      expect(flickers).toBeGreaterThanOrEqual(2);
      expect(light.slice(55).every((value) => value <= 0)).toBe(true);
    }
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
    const strikes = beginnings(orb, 600);
    expect(strikes.length).toBeGreaterThan(20);
    for (const at of strikes.filter((each, index) => index === 0 || each - strikes[index - 1] > 5)) {
      expect(chargeAt(orb, at - 0.3)).toBeGreaterThan(0.8);
      expect(chargeAt(orb, at - 0.3)).toBeGreaterThan(chargeAt(orb, at - 2));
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
