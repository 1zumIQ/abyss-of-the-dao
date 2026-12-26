import { describe, expect, it } from 'vitest';
import { WONDERS } from '../art/wonders';
import { fireAt, sinceWoken, soulOf, sparksOf, WAKING } from './wonders';

const [[id, { soul }]] = Object.entries(WONDERS);
/** Every so many seconds of a waking. */
const moments = (step: number) => Array.from({ length: Math.ceil(WAKING.sleeps / step) }, (_, index) => index * step);

describe('sinceWoken', () => {
  /** Moments of an hour at which it begins to wake by itself. */
  const wakings = Array.from({ length: 36_000 }, (_, tenth) => tenth / 10).filter((clock) => clock > 0 && sinceWoken(id, clock) < sinceWoken(id, clock - 0.1));

  it('wakes by itself, but leaves long pauses', () => {
    expect(wakings.length).toBeGreaterThan(20);
    for (const [index, clock] of wakings.slice(1).entries()) expect(clock - wakings[index]).toBeGreaterThan(WAKING.sleeps * 2);
  });

  it('wakes at once when it is pressed, and goes on to its end though it would have woken by itself by then', () => {
    const pressed = wakings[4] - 5;
    for (const later of [0, 4, 6, WAKING.sleeps]) expect(sinceWoken(id, pressed + later, pressed)).toBeCloseTo(later);
    expect(sinceWoken(id, wakings[5] + 1, pressed)).toBeLessThan(1.2);
  });
});

describe('fireAt', () => {
  it('runs through the whole body before it sinks, flares up when the soul is back, and goes out', () => {
    expect(fireAt(0)).toEqual({ wave: 0, burns: 0 });
    expect(fireAt(WAKING.spread).wave).toBe(1);
    const [high, away, back] = [WAKING.leaves + 1, (WAKING.leaves + WAKING.back) / 2, WAKING.back - 0.2].map((since) => fireAt(since).burns);
    expect(high).toBe(1);
    expect(away).toBeLessThan(0.5);
    expect(back).toBeGreaterThan(0.9);
    expect(fireAt(WAKING.sleeps + 40).burns).toBe(0);
  });
});

describe('soulOf', () => {
  const flying = soulOf(soul);

  it('rests in the body until it leaves, and again when it is back', () => {
    for (const since of [-1e9, 0, WAKING.leaves, WAKING.back, WAKING.back + 1]) expect(flying(since)).toEqual([]);
    for (const since of [WAKING.leaves + 0.1, WAKING.back - 0.1]) expect(flying(since).length).toBeGreaterThan(1);
  });

  it('comes out of the body and goes back into it without a jump', () => {
    for (const since of moments(1 / 30)) {
      const [before, now] = [flying(since), flying(since + 1 / 30)];
      if (before.length === 0 || now.length === 0) {
        // It is not to be seen yet, or no more.
        for (const { front } of [...before, ...now]) expect(front).toBeLessThan(0.05);
        continue;
      }
      expect(Math.hypot(now[0].x - before[0].x, now[0].y - before[0].y), `at ${since}`).toBeLessThan(45);
      for (const { x, y, along, front } of now) {
        expect([x, y, along, front].every(Number.isFinite)).toBe(true);
        expect(along).toBeGreaterThanOrEqual(0);
        expect(along).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('turns its back outwards all the way, so it never flies upside down over the top of its round', () => {
    // Its back is on the left as it flies, which is outwards on a round that goes with the sun.
    const { way } = soul;
    expect(way.reduce((sum, [x, y], index) => sum + x * way[(index + 1) % way.length][1] - way[(index + 1) % way.length][0] * y, 0)).toBeLessThan(0);
  });
});

describe('sparksOf', () => {
  it('leaves sparks only where the soul has passed, and lets all of them go out', () => {
    const sparking = sparksOf(soul);
    expect(sparking(0)).toEqual([]);
    const places = moments(0.5).map((since) => sparking(since).map(({ swarm: { at } }) => at.join()));
    expect(new Set(places.flat()).size).toBeGreaterThan(10);
    expect(Math.max(...places.map(({ length }) => length))).toBeLessThan(10);
    expect(sparking(WAKING.back + 20)).toEqual([]);
  });
});
