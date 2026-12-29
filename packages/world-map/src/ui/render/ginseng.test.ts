import { describe, expect, it, vi } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { changedBy } from '../art/lands';
import { GINSENG } from '../art/ginseng';
import { GINSENG_PICTURES } from '../art/pictures';
import { createStone } from '../life/ginseng';
import type { Mesh } from './device';
import { createGinseng } from './ginseng';
import { lookAt, type Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
type Name = keyof typeof GINSENG_PICTURES;
const untouched = changedBy([]);
/** The names of pictures, in alphabetical order. */
const namesOf = (pictures: readonly Readonly<{ key: string }>[] = []) => {
  return pictures.map(({ key }) => NAMES.get(key)).sort();
};
const NAMES = new Map(Object.entries(GINSENG_PICTURES).map(([name, { key }]) => [key, name as Name]));

function begin(ratio = 2) {
  const canvas = { width: 1440 * ratio, height: 900 * ratio, ratio };
  let came: Partial<Record<Name, number>> = {};
  const stone = createStone();
  const palette: Partial<Palette> = { mesh: () => mesh, quad: mesh, show: ({ key }) => ({ texture, since: came[NAMES.get(key)!] ?? 0, clock: 0 }), surroundings: { grainMap: texture } as Palette['surroundings'] };
  const ginseng = createGinseng(palette as Palette, false, stone.story);
  /** A view with so many pixels of the canvas to a map unit. */
  const at = (scale: number, since?: number): Frame => ({
    stage: canvas, look: lookAt({ east: 3036, north: -284, scale: scale / canvas.ratio }, canvas), now: 0, clock: 0, pointed: 'ginseng', pointer: null, pressed: {}, changed: untouched, ...AT_REST,
    awake: since === undefined ? {} : { ginseng: since },
  });
  return {
    stone, at, draws: ginseng.draws,
    /** What is drawn in one frame with so many CSS pixels to a map unit, where all pictures but these came long ago. */
    drawn(scale: number, { now = 9000, awake, since = {} }: { now?: number; awake?: number; since?: typeof came } = {}) {
      came = since;
      const draw = vi.fn<Draw>();
      ginseng.paint?.(draw, { ...at(scale * ratio, awake), now }, [], 0);
      return draw.mock.calls.map(([call]) => call);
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

  it('is asked for once somebody stays over it, and what the next lift takes as soon as the stone is up', () => {
    const { stone, taken } = begin();
    const [first, second] = [['dust', 'far', 'first', 'rest'], ['dust', 'far', 'first', 'later', 'rest']];
    expect(taken(undefined, false)).toEqual([]);
    expect(taken()).toEqual(first);
    stone.press({ since: 0, held: true });
    // The first lift only waits for its own.
    expect([taken(0), taken(.1)]).toEqual([first, second]);
    stone.loosen(true, 4);
    expect(taken(4.1)).toEqual(second);
    stone.press({ since: 7, held: true });
    expect(taken(7.1)).toEqual(['dust', 'far', 'first', 'later', 'props', 'rest']);
    stone.loosen(true, 11);
    stone.course.end();
    expect(taken()).toEqual(['dust', 'far', 'first', 'later', 'props', 'rest']);
  });
});

describe('what is drawn of the stone by the pool', () => {
  it.each([1, 2])('is there as a whole for whoever can take hold of it, with %i pixels of the screen to one of the page', (ratio) => {
    const answers = GINSENG.meantFrom / (GINSENG.bounds[2] - GINSENG.bounds[0]);
    const { drawn } = begin(ratio);
    expect(drawn(answers).find(({ pipeline }) => pipeline === 'thing')?.numbers).toMatchObject({ opacity: 1 });
  });

  it('leaves out the small shore once a finer one hides it, and shows it until then', () => {
    const { drawn } = begin();
    const shores = (now: number, since: Partial<Record<Name, number>> = {}) => drawn(11, { now, since }).filter(({ pipeline }) => pipeline === 'shore').length;
    expect(shores(9000)).toBe(2);
    expect(shores(9000, { land: 8950, bank: 8950 })).toBe(3);
  });

  it('has all its shaders in the list that the driver makes before anything goes on', () => {
    const { stone, drawn, draws = [] } = begin();
    const seen = new Set<string>();
    for (let visit = 0; visit < 4; visit += 1) {
      const from = 20 * visit;
      stone.press({ since: from, held: true });
      for (let since = from; since < from + 19; since += .05) {
        if (since >= from + 7) stone.loosen(true, since);
        for (const { pipeline } of drawn(11, { awake: since })) seen.add(pipeline);
      }
    }
    expect(seen).toEqual(new Set(draws));
  });
});
