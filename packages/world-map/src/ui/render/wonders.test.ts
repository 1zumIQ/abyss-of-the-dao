import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecoders, filmed } from '../../../testing/films';
import type { Picture } from '../art/index';
import { CITY_PICTURES, DEER_PICTURES, DRAGON_PICTURES, KUN_PICTURES, VEIN_PICTURES } from '../art/pictures';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { WATERS } from '../life/kun';
import type { Device, Mesh } from './device';
import { lookAt } from './look';
import type { WonderFrame } from './painter';
import type { Draw } from './recorder';
import { createWonders } from './wonders';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const keysOf = (...pictures: readonly Readonly<{ key: string }>[]) => pictures.map(({ key }) => key);
/** Where each of them lies, and open ground far from all. */
const AT: Readonly<Record<WonderId | 'nothing', readonly [...spot: Point, scale: number]>> = {
  veins: [0, -250, 3], city: [-2800, -650, 1], dragon: [0, -3200, 1], kun: [2400, 4000, 1], deer: [4720, 1420, 0.4], nothing: [1900, -900, 1],
};

describe('the wonders', () => {
  const life = { current: createLifetime(liveRunner) };
  let browser: ReturnType<typeof createDecoders>;
  let offline = false;
  /** The pictures that are on the graphics card, and those that could not be loaded. */
  const [held, failed] = [new Set<string>(), new Set<string>()];
  const device = { mesh: () => mesh, screen: () => ({ ...texture, show() {} }), ready: () => true } as Partial<Device> as Device;

  function begin({ still = false, knows = ['av01'] }: { still?: boolean; knows?: readonly string[] } = {}) {
    browser = createDecoders(knows);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    vi.stubGlobal('EncodedVideoChunk', browser.EncodedVideoChunk);
    vi.stubGlobal('fetch', () => (offline ? Promise.reject(new TypeError('offline')) : Promise.resolve(new Response(filmed({ count: 60 }).file))));
    const surroundings = { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture };
    const show = ({ key }: Picture) => (held.has(key) ? { texture, since: 0, clock: 0 } : undefined);
    const wonders = createWonders(device, life.current, { quad: mesh, rectangle: mesh, surroundings, blank: texture, show }, {
      holds: ({ key }) => held.has(key), answered: ({ key }) => held.has(key) || failed.has(key),
    }, still);
    return wonders;
  }
  /** A moment over a wonder: so many milliseconds on the page, pointed at or awake for so many seconds. */
  const over = (place: keyof typeof AT, { now = 0, near = false, since, scale = AT[place][2] }: { now?: number; near?: boolean; since?: number; scale?: number } = {}): WonderFrame => ({
    look: lookAt({ east: AT[place][0], north: AT[place][1], scale }, { width: 1200, height: 800, ratio: 1 }), now, clock: 100 + now / 1000,
    pointed: near ? place : null, land: 'untouched', awake: since === undefined ? {} : { [place]: since },
  });
  const goesTo = (state: string, wonders: ReturnType<typeof begin>, id: WonderId, since: number) => vi.waitFor(() => { wonders.needs(over(id, { since })); expect(wonders.pace(id)).toBe(state); });

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    offline = false;
    held.clear();
    failed.clear();
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  describe('while they sleep', () => {
    it.each([
      ['the shadow of the Kun', 'kun', KUN_PICTURES.deep, true], ['the ruins of the city', 'city', CITY_PICTURES.ruins, true],
      ['the glow in the eyes of the dragon', 'dragon', DRAGON_PICTURES.glow, false], ['the glimmer of the veins', 'veins', VEIN_PICTURES.hint, false],
    ] as const)('load %s and nothing else, only where that lies', (_, id, { key }, still) => {
      const wonders = begin();
      expect(keysOf(...wonders.asleep(over(id).look))).toEqual([key]);
      expect(wonders.needs(over(id))).toEqual([]);
      expect(wonders.asleep(over('nothing').look)).toEqual([]);
      // What does not move is a part of the picture for every reader.
      expect(keysOf(...begin({ still: true }).asleep(over(id).look))).toEqual(still ? [key] : []);
    });

    it('load no more pixels than show', () => {
      const wonders = begin();
      const [far, close] = [0.1, 2].map((scale) => wonders.asleep(over('dragon', { scale }).look)[0]?.width ?? NaN);
      expect(far).toBeLessThan(close);
    });

    it('need no glimmer while both passes are out of sight', () => {
      const look = lookAt({ east: 407, north: -322, scale: 8 }, { width: 1200, height: 800, ratio: 1 });
      expect(begin().asleep(look)).toEqual([]);
    });
  });

  it.each([
    ['city', [CITY_PICTURES.time]], ['dragon', [DRAGON_PICTURES.eye, DRAGON_PICTURES.embers, DRAGON_PICTURES.flames]],
  ] as const)('answer a reader who points at the %s with what that shows then', (id, pictures) => {
    const wonders = begin();
    wonders.needs(over(id, { near: true }));
    expect(keysOf(...wonders.needs(over(id, { now: 400, near: true })))).toEqual(keysOf(...pictures));
  });

  it.each([['kun', [KUN_PICTURES.body]], ['deer', Object.values(DEER_PICTURES)]] as const)('load what the %s wakes with only for a reader who stays over it', (id, pictures) => {
    const wonders = begin();
    const asked = (now: number, near = true) => keysOf(...wonders.needs(over(id, { now, near })));
    expect([asked(0), asked(500)]).toEqual([[], []]);
    expect(new Set(asked(900))).toEqual(new Set(keysOf(...pictures)));
    // Whoever comes back later has only just come.
    expect([asked(2000, false), asked(2100)]).toEqual([[], []]);
  });

  it.each([
    ['veins', 0, [VEIN_PICTURES.light, VEIN_PICTURES.stone]], ['veins', 13, []],
    ['city', 0, [CITY_PICTURES.time, CITY_PICTURES.city]], ['city', 8.9, [CITY_PICTURES.time, CITY_PICTURES.city]], ['city', 10.9, []],
    ['kun', 9, [KUN_PICTURES.body]], ['kun', 14, []],
  ] as const)('keep of the %s only what shows from second %f on', (id, since, pictures) => {
    expect(keysOf(...begin().needs(over(id, { since })))).toEqual(keysOf(...pictures));
  });

  describe('once one is awake', () => {
    it('let its time go by from its first frame on', () => {
      const wonders = begin();
      expect(wonders.pace('dragon')).toBe('waits');
      wonders.needs(over('dragon', { since: 0 }));
      expect(wonders.pace('dragon')).toBe('goes');
    });

    it('wait until all is there with which the deer rises', async () => {
      const wonders = begin();
      const wanted = wonders.needs(over('deer', { since: 0 }));
      await vi.waitFor(() => { wonders.needs(over('deer', { since: 0 })); expect(browser.decoders).toHaveLength(1); });
      browser.decoders[0].keepsUp = true;
      browser.decoders[0].let(8);
      await goesTo('waits', wonders, 'deer', 0);
      for (const { key } of wanted) held.add(key);
      await goesTo('goes', wonders, 'deer', 0);
    });

    it('keep the Kun in the deep until its water has come', async () => {
      const wonders = begin();
      const leaps = WATERS['kun-breach'] + 0.01;
      held.add(KUN_PICTURES.body.key);
      await goesTo('goes', wonders, 'kun', 0.9);
      await vi.waitFor(() => { wonders.needs(over('kun', { since: leaps })); expect(browser.decoders).toHaveLength(1); });
      await goesTo('waits', wonders, 'kun', leaps);
      browser.decoders[0].keepsUp = true;
      browser.decoders[0].let(8);
      await goesTo('goes', wonders, 'kun', leaps);
    });

    it('let no sea open without the Kun in it', async () => {
      const wonders = begin();
      const leaps = WATERS['kun-breach'];
      await vi.waitFor(() => { wonders.needs(over('kun', { since: leaps })); expect(browser.decoders).toHaveLength(1); });
      browser.decoders[0].keepsUp = true;
      browser.decoders[0].let(9);
      await goesTo('waits', wonders, 'kun', leaps);
      failed.add(KUN_PICTURES.body.key);
      await goesTo('ends', wonders, 'kun', leaps);
      failed.clear();
      held.add(KUN_PICTURES.body.key);
      await goesTo('goes', wonders, 'kun', leaps);
    });

    it('put one back to sleep of which nothing can be had', async () => {
      offline = true;
      const wonders = begin();
      await goesTo('ends', wonders, 'kun', WATERS['kun-breach']);
      const [picture] = wonders.needs(over('deer', { since: 0 }));
      failed.add(picture.key);
      await goesTo('ends', wonders, 'deer', 0);
    });

    it('let one that has begun go on without a film that is not to be had', async () => {
      const wonders = begin();
      const breach = WATERS['kun-breach'];
      held.add(KUN_PICTURES.body.key);
      await vi.waitFor(() => { wonders.needs(over('kun', { since: breach })); expect(browser.decoders.length).toBeGreaterThan(0); });
      browser.decoders[0].keepsUp = true;
      browser.decoders[0].let(8);
      offline = true;
      await goesTo('goes', wonders, 'kun', breach + 0.1);
      await goesTo('goes', wonders, 'kun', WATERS['kun-dive'] + 1);
    });
  });

  describe('of which some are filmed', () => {
    const FILMED: readonly WonderId[] = ['kun', 'deer'];

    it('cannot be woken where the browser decodes no films, as far as it turns out', async () => {
      const wonders = begin({ knows: [] });
      expect(WONDER_IDS.every((id) => wonders.able(id))).toBe(true);
      await vi.waitFor(() => { wonders.needs(over('kun', { since: 0 })); expect(wonders.able('kun')).toBe(false); });
      expect(WONDER_IDS.filter((id) => !wonders.able(id))).toEqual(FILMED);
    });
  });

  it('only lie there where nothing moves', () => {
    const wonders = begin({ still: true });
    expect(WONDER_IDS.some((id) => wonders.able(id))).toBe(false);
    expect(wonders.needs(over('city', { near: true }))).toEqual([]);
    expect(wonders.moves(over('deer', { near: true }))).toMatchObject({ breath: [0, 0, 0], lifts: [0, 0, 0] });
    const drawn: string[] = [];
    wonders.paint((({ pipeline }) => { drawn.push(pipeline); }) as Draw, over('deer', { near: true }));
    expect(drawn).toEqual([]);
  });
});
