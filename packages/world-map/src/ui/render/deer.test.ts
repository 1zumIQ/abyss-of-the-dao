import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENES, type Land } from '../art/deer';
import { BEAST_PICTURES, filmsOf, type FilmFile, type Picture } from '../art/index';
import { actOf, DARKENS, landUnder, STANDS, wakesFor, type Awake } from '../life/deer';
import { contentsOf } from './contents';
import { createBeast } from './deer';
import type { Film } from './film';
import { lookAt, type Frame } from './look';
import type { Numbers, Pipeline } from './pipelines';

/** What this browser can decode, which films are loaded, and the last time that each of them showed. */
let decodes = true;
let ready = true;
let keepsUp = true;
const playing = new Map<string, number>();
vi.mock('./film', () => ({
  playable: (files: readonly FilmFile[]) => Effect.sync(() => (decodes ? files[0] : undefined)),
  createFilm: (_life: unknown, { url }: FilmFile): Film => {
    playing.set(url, -1);
    return { get ready() { return ready; }, show(time) { playing.set(url, time); return keepsUp; } };
  },
}));

const texture = { release() {} };
const screen = { ...texture, show() {} };
const keysOf = (pictures: readonly Readonly<{ key: string }>[]) => new Set(pictures.map(({ key }) => key));
const ITS_OWN = keysOf(Object.values(BEAST_PICTURES));
/** The seconds from which on and up to which the beast moves in each film. Before and after that it is at rest there. */
const MOVES = { rise: [0, 10.3], lie: [0, 7.8], wake: [0.55, 7.9] } as const satisfies Record<keyof typeof SCENES, unknown>;
const largest = (pictures: readonly Readonly<{ width?: number }>[]) => Math.max(...pictures.map(({ width = 0 }) => width));

describe('the beast', () => {
  const life = { current: createLifetime(liveRunner) };
  /** One over which somebody can stay, and moments at which it is seen. */
  function begin({ still = false, shows = true, holds = () => true }: { still?: boolean; shows?: boolean; holds?: (picture: Picture) => boolean } = {}) {
    const beast = createBeast({ mesh: () => ({ kind: 'mesh' }), screen: shows ? () => screen : undefined }, life.current, { kind: 'mesh' }, { grainMap: texture, scene: texture, air: texture, front: texture }, { show: () => ({ texture, since: 0, clock: 0 }), holds }, still);
    const at = (clock: number, { near = false, land = 'untouched', awake, scale = 0.4 }: { near?: boolean; land?: Land; awake?: Awake; scale?: number } = {}): Frame => ({
      look: lookAt({ east: 4640, north: 1800, scale }, { width: 1600, height: 1200, ratio: 1 }), now: clock * 1000, seconds: 1 / 60, clock, pan: [0, 0], pointed: near ? 'deer' : null, woken: new Map(), beast: { land, awake }, chosen: new Set(), moving: false, passing: false,
      stage: { width: 1600, height: 1200 }, signage: { signs: [], grown: 0, mini: false, small: false, told: null },
    });
    const painted = (frame: Frame) => {
      const drawn: { pipeline: Pipeline; numbers: unknown }[] = [];
      beast.paint(({ pipeline, numbers }) => { drawn.push({ pipeline, numbers }); }, frame);
      return drawn;
    };
    /** So many seconds after somebody woke it, once it is known what the browser can decode. */
    const woken = async (since: number, from: Land = 'untouched') => {
      const frame = at(100 + since, { land: 'changed', awake: { since, from } });
      beast.rouse(frame.look, from);
      await vi.waitFor(() => { beast.paint(() => {}, at(100, { land: 'changed', awake: { since: 0, from } })); expect(playing.size).toBeGreaterThan(0); });
      return frame;
    };
    return { beast, at, painted, woken };
  }
  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [decodes, ready, keepsUp] = [true, true, true];
    playing.clear();
  });
  afterEach(() => { life.current.close(); });

  it('asks for what it rises with only once somebody stays over it', () => {
    const { beast, at } = begin();
    expect(beast.wants(at(10))).toEqual([]);
    expect(beast.wants(at(11, { near: true }))).toEqual([]);
    expect(keysOf(beast.wants(at(13, { near: true })))).toEqual(ITS_OWN);
    // Whoever comes back later has only just come.
    beast.wants(at(20));
    expect(beast.wants(at(21, { near: true }))).toEqual([]);
  });

  it('asks for it no larger than the reader will see it', () => {
    const { beast, at } = begin();
    const [far, close] = [0.05, 3].map((scale) => {
      const frame = at(10, { near: true, scale });
      beast.rouse(frame.look, 'untouched');
      return beast.wants(frame);
    });
    expect(largest(far)).toBeLessThan(largest(close));
  });

  it('can be woken once its pictures and its first film are there', async () => {
    const { beast, at } = begin();
    ready = false;
    const { look } = at(10);
    beast.rouse(look, 'untouched');
    beast.wants(at(10, { near: true }));
    await vi.waitFor(() => { beast.wants(at(10, { near: true })); expect(playing.size).toBe(1); });
    expect(beast.rouse(look, 'untouched')).toBe(false);
    ready = true;
    expect(beast.rouse(look, 'untouched')).toBe(true);
  });

  it('waits for the land without it where it has slept, for that comes from under it', async () => {
    const isLand = ({ key }: Picture) => key.startsWith('./tiles/');
    const { beast, at } = begin({ holds: (picture) => !isLand(picture) });
    const [frame, { look }] = [at(10, { near: true, land: 'changed' }), at(10)];
    beast.rouse(look, 'changed');
    await vi.waitFor(() => { expect(beast.wants(frame).some(isLand)).toBe(true); expect(playing.size).toBe(1); });
    expect(beast.rouse(look, 'changed')).toBe(false);
    expect(beast.rouse(look, 'untouched')).toBe(true);
  });

  it.each(['untouched', 'changed'] as const)('keeps both lands loaded for as long as it is up from the %s one', async (from) => {
    const { beast, at, woken } = begin();
    await woken(DARKENS, from);
    for (let since = 0.1; since < wakesFor(from); since += 0.5) {
      const frame = at(100, { land: 'changed', awake: { since, from } });
      const wanted = keysOf([...beast.wants(frame), ...contentsOf(frame.look, false, landUnder({ since, from })).tiles]);
      for (const land of ['untouched', 'changed'] as const) expect(contentsOf(frame.look, false, land).tiles.filter(({ key }) => !wanted.has(key)), `${land} after ${since} seconds`).toEqual([]);
    }
  });

  it('sleeps on where the browser can decode none of its films', async () => {
    decodes = false;
    const { beast, at } = begin();
    expect(beast.able).toBe(true);
    beast.rouse(at(10).look, 'untouched');
    await vi.waitFor(() => { expect(beast.able).toBe(false); });
    expect(beast.wants(at(13, { near: true }))).toEqual([]);
  });

  it('sleeps on where the browser gives no film to its graphics', () => {
    const { beast, at } = begin({ shows: false });
    expect(beast.able).toBe(false);
    expect(beast.wants(at(10, { near: true })).concat(beast.wants(at(13, { near: true })))).toEqual([]);
    expect(playing.size).toBe(0);
  });

  it.each([['untouched', 'rise'], ['changed', 'wake']] as const)('rises from the %s land in the film %s, stands, and lies down', async (from, scene) => {
    const { painted, woken } = begin();
    const urlOf = (name: keyof typeof SCENES) => filmsOf(name, 'small').concat(filmsOf(name, 'large')).map(({ url }) => url).find((url) => playing.has(url)) ?? '';
    painted(await woken(DARKENS + 3, from));
    expect(playing.get(urlOf(scene))).toBeCloseTo(3);
    const stands = DARKENS + SCENES[scene] + 2;
    expect(painted(await woken(stands, from)).map(({ pipeline }) => pipeline)).toEqual(expect.arrayContaining(['standing', 'gaze', 'pollen']));
    painted(await woken(stands - 2 + STANDS + 4, from));
    expect(playing.get(urlOf('lie'))).toBeCloseTo(4);
  });

  it.each([
    ['a phone', { width: 1170, height: 2532, ratio: 3 }, 'small'], ['a small window', { width: 1280, height: 800, ratio: 1 }, 'small'], ['a desktop', { width: 1920, height: 1080, ratio: 1 }, 'large'], ['a dense laptop', { width: 2880, height: 1800, ratio: 2 }, 'large'],
  ] as const)('plays the films on %s as finely as one can see there', async (_, canvas, size) => {
    const { beast, at } = begin();
    const frame: Frame = { ...at(10, { near: true }), look: lookAt({ east: 4640, north: 1800, scale: 0.1 }, canvas) };
    beast.rouse(frame.look, 'untouched');
    await vi.waitFor(() => { beast.wants(frame); expect(playing.size).toBe(1); });
    expect(filmsOf('rise', size).map(({ url }) => url)).toContain([...playing.keys()][0]);
    expect(filmsOf('rise', size === 'small' ? 'large' : 'small')[0].url).not.toBe([...playing.keys()][0]);
  });

  it('tells when its film has fallen behind, so that everything about it can wait', async () => {
    const { beast, painted, woken } = begin();
    keepsUp = false;
    painted(await woken(DARKENS + 3));
    expect(beast.late).toBe(true);
    keepsUp = true;
    painted(await woken(DARKENS + 3));
    expect(beast.late).toBe(false);
  });

  it('lays the broken land over the map while it is up, and takes it away when the map shows the new one itself', async () => {
    const { beast, woken } = begin();
    const lies = async (since: number) => beast.renewed(await woken(since)).length;
    expect(await lies(DARKENS / 2)).toBe(0);
    expect(await lies(DARKENS + 5)).toBe(1);
    expect(await lies(DARKENS + SCENES.rise + STANDS + 3)).toBe(2);
    expect(await lies(wakesFor('untouched') - 0.1)).toBe(0);
  });

  it.each(['untouched', 'changed'] as const)('shows one picture of it alone while it moves, and hands over only while it is at rest, once it has risen from the %s land', async (from) => {
    const { beast, at, painted, woken } = begin();
    await woken(DARKENS, from);
    const moments = Array.from({ length: Math.floor((wakesFor(from) - DARKENS) * 30) }, (_, index) => {
      const awake = { since: DARKENS + (index + 0.5) / 30, from };
      const [frame, act] = [at(100, { land: 'changed', awake }), actOf(awake)];
      const drawn = painted(frame);
      const opacitiesOf = (name: 'film' | 'standing') => drawn.filter(({ pipeline }) => pipeline === name).map(({ numbers }) => (numbers as Numbers<typeof name>).opacity).filter((opacity) => opacity > 0);
      const [standing, shows] = [opacitiesOf('standing')[0] ?? 0, [...opacitiesOf('film'), ...opacitiesOf('standing')]];
      const [begins, ends] = act && act.name in MOVES ? MOVES[act.name as keyof typeof MOVES] : [Infinity, Infinity];
      return { act, standing, shows, lands: beast.renewed(frame).map(({ numbers }) => numbers.opacity), moves: act !== undefined && act.time > begins && act.time < ends };
    });
    // Nothing is there, or gone, from one moment to the next.
    const cuts = moments.slice(1).filter(({ standing }, index) => Math.abs(standing - moments[index].standing) > 0.3);
    expect(cuts).toEqual([]);
    const moving = moments.filter(({ moves }) => moves);
    expect(moving.length).toBeGreaterThan(400);
    expect(moving.filter(({ shows, lands }) => shows.length !== 1 || [...shows, ...lands].some((opacity) => opacity < 1))).toEqual([]);
    // The map itself shows it only where it has slept, and once it has lain down.
    const byItself = moments.filter(({ act }) => act?.name !== 'dawns' && (act?.name !== 'wake' || act.time > MOVES.wake[0]));
    expect(byItself.filter(({ shows }) => Math.max(...shows) < 1)).toEqual([]);
  });

  it('has the land rise with its breath, and the wind fall silent when somebody comes near', () => {
    const { beast, at } = begin();
    const heaved = Array.from({ length: 20 }, (_, second) => beast.land(at(second)).breath[0]);
    expect(Math.max(...heaved) - Math.min(...heaved)).toBeGreaterThan(5);
    beast.land(at(30, { near: true }));
    expect(beast.land(at(32, { near: true })).breath[2]).toBe(1);
  });

  it.each(['untouched', 'changed'] as const)('opens its eye under the water of the %s land when somebody comes near', (land) => {
    const { at, painted } = begin();
    const open = (frame: Frame) => painted(frame).filter(({ pipeline }) => pipeline === 'gaze').map(({ numbers }) => (numbers as Numbers<'gaze'>).open);
    expect(open(at(10, { land }))).toEqual([]);
    open(at(11, { land, near: true }));
    expect(open(at(16, { land, near: true }))).toEqual([1]);
  });

  it('lies still for a reader who wants nothing to move', () => {
    const { beast, at, painted } = begin({ still: true });
    const near = at(5, { near: true });
    expect(beast.land(near)).toMatchObject({ breath: [0, 0, 0], lifts: [0, 0, 0] });
    expect(beast.wants(near)).toEqual([]);
    expect(painted(near)).toEqual([]);
  });
});
