import { describe, expect, it } from 'vitest';
import { FILMS, type Playing } from '../art/films';
import type { Land } from '../art/ground';
import { changedBy } from '../art/lands';
import { ARMY_PICTURES } from '../art/pictures';
import { ARMY_COURSE, FALL, FALL_FROM } from '../life/army';
import { createArmy } from './army';
import type { Mesh } from './device';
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
  const army = createArmy({
    mesh: () => mesh, quad: mesh, rectangle: mesh, blank: texture, show: () => ({ texture, since: -1000, clock: 0 }),
    surroundings: { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture },
    films: { show: (playing) => { played.push(playing); return { picture: texture, next: texture, share: 0 }; } },
  });
  const at = (clock: number, { near = false, land = 'untouched', since, spot = [-770, 1550] }: { near?: boolean; land?: Land; since?: number; spot?: readonly [number, number] } = {}): WonderFrame => ({
    look: lookAt({ east: spot[0], north: spot[1], scale: 2 }, { width: 1600, height: 1000, ratio: 1 }), now: clock * 1000, clock, pointed: near ? 'army' : null,
    changed: changedBy(land === 'changed' ? ['army'] : []), awake: since === undefined ? {} : { army: since },
  });
  const drawnBy = (paint: WonderPainter['paint'], frame: WonderFrame) => {
    const drawn = new Map<Pipeline, unknown>();
    paint?.((({ pipeline, numbers }) => { drawn.set(pipeline, numbers); }) as Draw, frame);
    return { has: (pipeline: Pipeline) => drawn.has(pipeline), of: <Name extends Pipeline>(pipeline: Name) => drawn.get(pipeline) as Numbers<Name> | undefined };
  };
  return { army, at, played, painted: (frame: WonderFrame) => drawnBy(army.paint, frame), laid: (frame: WonderFrame) => drawnBy(army.ground, frame) };
}

describe('under the pointer', () => {
  it('lets one see into the ice after a while, with the snow gone before it, and closes again', () => {
    const { at, painted } = begin();
    const see = (clock: number, near: boolean) => { const drawn = painted(at(clock, { near })); return [drawn.of('clearing')?.opens ?? 0, drawn.of('drift')?.parted ?? NaN]; };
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

  it.each(['untouched', 'changed'] as const)('lets a scene take over the wind in the middle of a gust, and give it back to whoever is still there, on the %s land', (land) => {
    const { at, painted } = begin();
    /** The pointer comes one second before the press, and stays until three seconds after all is over. */
    const [frames, lasts] = [60, ARMY_COURSE.lasts(land)];
    const drifts = Array.from({ length: Math.ceil((1 + lasts + 3) * frames) }, (_, index) => {
      const since = index / frames - 1;
      return painted(at(10 + since, { near: true, land, ...(since >= 0 && since < lasts && { since }) })).of('drift') ?? { amount: 0, gust: 0, parted: 0 };
    });
    const furthest = (part: 'amount' | 'gust' | 'parted') => Math.max(...drifts.slice(1).map((drift, index) => Math.abs(drift[part] - drifts[index][part])));
    expect(drifts[frames - 1].gust).toBeGreaterThan(0.5);
    expect(furthest('amount')).toBeLessThan(0.06);
    expect(furthest('gust')).toBeLessThan(0.06);
    expect(furthest('parted')).toBeLessThan(6);
    expect(drifts.at(-1)?.parted).toBeGreaterThan(100);
  });

  it('shows no such patch on the land that the ice has left, where all of them can be seen', () => {
    const { army, at, painted } = begin();
    painted(at(10, { near: true, land: 'changed' }));
    const drawn = painted(at(15, { near: true, land: 'changed' }));
    expect(drawn.has('clearing')).toBe(false);
    expect(drawn.of('drift')?.parted).toBeGreaterThan(50);
    expect(army.asleep?.(at(10).look, changedBy(['army']))).toEqual([]);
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

  it('is nothing but those tiles once it has fallen', () => {
    const { army, at } = begin();
    const { pictures = [], films } = army.needs?.(at(11, { since: 0, land: 'changed' }), false) ?? {};
    expect(films).toBeUndefined();
    expect(keysOf(pictures)).not.toContain(ARMY_PICTURES.bared.key);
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
});

it('lasts as long as the camera goes with it', () => {
  expect(ARMY_COURSE.lasts('changed')).toBeLessThan(ARMY_COURSE.lasts('untouched'));
});
