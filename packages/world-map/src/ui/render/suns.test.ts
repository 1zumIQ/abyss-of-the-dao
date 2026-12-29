import { describe, expect, it, vi } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { changedBy } from '../art/lands';
import { SUNS_PICTURES } from '../art/pictures';
import { LEFT, MIDDLE, RIGHT, type Sun } from '../art/suns';
import { createPilgrimage } from '../life/suns';
import type { Mesh } from './device';
import { lookAt, type Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { createSuns } from './suns';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const canvas = { width: 1440, height: 900, ratio: 1 };
const GOLDEN = [SUNS_PICTURES.giant, SUNS_PICTURES.melt, SUNS_PICTURES.arms].map(({ key }) => key);

/** A visit in which these suns are touched, one every seven seconds, up to a moment. */
function visit(suns: readonly Sun[], until: number) {
  const { story, press, course } = createPilgrimage();
  const palette: Partial<Palette> = { mesh: () => mesh, quad: mesh, blank: texture, show: () => ({ texture, since: 0, clock: 0 }), surroundings: {} as Palette['surroundings'] };
  const drawing = createSuns(palette as Palette, story);
  const frame = (scale: number, [east, north]: readonly [number, number]): Frame => ({
    stage: canvas, look: lookAt({ east, north, scale }, canvas), now: 9000, clock: 0, pointed: null, pointer: null, pressed: {}, changed: changedBy([]), ...AT_REST, awake: { suns: until },
  });
  for (let since = 0, next = 0; since <= until; since += 1 / 60) {
    if (next < suns.length && since >= 7 * next) press({ part: suns[next++], since: since || undefined });
    course.visible([0, 7000, 1600, 8400], .7);
    course.update(since);
  }
  return {
    drawn(scale: number, at: readonly [number, number] = [856, 7680]) {
      const draw = vi.fn<Draw>();
      drawing.paint?.(draw, frame(scale, at), [], 0);
      return draw.mock.calls.map(([call]) => call);
    },
    taken: () => (drawing.needs?.(frame(.7, [856, 7680]), true)?.pictures ?? []).map(({ key }) => key),
  };
}

describe('the light of the three suns', () => {
  it('goes as gently as the pilgrim does when the reader draws back', () => {
    const { drawn } = visit([LEFT], 6);
    const numbers = (scale: number) => drawn(scale).flatMap(({ numbers: all }) => 'suns' in all ? [all.dusk, all.suns[5]] : 'disc' in all && all.covers ? [Math.max(0, 2 - Math.hypot(...all.disc))] : []) as number[];
    const [near, ...farther] = [.3, .15, .11, .085].map(numbers);
    expect(near.every((value) => value > .05)).toBe(true);
    let before = near;
    for (const now of farther) {
      expect(now.every((value, index) => value < before[index])).toBe(true);
      before = now;
    }
    expect(Math.max(...before)).toBeLessThan(.05);
    expect(drawn(.08)).toEqual([]);
  });

  it('is not drawn where a reader who has gone elsewhere cannot see it', () => {
    const { drawn } = visit([LEFT], 6);
    expect(drawn(.7).some(({ pipeline }) => pipeline === 'daylight')).toBe(true);
    expect(drawn(.7, [-1000, 0])).toEqual([]);
  });
});

it('takes the pictures of the golden figure once two of the suns are praised', () => {
  const golden = (suns: readonly Sun[], until: number) => visit(suns, until).taken().filter((key) => GOLDEN.includes(key));
  expect([golden([LEFT], 6), golden([LEFT, LEFT], 12)]).toEqual([[], []]);
  expect(golden([LEFT, RIGHT], 8)).toEqual(GOLDEN);
  expect(golden([LEFT, RIGHT, MIDDLE], 40)).toEqual(GOLDEN);
});
