import { describe, expect, it } from 'vitest';
import { LAYERS } from './atmosphere';
import { lengthOf, presence, reachOf, samplesOf, type Path } from './living';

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

describe('reachOf', () => {
  it('holds every path it is asked about, so none is left out while it is in view', () => {
    const trails = LAYERS.filter((layer) => layer.kind === 'trail');
    expect(trails.length).toBeGreaterThan(0);
    for (const trail of trails) {
      const { at, radius } = reachOf(trail);
      for (const { x, y } of samplesOf(trail.path)) expect(Math.hypot(x - at[0], y - at[1])).toBeLessThanOrEqual(radius + 1e-6);
    }
  });
});
