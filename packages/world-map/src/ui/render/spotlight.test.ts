import { describe, expect, it } from 'vitest';
import type { Point } from '@daoyuan/world-map/atlas';
import { SITES } from '../art/sites';
import type { Device, Mesh, Texture } from './device';
import { lookAt, type Frame } from './look';
import type { Draw } from './recorder';
import { createSpotlight, lightOn } from './spotlight';

const texture: Texture = { release() {} };
const square: Mesh = { kind: 'mesh' };
const [east, north] = SITES.luoyang.view;
const look = lookAt({ east, north, scale: 2 }, { width: 800, height: 600, ratio: 1 });
const HALF = 100;

describe('lightOn', () => {
  const box: readonly Point[] = [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]];
  /** How much light falls on spots of the shape's own ground, from 0 to 1. */
  const falls = (line: readonly Point[], ...spots: readonly Point[]) => {
    const { west, north: top, units, pixels: { width, data } } = lightOn(line);
    const pixel = (way: number) => Math.min(width - 1, Math.max(0, Math.floor((way / units) * width)));
    return spots.map(([x, y]) => data[pixel(top - y) * width + pixel(x - west)] / 255);
  };

  it('fills a place, is half as strong on the line around it, and has gone at the rim of its picture', () => {
    const [middle, line, rim] = falls(box, [0, 0], [HALF, 0], [HALF * 5, 0]);
    expect(middle).toBe(1);
    expect(line).toBeCloseTo(0.5, 1);
    expect(rim).toBeLessThan(0.02);
  });

  it('thins out step by step, without an edge', () => {
    const way = falls(box, ...Array.from({ length: 81 }, (_, step): Point => [step * 2, 0]));
    for (const [index, light] of way.entries()) {
      if (index === 0) continue;
      expect(light).toBeLessThanOrEqual(way[index - 1]);
      expect(way[index - 1] - light).toBeLessThan(0.05);
    }
  });

  it('lights the middle of a slim tower as fully', () => {
    const [middle] = falls([[-8, -HALF], [8, -HALF], [8, HALF], [-8, HALF]], [0, 0]);
    expect(middle).toBeGreaterThan(0.9);
  });
});

describe('createSpotlight', () => {
  /** Follows what the reader points at, so many seconds each, and tells after each how far the lights have come. */
  function follow(still: boolean, ...pointed: readonly (readonly [id: string | null, seconds: number])[]) {
    let pictures = 0;
    const spotlight = createSpotlight({ texture: () => { pictures += 1; return texture; } } as Partial<Device> as Device, square, { grainMap: texture, scene: texture }, still);
    const shown = pointed.map(([id, seconds]) => {
      const lights: number[] = [];
      const draw = ((call) => { if (call.pipeline === 'spotlight') lights.push((call.numbers as { come: number }).come); }) as Draw;
      const frame: Frame = { look, now: 0, clock: 100, seconds, pan: [0, 0], pointed: id, chosen: new Set(), passing: false };
      spotlight.paint(draw, frame);
      return lights;
    });
    return { shown, pictures };
  }

  it('comes slowly, stays, and goes slowly', () => {
    const { shown: [begins, grows, stays, goes, gone] } = follow(false, ['luoyang', 0.1], ['luoyang', 0.1], ['luoyang', 5], [null, 0.1], [null, 5]);
    expect(begins[0]).toBeGreaterThan(0);
    expect(grows[0]).toBeGreaterThan(begins[0]);
    expect(stays).toEqual([1]);
    expect(goes[0]).toBeGreaterThan(0.5);
    expect(gone).toEqual([]);
  });

  it('lets go of one place while it comes to the next', () => {
    const { shown: [, both] } = follow(false, ['luoyang', 5], ['qianzhen', 0.1]);
    expect(both).toHaveLength(2);
    expect(both[0]).toBeGreaterThan(both[1]);
  });

  it('is there or gone at once where nothing moves by itself', () => {
    expect(follow(true, ['luoyang', 0], [null, 0]).shown).toEqual([[1], []]);
  });

  it('makes the picture of a place only once', () => {
    expect(follow(false, ['luoyang', 5], [null, 5], ['luoyang', 5]).pictures).toBe(1);
  });
});
