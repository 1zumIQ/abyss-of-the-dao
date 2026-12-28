import type { Point } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { FIRST_BANNER, GAP } from '../art/army';
import { FILMS, type Playing } from '../art/films';
import { holds, type Land } from '../art/ground';
import { changedBy } from '../art/lands';
import { ARMY_PICTURES } from '../art/pictures';
import { ARMY_COURSE, FALL, FALL_FROM, LIGHT } from '../life/army';
import { FIRST_MOON } from '../life/moons';
import { createArmy } from './army';
import type { Mesh, Rows } from './device';
import { lookAt } from './look';
import type { WonderFrame, WonderPainter } from './painter';
import type { Numbers, Pipeline } from './pipelines';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const keysOf = (pictures: readonly Readonly<{ key: string }>[] = []) => pictures.map(({ key }) => key);
const changedTile = /changed\/army\/tiles/;

/** The painter with all its pictures there, and moments at which it paints. */
function begin() {
  const played: Playing[] = [];
  const made: Rows[] = [];
  const army = createArmy({
    mesh: (...rows) => { made.push(...rows.filter((row) => row !== undefined)); return mesh; }, quad: mesh, rectangle: mesh, blank: texture, show: () => ({ texture, since: -1000, clock: 0 }),
    surroundings: { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture },
    films: { show: (playing) => { played.push(playing); return { picture: texture, next: texture, share: 0 }; } },
  });
  const at = (clock: number, { near = false, land = 'untouched', since, spot = [-770, 1550], hand = [-770, 1550] }: { near?: boolean; land?: Land; since?: number; spot?: Point; /** Where the pointer is, and was at the press. */ hand?: Point } = {}): WonderFrame => ({
    look: lookAt({ east: spot[0], north: spot[1], scale: 2 }, { width: 1600, height: 1000, ratio: 1 }), now: clock * 1000, clock, pointed: near ? 'army' : null, pointer: near ? hand : null,
    changed: changedBy(land === 'changed' ? ['army'] : []), lake: FIRST_MOON, moving: false, awake: since === undefined ? {} : { army: since }, pressed: since === undefined ? {} : { army: hand },
  });
  const drawnBy = (paint: WonderPainter['paint'], frame: WonderFrame) => {
    const drawn = new Map<Pipeline, unknown>();
    paint?.((({ pipeline, numbers }) => { drawn.set(pipeline, numbers); }) as Draw, frame);
    return { has: (pipeline: Pipeline) => drawn.has(pipeline), of: <Name extends Pipeline>(pipeline: Name) => drawn.get(pipeline) as Numbers<Name> | undefined };
  };
  return { army, at, made, played, painted: (frame: WonderFrame) => drawnBy(army.paint, frame), laid: (frame: WonderFrame) => drawnBy(army.ground, frame) };
}

/** How far the wind has let go of the wall around the first banner or the pointer, and around the spot that was touched. */
const roomIn = (drift: Numbers<'drift'> | undefined) => [drift?.parted[2] ?? NaN, drift?.parted[6] ?? NaN] as const;

describe('under the pointer', () => {
  it('lets one see into the ice after a while, with the snow gone before it, and closes again', () => {
    const { at, painted } = begin();
    const see = (clock: number, near: boolean) => { const drawn = painted(at(clock, { near })); return [drawn.of('clearing')?.opens ?? 0, roomIn(drawn.of('drift'))[0]]; };
    expect(see(10, false)).toEqual([0, 0]);
    see(11, true);
    const [half, open] = [see(12, true), see(15, true)];
    expect(half[0]).toBeGreaterThan(0);
    expect(open[0]).toBe(1);
    expect(open[1]).toBeGreaterThan(half[1]);
    see(16, false);
    expect(see(20, false)).toEqual([0, 0]);
  });

  it('blows once as somebody comes, and once more as they leave', () => {
    const { at, painted } = begin();
    const gust = (clock: number, near: boolean) => painted(at(clock, { near })).of('drift')?.gust ?? NaN;
    const hardest = (from: number, near: boolean) => [0, 1, 2, 4].map((later) => Math.max(...Array.from({ length: 60 }, (_, index) => gust(from + later + index / 60, near))));
    expect(Math.max(...hardest(10, false))).toBe(0);
    for (const near of [true, false]) {
      const [begins, blows, falls, over] = hardest(near ? 20 : 30, near);
      expect(begins).toBeGreaterThan(0.3);
      expect(blows).toBeGreaterThan(0.3);
      expect(falls).toBeLessThan(blows);
      expect(over).toBeLessThan(0.05);
    }
  });

  it.each([['untouched', 0.5], ['changed', 0]] as const)('lets a scene take over the wind while the pointer is there, and give it back to whoever still is, on the %s land', (land, blows) => {
    const { at, painted } = begin();
    /** The pointer comes one second before the press, and stays until three seconds after all is over. */
    const [frames, lasts] = [60, ARMY_COURSE.lasts(land)];
    const drifts = Array.from({ length: Math.ceil((1 + lasts + 3) * frames) }, (_, index) => {
      const since = index / frames - 1;
      return painted(at(10 + since, { near: true, land, ...(since >= 0 && since < lasts && { since }) })).of('drift');
    });
    // On the bared wall light is the answer, and the wind keeps quiet.
    expect(drifts[frames - 1]?.gust).toBeGreaterThanOrEqual(blows);
    expect(drifts[frames - 1]?.gust).toBeLessThan(blows + 0.4);
    // Nothing is seen of it while there is no snow for it to drive.
    for (const [index, drift] of drifts.entries()) {
      const before = index > 0 ? drifts[index - 1] : drift;
      expect(Math.abs((drift?.amount ?? 0) - (before?.amount ?? 0))).toBeLessThan(0.06);
      if (!drift || !before) continue;
      expect(Math.abs(drift.gust - before.gust)).toBeLessThan(0.06);
      for (const side of [0, 1]) expect(Math.abs(roomIn(drift)[side] - roomIn(before)[side]) * frames).toBeLessThan(600);
    }
    expect(roomIn(drifts.at(-1))[0]).toBeGreaterThan(100);
  });

  it('shows no such patch on the land that the ice has left, where all of them can be seen', () => {
    const { army, at, painted } = begin();
    painted(at(10, { near: true, land: 'changed' }));
    const drawn = painted(at(15, { near: true, land: 'changed' }));
    expect(drawn.has('clearing')).toBe(false);
    expect(roomIn(drawn.of('drift'))[0]).toBeGreaterThan(50);
    expect(army.asleep?.(at(10).look, changedBy(['army']))).toEqual([]);
  });
});

describe('the light in the bared wall', () => {
  const [HERE, THERE]: readonly [Point, Point] = [[-850, 1520], [-690, 1600]];

  it('gathers under the pointer, goes along with that, and goes out where it left', () => {
    const { at, painted } = begin();
    const held = (clock: number, hand?: Point) => painted(at(clock, { land: 'changed', near: hand !== undefined, hand })).of('gleam')?.held;
    expect(held(10)).toBeUndefined();
    expect(held(10.1, HERE)).toBeUndefined();
    expect(held(11, HERE)).toEqual([...HERE, 1]);
    const [east, north, strong] = held(11.05, THERE) ?? [];
    expect([east > HERE[0] && east < THERE[0], north > HERE[1] && north < THERE[1], strong]).toEqual([true, true, 1]);
    expect(held(13, THERE)?.[0]).toBeCloseTo(THERE[0], 1);
    held(13.1);
    expect(held(13.4)?.[2]).toBeLessThan(1);
    expect(held(15)).toBeUndefined();
  });

  it('sets out from the spot that was touched, lets go of the pointer, and gathers there again once it has gone by', () => {
    const { at, painted } = begin();
    const touch = (since: number) => painted(at(20 + since, { land: 'changed', near: true, hand: HERE, since }));
    painted(at(18, { land: 'changed', near: true, hand: HERE }));
    expect(painted(at(19.9, { land: 'changed', near: true, hand: HERE })).has('trickle')).toBe(false);
    const first = touch(0);
    for (const pipeline of ['gleam', 'glints', 'trickle', 'crumbs'] as const) expect(first.of(pipeline)).toMatchObject({ touched: HERE, since: 0 });
    touch(0.1);
    expect(touch(1).of('gleam')?.held[2]).toBe(0);
    touch(LIGHT.gathers + 0.1);
    expect(touch(LIGHT.gathers + 1).of('gleam')?.held[2]).toBe(1);
  });

  it('gathers from nothing under a pointer that has been there since before the ice fell', () => {
    const { at, painted } = begin();
    const ends = ARMY_COURSE.lasts('untouched');
    for (const since of [undefined, 0, 1, ends - 0.02]) painted(at(20 + (since ?? -1), { near: true, hand: HERE, since }));
    const strong = [0, 0.02, 0.2, 1].map((later) => painted(at(20 + ends + later, { land: 'changed', near: true, hand: HERE })).of('gleam')?.held[2] ?? 0);
    expect(strong[0]).toBe(0);
    expect(strong[1]).toBeLessThan(0.1);
    expect(strong[2]).toBeGreaterThan(strong[1]);
    expect(strong[3]).toBe(1);
  });

  it('is answered by no light in the ice that has not fallen yet', () => {
    const { at, painted } = begin();
    painted(at(10, { near: true }));
    expect(painted(at(12, { near: true })).has('gleam')).toBe(false);
    expect(painted(at(13, { near: true, since: 1 })).has('gleam')).toBe(false);
  });

  it('plays on blades that stand in the gap, each as long as one is and somewhere between hidden and clear', () => {
    const [, blades] = begin().made.filter(({ row }) => row === 'seed').map(({ data }) => data ?? new Float32Array());
    expect(blades.length / 4).toBeGreaterThan(1000);
    for (let i = 0; i < blades.length; i += 4) {
      const [east, north, long, clear] = blades.subarray(i, i + 4);
      expect(holds(GAP.bounds, [east, north])).toBe(true);
      expect(long > 1 && long < 6 && clear > 0 && clear <= 1).toBe(true);
    }
    // None of them is told where the first banner hangs before them.
    expect(blades.filter((_, index) => index % 4 === 0 && Math.hypot(blades[index] - FIRST_BANNER[0], blades[index + 1] - FIRST_BANNER[1]) < 15)).toHaveLength(0);
  });
});

describe('what the ice falls with', () => {
  it('is asked for once somebody stays, and has to be there before anything moves', () => {
    const { army, at } = begin();
    expect(army.needs?.(at(10, { near: true }), false)).toBeUndefined();
    const [stays, pressed] = [army.needs?.(at(10, { near: true }), true), army.needs?.(at(11, { since: 0 }), false)];
    for (const { key } of [ARMY_PICTURES.bared, ARMY_PICTURES.times]) expect(keysOf(stays?.pictures)).toContain(key);
    expect(stays?.films?.[0]?.film).toBe('army-fall');
    expect([stays?.waits, pressed?.waits]).toEqual([false, true]);
  });

  it('has the tiles before the banner on their way long before the snow clears', () => {
    const { army, at } = begin();
    const close = keysOf(army.needs?.(at(11, { since: 1 }), false)?.pictures).filter((key) => changedTile.test(key));
    expect(close.some((key) => /\/6-/.test(key))).toBe(true);
  });

  it('is nothing at all once it has fallen, so nobody waits for the light', () => {
    const { army, at } = begin();
    expect(army.needs?.(at(11, { near: true, land: 'changed' }), true)).toBeUndefined();
    expect(army.needs?.(at(11, { since: 0, land: 'changed' }), false)).toBeUndefined();
  });
});

describe('while it falls', () => {
  it('lays the bared wall under the film, until the tiles of the map show it themselves', () => {
    const { at, laid } = begin();
    expect(laid(at(100)).has('renewed')).toBe(false);
    expect(laid(at(100, { since: FALL.goes })).of('renewed')?.since).toBeCloseTo(FALL.goes / FALL.hidden);
    expect(laid(at(100, { since: FALL.hidden })).has('renewed')).toBe(false);
    expect(laid(at(100, { since: FALL.goes, land: 'changed' })).has('renewed')).toBe(false);
  });

  it('plays its film once from beginning to end, and none when there is nothing left to fall', () => {
    const { at, painted, played } = begin();
    const ends = FALL_FROM + FILMS['army-fall'].frames / 30;
    expect([0.3, FALL_FROM + 0.1, ends - 0.1, ends + 0.1].map((since) => painted(at(100, { since })).has('body'))).toEqual([false, true, true, false]);
    expect(played.map(({ at: time }) => time)).toEqual([expect.closeTo(0.1), expect.closeTo(ends - 0.1 - FALL_FROM)]);
    expect(painted(at(100, { since: 5, land: 'changed' })).has('body')).toBe(false);
  });

  it('says how the land lies under it only for the time that it changes', () => {
    const { army, at } = begin();
    expect([undefined, 1, 12].map((since) => army.lies?.(at(100, { since }))?.land)).toEqual([undefined, 'untouched', 'changed']);
    expect(army.lies?.(at(100, { since: 1, land: 'changed' }))).toBeUndefined();
  });
});

it('paints nothing where none of it can be seen', () => {
  const { at, painted } = begin();
  const far = painted(at(10, { spot: [3000, 0] }));
  expect((['drift', 'flakes', 'clearing', 'body'] as const).some((pipeline) => far.has(pipeline))).toBe(false);
  expect(painted(at(10, { spot: [3000, 0], land: 'changed', since: 1 })).has('gleam')).toBe(false);
});
