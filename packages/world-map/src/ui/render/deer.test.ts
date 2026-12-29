import { describe, expect, it } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { SCENES } from '../art/deer';
import type { Playing } from '../art/films';
import type { Land } from '../art/ground';
import { changedBy } from '../art/lands';
import { DEER_PICTURES } from '../art/pictures';
import { actOf, DARKENS, STANDS, wakesFor } from '../life/deer';
import { createDeer } from './deer';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { lookAt, type Frame } from './look';
import type { Numbers, Pipeline } from './pipelines';
import type { Draw } from './recorder';


const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const keysOf = (pictures: readonly Readonly<{ key: string }>[] = []) => new Set(pictures.map(({ key }) => key));
const largest = (pictures: readonly Readonly<{ width?: number }>[] = []) => Math.max(...pictures.map(({ width = 0 }) => width));
/** The seconds from which on and up to which the beast moves in each film. Before and after that it is at rest there. */
const MOVES: Readonly<Partial<Record<string, readonly [from: number, to: number]>>> = { rise: [0, 10.3], lie: [0, 7.8], wake: [0.55, 7.9] };
const canvas = { width: 1600, height: 1200, ratio: 1 };

/** The painter with all its pictures there, and moments at which it paints. */
function begin() {
  let played: Playing[] = [];
  const deer = createDeer({
    mesh: () => mesh, quad: mesh, rectangle: mesh, blank: texture, show: () => ({ texture, since: 0, clock: 0 }),
    surroundings: { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture },
    films: { show: (playing) => { played.push(playing); return { picture: texture, next: texture, share: 0 }; } },
  });
  const at = (clock: number, { near = false, land = 'untouched', since, scale = 0.4, on = canvas }: { near?: boolean; land?: Land; since?: number; scale?: number; on?: typeof canvas } = {}): Frame => (
    { stage: on, look: lookAt({ east: 4640, north: 1800, scale }, on), now: clock * 1000, clock, pointed: near ? 'deer' : null, pointer: null, pressed: {}, changed: changedBy(land === 'changed' ? ['deer'] : []), ...AT_REST, awake: since === undefined ? {} : { deer: since } }
  );
  const drawnBy = (paint: Drawing['paint'], frame: Frame) => {
    const drawn: { pipeline: Pipeline; numbers: unknown }[] = [];
    paint?.((({ pipeline, numbers }) => { drawn.push({ pipeline, numbers }); }) as Draw, frame, [], 0);
    return drawn;
  };
  return {
    deer, at,
    painted(frame: Frame) {
      deer.needs?.(frame, false);
      return drawnBy(deer.paint, frame);
    },
    laid: (frame: Frame) => drawnBy(deer.ground, frame).map(({ numbers }) => (numbers as Numbers<'renewed'>).opacity),
    /** The films that showed in what was painted since the last time. */
    films() { const all = played; played = []; return all; },
  };
}

describe('what it rises with', () => {
  it('is asked for only once somebody stays over it', () => {
    const { deer, at } = begin();
    expect(deer.needs?.(at(10, { near: true }), false)).toBeUndefined();
    expect(keysOf(deer.needs?.(at(10, { near: true }), true)?.pictures)).toEqual(keysOf(Object.values(DEER_PICTURES)));
  });

  // The first time the camera draws back to show all of it, and nobody sees it from closer than that.
  it('is as large as the camera will show it the first time, from however close the reader comes', () => {
    const { deer, at } = begin();
    const [far, close] = [0.05, 3].map((scale) => deer.needs?.(at(10, { near: true, scale }), true));
    expect(close).toEqual(far);
    const phone = deer.needs?.(at(10, { near: true, scale: 3, on: { width: 780, height: 1688, ratio: 2 } }), true);
    expect(largest(phone?.pictures)).toBeLessThan(largest(close?.pictures));
  });

  it('is as fine as the reader sees it later, when the camera stays with them', () => {
    const { deer, at } = begin();
    const [far, close] = [0.05, 3].map((scale) => deer.needs?.(at(10, { near: true, scale, land: 'changed' }), true));
    expect(largest(close?.pictures)).toBeGreaterThan(largest(far?.pictures));
    expect(close?.films?.[0].width).toBeGreaterThan(far?.films?.[0].width ?? NaN);
  });

  it('is the land without it as well where it has slept, for that comes from under it', () => {
    const { deer, at } = begin();
    const [untouched, changed] = (['untouched', 'changed'] as const).map((land) => deer.needs?.(at(10, { land, since: 0, scale: 0.1 }), false));
    expect([untouched?.waits, changed?.waits]).toEqual([true, true]);
    const beneath = (changed?.pictures ?? []).filter(({ key }) => !keysOf(Object.values(DEER_PICTURES)).has(key));
    expect(beneath.length).toBeGreaterThan(0);
    expect(new Set(beneath.map(({ key }) => key.split('/')[1]))).toEqual(new Set(['tiles']));
  });

  // In the coarser files it is 960 pixels wide.
  it.each([
    ['a phone', { width: 780, height: 1688, ratio: 2 }, 806], ['a small window', { width: 1280, height: 800, ratio: 1 }, 871], ['a desktop', { width: 1920, height: 1080, ratio: 1 }, 1176], ['a dense laptop', { width: 2880, height: 1800, ratio: 2 }, 1959], ['the same laptop with its page zoomed', { width: 2880, height: 1800, ratio: 3 }, 1959],
  ])('has films as fine as one can see on %s', (_, on, width) => {
    const { deer, at } = begin();
    const [film] = deer.needs?.(at(10, { near: true, scale: 0.1, on }), true)?.films ?? [];
    expect(film).toMatchObject({ film: 'deer-rise', at: -1 });
    expect(film.width).toBeCloseTo(width, -1);
  });
});

describe('the beast', () => {
  it.each([['untouched', 'rise'], ['changed', 'wake']] as const)('rises from the %s land in the film %s, stands, and lies down', (land, scene) => {
    const { at, painted, films } = begin();
    painted(at(100, { land, since: DARKENS + 3 }));
    expect(films()).toEqual([{ film: `deer-${scene}`, at: 3 }]);
    const stands = DARKENS + SCENES[scene];
    expect(painted(at(110, { land, since: stands + 2 })).map(({ pipeline }) => pipeline)).toEqual(expect.arrayContaining(['standing', 'gaze', 'pollen']));
    expect(films()).toEqual([]);
    painted(at(120, { land, since: stands + STANDS + 4 }));
    expect(films()).toEqual([{ film: 'deer-lie', at: expect.closeTo(4) as number }]);
  });

  it('lays the broken land over the map while it is up, and takes it away when the map shows the new one itself', () => {
    const { at, laid } = begin();
    const lies = (since: number) => laid(at(100, { since })).length;
    expect(lies(DARKENS / 2)).toBe(0);
    expect(lies(DARKENS + 5)).toBe(1);
    expect(lies(DARKENS + SCENES.rise + STANDS + 3)).toBe(2);
    expect(lies(wakesFor('untouched') - 0.1)).toBe(0);
  });

  it.each(['untouched', 'changed'] as const)('shows one picture of it alone while it moves, and hands over only while it is at rest, once it has risen from the %s land', (from) => {
    const { at, painted, laid } = begin();
    const moments = Array.from({ length: Math.floor((wakesFor(from) - DARKENS) * 30) }, (_, index) => {
      const since = DARKENS + (index + 0.5) / 30;
      const [frame, act] = [at(100, { land: from, since }), actOf({ since, from })];
      const drawn = painted(frame);
      const opacitiesOf = (name: 'body' | 'standing') => drawn.filter(({ pipeline }) => pipeline === name).map(({ numbers }) => (numbers as Numbers<typeof name>).opacity).filter((opacity) => opacity > 0);
      const [standing, shows] = [opacitiesOf('standing')[0] ?? 0, [...opacitiesOf('body'), ...opacitiesOf('standing')]];
      const [begins, ends] = MOVES[act?.name ?? ''] ?? [Infinity, Infinity];
      return { act, standing, shows, lands: laid(frame), moves: act !== undefined && act.time > begins && act.time < ends };
    });
    // Nothing is there, or gone, from one moment to the next.
    const cuts = moments.slice(1).filter(({ standing }, index) => Math.abs(standing - moments[index].standing) > 0.3);
    expect(cuts).toEqual([]);
    const moving = moments.filter(({ moves }) => moves);
    expect(moving.length).toBeGreaterThan(400);
    expect(moving.filter(({ shows, lands }) => shows.length !== 1 || [...shows, ...lands].some((opacity) => opacity < 1))).toEqual([]);
    // The map itself shows it only where it has slept, and once it has lain down.
    const byItself = moments.filter(({ act }) => act?.name !== 'dawns' && (act?.name !== 'wake' || act.time > (MOVES.wake?.[0] ?? 0)));
    expect(byItself.filter(({ shows }) => Math.max(...shows) < 1)).toEqual([]);
  });

  it('has the land rise with its breath, and the wind fall silent when somebody comes near', () => {
    const { deer, at } = begin();
    const heaved = Array.from({ length: 20 }, (_, second) => deer.moves(at(second)).breath[0]);
    expect(Math.max(...heaved) - Math.min(...heaved)).toBeGreaterThan(5);
    deer.moves(at(30, { near: true }));
    expect(deer.moves(at(32, { near: true })).breath[2]).toBe(1);
  });

  it.each(['untouched', 'changed'] as const)('opens its eye under the water of the %s land when somebody comes near', (land) => {
    const { at, painted } = begin();
    const open = (frame: Frame) => painted(frame).filter(({ pipeline }) => pipeline === 'gaze').map(({ numbers }) => (numbers as Numbers<'gaze'>).open);
    expect(open(at(10, { land }))).toEqual([]);
    open(at(11, { land, near: true }));
    expect(open(at(16, { land, near: true }))).toEqual([1]);
  });
});
