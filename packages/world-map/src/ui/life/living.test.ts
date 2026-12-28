import { describe, expect, it } from 'vitest';
import { LAYERS } from './atmosphere';
import { ghostsOf } from './ghosts';
import { flownBy, lengthOf, milesOf, presence, processionOf, reachOf, samplesOf, surgeAt, turnsAt, type Flight, type Path, type Procession, type Way } from './living';

const RING: Path = { form: 'ellipse', at: [10, 20], radius: 8, squash: 0.5 };
const COIL: Path = { form: 'helix', at: [0, 0], radius: [9, 3], height: 40, turns: 3, squash: 0.4 };
const ARC: Path = { form: 'curve', points: [[0, 0], [5, 8], [12, 6], [20, -3]] };

describe('presence', () => {
  it('shows a layer once it is large enough on screen to read', () => {
    expect(presence(20)).toBe(0);
    expect(presence(40)).toBeCloseTo(0.5, 1);
    expect(presence(60)).toBe(1);
  });
});

describe('reachOf', () => {
  it('holds every line of a vein and the outermost ring of a dial', () => {
    const vein = reachOf({ kind: 'vein', paths: [[[0, 0], [4, 0]], [[10, 0], [10, 6]]], hue: [1, 1, 1], width: 1, gap: 5, tail: 2, speed: 1, strength: 1 });
    expect(vein.at).toEqual([5, 3]);
    expect(vein.radius).toBeCloseTo(Math.hypot(5, 3));
    expect(reachOf({ kind: 'dial', rings: [[1, 1, 2, 1], [0, 0, 9, 4]], turn: 1, beam: { east: 0, half: 1, foot: 0, top: 1 }, hue: [1, 1, 1], strength: 1 })).toEqual({ at: [0, 0], radius: 9 });
  });

  it('holds every path it is asked about, so none is left out while it is in view', () => {
    const trails = LAYERS.filter((layer) => layer.kind === 'trail');
    expect(trails.length).toBeGreaterThan(0);
    for (const trail of trails) {
      const { at, radius } = reachOf(trail);
      for (const { x, y } of samplesOf(trail.path)) expect(Math.hypot(x - at[0], y - at[1])).toBeLessThanOrEqual(radius + 1e-6);
    }
  });
});

describe('surgeAt', () => {
  const beats = (late = 0) => {
    const moments = Array.from({ length: 6000 }, (_, index) => index * 0.05);
    return moments.filter((clock, index) => index > 0 && surgeAt({ every: 4, source: 3, late }, clock)[0] < surgeAt({ every: 4, source: 3, late }, moments[index - 1])[0]);
  };

  it('sends out light about as often as asked, and never evenly', () => {
    const pauses = beats().map((at, index, all) => at - all[index - 1]).slice(1);
    expect(pauses.reduce((sum, pause) => sum + pause, 0) / pauses.length).toBeCloseTo(4, 0);
    expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(1);
  });

  it('lets a late one answer the others after the same time each time', () => {
    const [first, answers] = [beats(), beats(1.5)];
    for (const at of answers.slice(1)) expect(Math.min(...first.map((other) => Math.abs(at - 1.5 - other)))).toBeLessThan(0.11);
  });

  it('knows the light before the last one', () => {
    const [last, before] = [surgeAt({ every: 4, source: 3 }, 50), surgeAt({ every: 4, source: 3 }, 50, 1)];
    expect(last[0]).toBeGreaterThanOrEqual(0);
    expect(before[0]).toBeGreaterThan(last[0]);
  });
});

describe('samplesOf', () => {
  it.each([['ring', RING], ['coil', COIL], ['curve', ARC]])('measures a %s from its start to its end', (_, path) => {
    const samples = samplesOf(path);
    expect(samples[0].along).toBe(0);
    expect(samples.at(-1)?.along).toBeCloseTo(1);
    expect(samples.every(({ along }, index) => index === 0 || along >= samples[index - 1].along)).toBe(true);
  });

  it('closes a ring, whose near side is the lower one', () => {
    const ring = samplesOf(RING);
    expect(ring.at(-1)?.x).toBeCloseTo(ring[0].x);
    expect(ring.at(-1)?.y).toBeCloseTo(ring[0].y);
    expect(ring.filter(({ front }) => front > 0.01).every(({ y }) => y < 20)).toBe(true);
    expect(Math.max(...ring.map(({ x }) => x)) - Math.min(...ring.map(({ x }) => x))).toBeCloseTo(16);
    expect(Math.max(...ring.map(({ y }) => y)) - Math.min(...ring.map(({ y }) => y))).toBeCloseTo(8);
  });

  it('winds a coil up its height, before and behind its axis in turn', () => {
    const coil = samplesOf(COIL);
    expect(coil[0]).toMatchObject({ x: 9, y: 0 });
    expect(coil.at(-1)?.y).toBeCloseTo(40);
    const sides = coil.map(({ front }) => Math.sign(Math.round(front * 100))).filter((side, index, all) => side !== 0 && side !== all[index - 1]);
    expect(sides.filter((side) => side === 1)).toHaveLength(3);
  });

  it('leads a curve through every one of its points', () => {
    const curve = samplesOf(ARC);
    // It is a little longer than the straight way between them.
    expect(lengthOf(curve)).toBeGreaterThan(Math.hypot(5, 8) + Math.hypot(7, 2) + Math.hypot(8, 9));
    for (const [x, y] of [[0, 0], [5, 8], [12, 6], [20, -3]]) expect(curve.some((sample) => Math.hypot(sample.x - x, sample.y - y) < 1e-9)).toBe(true);
  });
});

describe('processionOf', () => {
  const souls: Procession = { kind: 'procession', look: 'soul', way: [[0, 0], [40, -20], [30, -60], [90, -80]], count: 5, speed: 5, size: [8, 16], hue: [1, 1, 1], strength: 1 };
  const marching = processionOf(souls);
  const film = Array.from({ length: 900 }, (_, moment) => marching(moment / 10));

  it('keeps them few, and lets nobody appear or vanish in plain sight', () => {
    for (const [moment, now] of film.entries()) {
      expect(now).toHaveLength(5);
      for (const [each, { at, shown }] of now.entries()) {
        const before = film[moment - 1]?.[each];
        if (before && Math.hypot(at[0] - before.at[0], at[1] - before.at[1]) > 2) expect(Math.max(shown, before.shown)).toBeLessThan(0.05);
      }
    }
  });

  it('leads them onward, and they grow as they come nearer', () => {
    const [first, last] = [film[0], film[60]].map((now) => now.filter(({ shown }) => shown > 0.9));
    const heights = (now: typeof first) => now.map(({ height }) => height);
    expect(Math.min(...heights([...first, ...last]))).toBeGreaterThan(8 * 0.7);
    expect(Math.max(...heights([...first, ...last]))).toBeLessThan(16);
    for (const { seed, height } of last) for (const earlier of first.filter((other) => other.seed === seed)) expect(height).toBeGreaterThan(earlier.height);
  });
});

describe('the ghost with the red scarf', () => {
  // On a straight bank the walkers travel west and a step to the north is a step out of the way.
  const walk = ghostsOf({ way: [[60, 0], [0, 0]], height: 7 });
  const line = (time: number) => {
    const all = walk(time);
    return { scarf: all.at(-1)!, others: all.slice(0, -1) };
  };

  it('runs from the front to the back and falls into step there', () => {
    const before = line(3);
    const joined = line(9);
    const later = line(9.5);
    expect(before.scarf.at[0]).toBeLessThan(Math.min(...before.others.map(({ at }) => at[0])));
    const gap = ({ scarf, others }: typeof joined) => scarf.at[0] - Math.max(...others.map(({ at }) => at[0]));
    expect(gap(joined)).toBeGreaterThan(0);
    expect(later.scarf.at[0]).toBeLessThan(joined.scarf.at[0]);
    expect(gap(later)).toBeCloseTo(gap(joined));
  });

  it('has each walker step aside in turn as the scarf passes, then close up again', () => {
    const passed = new Set<number>();
    for (let frame = 0; frame <= 60; frame++) {
      const { scarf, others } = line(4.5 + frame / 20);
      for (const [index, { at: [x, y] }] of others.entries()) {
        if (Math.abs(scarf.at[0] - x) < .5 && y > 1 && scarf.at[1] < -1) passed.add(index);
      }
    }
    expect([...passed]).toEqual([0, 1, 2, 3, 4]);
    expect(walk(9).every(({ at }) => Math.abs(at[1]) < .5)).toBe(true);
  });
});

describe('a flight', () => {
  const way: Way = [[0, 0, 0], [40, 0, 0], [80, 30, 1], [80, 80, 1]];
  const miles = milesOf(way, 50);
  const flight: Flight = { kind: 'flight', look: 'sword', turns: [[way], [way, way], [], [way]], every: 2, speed: 50, length: 10, hue: [1, 1, 1], strength: 1 };

  it('seems slower far away than near', () => {
    const paceAt = (index: number) => (miles[index + 1].gone - miles[index].gone) / (miles[index + 1].when - miles[index].when);
    expect(paceAt(2)).toBeCloseTo(30, 0);
    expect(paceAt(miles.length - 4)).toBeCloseTo(50, 0);
  });

  it('is stiff over its own length, and draws its streak along the curve behind it', () => {
    const [ahead, tip, hilt, ...streak] = flownBy(miles, miles[miles.length - 1].when * 0.7, 10, 4);
    expect((tip.x - hilt.x) * (ahead.y - hilt.y) - (tip.y - hilt.y) * (ahead.x - hilt.x)).toBeCloseTo(0);
    expect([ahead.along, tip.along, hilt.along].map((along) => Math.round(along * 100) / 100)).toEqual([-0.5, 0, 1]);
    expect(streak.length).toBeGreaterThan(4);
    for (const [index, { along }] of streak.entries()) expect(along).toBeGreaterThan(streak[index - 1]?.along ?? 1);
    expect(Math.max(...streak.map(({ along }) => along))).toBeLessThan(4);
  });

  it('gives every turn once a round, the pause among them, and never at even times', () => {
    const halfway = new Map(Array.from({ length: 320 }, (_, moment) => moment / 10).flatMap((clock) => turnsAt(flight, clock).map(({ turn, since }) => [(clock - since).toFixed(4), turn] as const)));
    const turns = [...halfway].sort(([a], [b]) => Number(a) - Number(b)).slice(1);
    const rounds = Array.from({ length: 3 }, (_, round) => turns.slice(round * 4, round * 4 + 4).map(([, turn]) => turn));
    for (const round of rounds) expect([...round].sort()).toEqual([0, 1, 2, 3]);
    const gaps = turns.slice(1).map(([at], index) => Number(at) - Number(turns[index][0]));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.5);
  });
});
