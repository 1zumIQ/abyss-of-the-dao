import { describe, expect, it, vi } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { changedBy } from '../art/lands';
import { GINSENG_PICTURES } from '../art/pictures';
import { createStone } from '../life/ginseng';
import type { Mesh } from './device';
import { createGinseng } from './ginseng';
import { lookAt, type Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const canvas = { width: 2880, height: 1800, ratio: 2 };
const untouched = changedBy([]);
/** The names of pictures, in alphabetical order. */
const namesOf = (pictures: readonly Readonly<{ key: string }>[] = []) => {
  const names = new Map(Object.entries(GINSENG_PICTURES).map(([name, { key }]) => [key, name]));
  return pictures.map(({ key }) => names.get(key)).sort();
};

function begin() {
  const stone = createStone();
  const palette: Partial<Palette> = { mesh: () => mesh, quad: mesh, show: () => ({ texture, since: 0, clock: 0 }), surroundings: { grainMap: texture } as Palette['surroundings'] };
  const ginseng = createGinseng(palette as Palette, false, stone.story);
  /** A view with so many pixels of the canvas to a map unit. */
  const at = (scale: number, since?: number): Frame => ({
    stage: canvas, look: lookAt({ east: 3036, north: -284, scale: scale / canvas.ratio }, canvas), now: 0, clock: 0, pointed: 'ginseng', pointer: null, pressed: {}, changed: untouched, ...AT_REST,
    awake: since === undefined ? {} : { ginseng: since },
  });
  return {
    stone, at, draws: ginseng.draws,
    /** What is drawn in so many frames of the same view, once all of it has faded in: by its pipeline, and how far to the right. */
    painted(scale: number, frames: number) {
      const draw = vi.fn<Draw>();
      for (let i = 0; i < frames; i += 1) ginseng.paint?.(draw, { ...at(scale), now: 9000 }, [], 0);
      return draw.mock.calls.map(([{ pipeline, numbers }]) => {
        const spot: unknown = 'area' in numbers ? numbers.area : 'foot' in numbers ? numbers.foot : 'origin' in numbers ? numbers.origin : undefined;
        return { pipeline, east: Array.isArray(spot) ? Number(spot[0]) : 0 };
      });
    },
    lying: (scale: number) => ginseng.asleep?.(at(scale).look, untouched) ?? [],
    resting: (scale: number) => namesOf(ginseng.asleep?.(at(scale).look, untouched)),
    taken: (since?: number, stays = true) => namesOf(ginseng.needs?.(at(30, since), stays)?.pictures),
  };
}

describe('what the stone by the pool loads', () => {
  it('is little for a quiet map, and finer paint only for whoever comes closer than the tiles are made for', () => {
    const { resting } = begin();
    expect(resting(.5)).toEqual([]);
    expect(resting(2)).toEqual(['far', 'lie']);
    expect(resting(4.35)).toEqual(['far', 'lie', 'rest']);
    expect(resting(12)).toEqual(['bank', 'far', 'land', 'lie', 'rest']);
    // Close up nothing is seen of the land around any more.
    expect(resting(44)).toEqual(['bank', 'far', 'lie', 'rest']);
  });

  it('comes in whole blocks of four pixels wherever it is kept packed, however small', () => {
    const { lying } = begin();
    for (let scale = .75; scale < 45; scale *= 1.1) {
      // All of the ground is half as wide again as it is high.
      for (const { keeping, width = NaN } of lying(scale)) if (keeping === 'packed') expect(width % 12, `${width} pixels at ${scale.toFixed(2)}`).toBe(0);
    }
  });

  it('is asked for once somebody stays over it, visit by visit', () => {
    const { stone, taken } = begin();
    expect(taken(undefined, false)).toEqual([]);
    expect(taken()).toEqual(['dust', 'far', 'first', 'rest']);
    stone.press({ since: 0, held: true });
    stone.loosen(true, 4);
    // Nothing may stop the stone in the air, so what the next visit takes has to wait for the silence.
    expect(taken(4.1)).toEqual(['dust', 'far', 'first', 'rest']);
    expect(taken(6)).toEqual(['dust', 'far', 'first', 'later', 'rest']);
    stone.press({ since: 7, held: true });
    stone.loosen(true, 11);
    expect(taken(15)).toEqual(['dust', 'far', 'first', 'later', 'props', 'rest']);
    stone.course.end();
    expect(taken()).toEqual(['dust', 'far', 'first', 'later', 'props', 'rest']);
  });
});

describe('the shaders of the stone by the pool', () => {
  it('have all been drawn with out of sight before anybody who has come close lifts it', () => {
    const { painted, draws } = begin();
    const all = painted(30, 6);
    expect(new Set(all.map(({ pipeline }) => pipeline))).toEqual(new Set(draws));
    const later = all.filter(({ pipeline }) => !['shore', 'rootLeaves', 'thing'].includes(pipeline));
    expect(later).toHaveLength(6);
    expect(Math.min(...later.map(({ east }) => east))).toBeGreaterThan(canvas.width);
  });

  it('are left alone by whoever only looks at the map', () => {
    const { painted } = begin();
    expect(new Set(painted(4.35, 6).map(({ pipeline }) => pipeline))).toEqual(new Set(['shore', 'rootLeaves', 'thing']));
  });
});
