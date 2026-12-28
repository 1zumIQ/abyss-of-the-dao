import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecoders, filmed } from '../../../testing/films';
import type { Picture } from '../art/index';
import { changedBy } from '../art/lands';
import { ARMY_PICTURES, CITY_PICTURES, DEER_PICTURES, DRAGON_PICTURES, KUN_PICTURES, VEIN_PICTURES } from '../art/pictures';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { CITY_TIME } from '../life/city';
import { WAKING } from '../life/dragon';
import { WATERS } from '../life/kun';
import type { Device, Mesh } from './device';
import { lookAt } from './look';
import type { WonderFrame } from './painter';
import type { Draw } from './recorder';
import { createWonders } from './wonders';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const keysOf = (...pictures: readonly Readonly<{ key: string }>[]) => pictures.map(({ key }) => key);
const untouched = changedBy([]);
/** Where each of them lies, and open ground far from all. */
const AT: Readonly<Record<WonderId | 'nothing', readonly [...spot: Point, scale: number]>> = {
  veins: [0, -250, 3], city: [-2800, -650, 1], dragon: [0, -3200, 1], kun: [2400, 4000, 1], deer: [4720, 1420, 0.4], army: [-770, 1550, 1.4], nothing: [1900, -900, 1],
};

describe('the wonders', () => {
  const life = { current: createLifetime(liveRunner) };
  let browser: ReturnType<typeof createDecoders>;
  /** Which films cannot be had. */
  let missing = (_url: string) => false;
  /** The pictures that are on the graphics card, and those that could not be loaded. */
  const [held, failed] = [new Set<string>(), new Set<string>()];
  const device = { mesh: () => mesh, screen: () => ({ ...texture, show() {} }), ready: () => true } as Partial<Device> as Device;

  function begin({ still = false, knows = ['av01'] }: { still?: boolean; knows?: readonly string[] } = {}) {
    browser = createDecoders(knows);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    vi.stubGlobal('EncodedVideoChunk', browser.EncodedVideoChunk);
    vi.stubGlobal('fetch', (url: string) => (missing(url) ? Promise.reject(new TypeError('offline')) : Promise.resolve(new Response(filmed({ count: 60 }).file))));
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
    pointed: near ? place : null, pointer: null, pressed: {}, changed: untouched, awake: since === undefined ? {} : { [place]: since },
  });
  const goesTo = (state: string, wonders: ReturnType<typeof begin>, id: WonderId, since: number) => vi.waitFor(() => { wonders.needs(over(id, { since })); expect(wonders.pace(id)).toBe(state); });

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    missing = () => false;
    held.clear();
    failed.clear();
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  describe('while they sleep', () => {
    it.each([
      ['the shadow of the Kun', 'kun', KUN_PICTURES.deep, true], ['the ruins of the city', 'city', CITY_PICTURES.ruins, true], ['what stands behind the ice', 'army', ARMY_PICTURES.glimpse, false],
      ['the glow in the eyes of the dragon', 'dragon', DRAGON_PICTURES.glow, false], ['the glimmer of the veins', 'veins', VEIN_PICTURES.hint, false],
    ] as const)('load %s and nothing else, only where that lies', (_, id, { key }, still) => {
      const wonders = begin();
      expect(keysOf(...wonders.asleep(over(id).look, untouched))).toEqual([key]);
      expect(wonders.needs(over(id))).toEqual([]);
      expect(wonders.asleep(over('nothing').look, untouched)).toEqual([]);
      // What does not move is a part of the picture for every reader.
      expect(keysOf(...begin({ still: true }).asleep(over(id).look, untouched))).toEqual(still ? [key] : []);
    });

    it('load no more pixels than show', () => {
      const wonders = begin();
      const [far, close] = [0.1, 2].map((scale) => wonders.asleep(over('dragon', { scale }).look, untouched)[0]?.width ?? NaN);
      expect(far).toBeLessThan(close);
    });

    it('need no glimmer while both passes are out of sight', () => {
      const look = lookAt({ east: 407, north: -322, scale: 8 }, { width: 1200, height: 800, ratio: 1 });
      expect(begin().asleep(look, untouched)).toEqual([]);
    });
  });

  it('answer a reader who points at the city with the shadows over it', () => {
    const wonders = begin();
    wonders.needs(over('city', { near: true }));
    expect(keysOf(...wonders.needs(over('city', { now: 400, near: true })))).toEqual(keysOf(CITY_PICTURES.time));
  });

  it.each([
    ['veins', [], [VEIN_PICTURES.light, VEIN_PICTURES.stone]], ['kun', [], [KUN_PICTURES.body]], ['deer', [], Object.values(DEER_PICTURES)], ['dragon', [DRAGON_PICTURES.eye], [DRAGON_PICTURES.eye, DRAGON_PICTURES.embers, DRAGON_PICTURES.flames]],
  ] as const)('load what the %s wakes with only for a reader who stays over it', (id, first, all) => {
    const wonders = begin();
    const asked = (now: number, near = true) => keysOf(...wonders.needs(over(id, { now, near })));
    expect([asked(0), asked(500)]).toEqual([keysOf(...first), keysOf(...first)]);
    expect(new Set(asked(900))).toEqual(new Set(keysOf(...all)));
    // Whoever comes back later has only just come.
    expect([asked(2000, false), asked(2100)]).toEqual([[], keysOf(...first)]);
  });

  it.each(['kun', 'deer', 'dragon', 'army'] as const)('have the driver make what draws the %s only for somebody who stays over it', (id) => {
    const wonders = begin();
    const made = vi.spyOn(device, 'ready');
    wonders.needs(over(id));
    for (const now of [100, 700]) wonders.needs(over(id, { now, near: true }));
    expect(made).not.toHaveBeenCalled();
    wonders.needs(over(id, { now: 900, near: true }));
    expect(new Set(made.mock.calls.flat()).size).toBeGreaterThan(2);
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

    // In the veins that is the beginning, or the capital would wait in the dark.
    it.each([
      ['veins', 0, [VEIN_PICTURES.light, VEIN_PICTURES.stone]], ['city', CITY_TIME.first, [CITY_PICTURES.time, CITY_PICTURES.city]],
      ['dragon', WAKING.runs[0], [DRAGON_PICTURES.eye, DRAGON_PICTURES.embers, DRAGON_PICTURES.flames]],
    ] as const)('let the %s go on up to the moment that takes its sheets, and wait there', async (id, takes, [first, ...others]) => {
      const wonders = begin();
      if (takes > 0) await goesTo('goes', wonders, id, takes - 0.01);
      await goesTo('waits', wonders, id, takes);
      for (const { key } of others) held.add(key);
      await goesTo('waits', wonders, id, takes);
      held.add(first.key);
      await goesTo('goes', wonders, id, takes);
      // One that has begun is not held up by a sheet that the graphics card had to give up.
      held.clear();
      failed.add(first.key);
      await goesTo('goes', wonders, id, takes + 0.1);
    });

    it.each([['veins', VEIN_PICTURES.light], ['city', CITY_PICTURES.city], ['dragon', DRAGON_PICTURES.embers], ['deer', DEER_PICTURES.times], ['army', ARMY_PICTURES.times]] as const)('put the %s back to sleep before anything of it shows where a picture is not to be had', async (id, { key }) => {
      const wonders = begin();
      failed.add(key);
      await goesTo('ends', wonders, id, 0);
    });

    it('put the Kun back to sleep as soon as its sea turns out not to be had', async () => {
      missing = () => true;
      await goesTo('ends', begin(), 'kun', 0);
    });

    it('let one that has begun go on without a film that is not to be had', async () => {
      missing = (url) => url.includes('kun-dive');
      const wonders = begin();
      const breach = WATERS['kun-breach'];
      held.add(KUN_PICTURES.body.key);
      await vi.waitFor(() => { wonders.needs(over('kun', { since: breach })); expect(browser.decoders.length).toBeGreaterThan(0); });
      browser.decoders[0].keepsUp = true;
      browser.decoders[0].let(8);
      await goesTo('goes', wonders, 'kun', breach + 0.1);
      await goesTo('goes', wonders, 'kun', WATERS['kun-dive'] + 1);
    });
  });

  describe('that change their land', () => {
    const lands = (awake: WonderFrame['awake'], changed: readonly WonderId[] = []) => begin().lands({ ...over('nothing'), awake, changed: changedBy(changed) });

    it('leave it as it lies while they sleep', () => {
      expect(lands({}, ['deer'])).toEqual({ changed: changedBy(['deer']) });
      expect(lands({ kun: 3 }, ['deer']).up).toBeUndefined();
    });

    it('may show either land while they are up, and in the end the one that is left', () => {
      const [first, last] = [0.5, 12].map((army) => lands({ army }));
      expect([first, last].map(({ changed }) => [...changed])).toEqual([[], ['army']]);
      expect([first, last].map(({ up }) => up?.shares.army)).toEqual([0, 1]);
      expect(first.up).toMatchObject({ before: untouched, after: changedBy(['army']) });
    });

    it('do not touch what another has left behind', () => {
      const { changed, up } = lands({ army: 0.5 }, ['deer']);
      expect([changed, up?.before, up?.after].map((ids) => [...ids ?? []])).toEqual([['deer'], ['deer'], ['army', 'deer']]);
    });

    it('may do so at the same time', () => {
      const { changed, up } = lands({ army: 12, deer: 3 });
      expect([...changed]).toEqual(['army']);
      expect(up).toMatchObject({ before: untouched, after: changedBy(['army', 'deer']), shares: { army: 1, deer: 0 } });
    });
  });

  describe('of which some are filmed', () => {
    const FILMED: readonly WonderId[] = ['kun', 'deer', 'army'];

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
