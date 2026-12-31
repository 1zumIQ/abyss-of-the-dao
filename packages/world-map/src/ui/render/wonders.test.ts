import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecoders, filmed } from '../../../testing/films';
import { AT_REST } from '../../../testing/frame';
import { TARGET_IDS, type TargetId } from '../art/encounters';
import { GHOSTS_PICTURE } from '../art/ghosts';
import type { Picture } from '../art/index';
import { changedBy, type ChangeId } from '../art/lands';
import {
  ALCHEMY_PICTURES, APE_PICTURES, ARMY_PICTURES, BARGAIN_PICTURES, BOTTLE_PICTURES, CHEST_PICTURES, CITY_PICTURES, DEER_PICTURES, DESK_PICTURES,
  DRAGON_PICTURES, DUEL_PICTURES, EXPLOSION_PICTURES, FALLS_ROCK, FEATHER_PICTURES, FOX_PICTURES, HUNDRED_PICTURE, KUN_PICTURES, MONK_PICTURES,
  RABBIT_PICTURE, SHED_PICTURES, SUNS_PICTURES, SUNSET_PICTURES, TENTH_PICTURES, VEIN_PICTURES, WEB_PICTURES,
} from '../art/pictures';
import { LEFT, MIDDLE, RIGHT } from '../art/suns';
import { CITY_TIME } from '../life/city';
import { WAKING } from '../life/dragon';
import { EXPLODES } from '../life/explosion';
import { WATERS } from '../life/kun';
import { AVATAR_TIME } from '../life/suns';
import { WEB_TIME } from '../life/web';
import { createCutouts } from './cutouts';
import type { Device, Mesh } from './device';
import { mountEncounters } from './drawings';
import type { Encounter } from './encounter';
import { createEncounters } from './encounters';
import { lookAt, type Frame } from './look';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const keysOf = (...pictures: readonly Readonly<{ key: string }>[]) => pictures.map(({ key }) => key);
const untouched = changedBy([]);
/** Where each of them lies, and open ground far from all. */
const AT: Readonly<Record<TargetId | 'nothing', readonly [...spot: Point, scale: number]>> = {
  tenth: [-2, 54, 8], bargain: [-33, -58, 8], veins: [0, -250, 3], city: [-2800, -650, 1],
  monk: [-1855, -410, 4], dragon: [0, -3200, 1], kun: [2400, 4000, 1], deer: [4720, 1420, 0.4], army: [-770, 1550, 1.4],
  alchemy: [139, -1034, 5], web: [4040, -1390, 1], moons: [-462, -690, 5], sunset: [-1632, 3085, 1],
  fox: [3046, 959, 5], rabbit: [74, 3102, 5], shed: [2989, 1335, 6], falls: [-931, -390, 6],
  hundred: [4, 3386, 6], bottle: [5641, -115, 6], feather: [816, 10_783, 6], ape: [1778, 1155, 6],
  desk: [6470, -3075, 1], chest: [5658, 163, 5], explosion: [564, 538, 5], ginseng: [3035, -284, 5], gourd: [1472, -804, 8],
  suns: [856, 7640, 2], duel: [-1624, 41, 8], link: [-3810, 3650, 1], nothing: [1900, -900, 1],
};

describe('the wonders', () => {
  const life = { current: createLifetime(liveRunner) };
  let browser: ReturnType<typeof createDecoders>;
  /** Which films cannot be had. */
  let missing = (_url: string) => false;
  /** The pictures that are on the graphics card, and those that could not be loaded. */
  const [held, failed] = [new Set<string>(), new Set<string>()];
  const device = { mesh: () => mesh, screen: () => ({ ...texture, show() {} }), ready: () => true, missing: () => false, *texture() { return texture; } } as Partial<Device> as Device;

  function begin({ still = false, knows = ['av01'], cast = createEncounters() }: { still?: boolean; knows?: readonly string[]; cast?: ReturnType<typeof createEncounters> } = {}) {
    browser = createDecoders(knows);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    vi.stubGlobal('EncodedVideoChunk', browser.EncodedVideoChunk);
    vi.stubGlobal('fetch', (url: string) => (missing(url) ? Promise.reject(new TypeError('offline')) : Promise.resolve(new Response(filmed({ count: 60 }).file))));
    const surroundings = { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture };
    const show = ({ key }: Picture) => (held.has(key) ? { texture, since: 0, clock: 0 } : undefined);
    const wonders = mountEncounters(cast, { device, quad: mesh, rectangle: mesh, surroundings, blank: texture, show, cutouts: createCutouts(device, { grainMap: texture, blank: texture }), still }, life.current, {
      pace: ({ key }) => held.has(key) ? 'goes' : failed.has(key) ? 'ends' : 'waits',
    }, () => {});
    return wonders;
  }
  /** A moment over a wonder: so many milliseconds on the page, pointed at or awake for so many seconds. */
  const over = (place: keyof typeof AT, { now = 0, near = false, since, scale = AT[place][2] }: { now?: number; near?: boolean; since?: number; scale?: number } = {}): Frame => ({
    stage: { width: 1200, height: 800 }, look: lookAt({ east: AT[place][0], north: AT[place][1], scale }, { width: 1200, height: 800, ratio: 1 }), now, clock: 100 + now / 1000,
    pointed: near ? place : null, pointer: null, pressed: {}, changed: untouched, ...AT_REST, awake: since === undefined ? {} : { [place]: since },
  });
  const goesTo = (state: string, wonders: ReturnType<typeof begin>, id: TargetId, since: number) => vi.waitFor(() => { wonders.needs(over(id, { since })); expect(wonders.pace(id)).toBe(state); });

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
    it('ask for the walkers only in a moving close-up of the bank', () => {
      const size = { width: 900, height: 600, ratio: 1 };
      const view = { east: -332, north: -2145, scale: 12 };
      const moving = begin();
      expect(moving.asleep(lookAt(view, size), untouched)).toContain(GHOSTS_PICTURE);
      expect(moving.asleep(lookAt({ ...view, scale: 1 }, size), untouched)).not.toContain(GHOSTS_PICTURE);
      expect(moving.asleep(lookAt({ ...view, north: -1940 }, size), untouched)).not.toContain(GHOSTS_PICTURE);
      expect(begin({ still: true }).asleep(lookAt(view, size), untouched)).not.toContain(GHOSTS_PICTURE);
    });

    it.each([
      ['the shadow of the Kun', 'kun', KUN_PICTURES.deep, true], ['the ruins of the city', 'city', CITY_PICTURES.ruins, true],
      ['the monk on the paving', 'monk', MONK_PICTURES.monk, true], ['the rabbit on the gallery', 'rabbit', RABBIT_PICTURE, true],
      ['what stands behind the ice', 'army', ARMY_PICTURES.glimpse, false],
      ['the glow in the eyes of the dragon', 'dragon', DRAGON_PICTURES.glow, false], ['the glimmer of the veins', 'veins', VEIN_PICTURES.hint, false],
      ['the alchemy house', 'alchemy', ALCHEMY_PICTURES.house, true],
      ['the tenth storey without its occupant', 'tenth', TENTH_PICTURES.room, false],
      ['the traders without the chase', 'bargain', BARGAIN_PICTURES.stall, true],
      ['the frozen sun', 'sunset', SUNSET_PICTURES.ice, true],
      ['the young ape without the hand', 'ape', APE_PICTURES.cub, true],
      ['the cub under the pine', 'fox', FOX_PICTURES.cub, true],
      ['the skin on the bank', 'shed', SHED_PICTURES.bank, true],
      ['the desk without the hand', 'desk', DESK_PICTURES.table, true],
      ['the boots that hang out of the chest', 'chest', CHEST_PICTURES.quiet, true],
    ] as const)('load %s and nothing else, only where that lies', (_, id, { key }, still) => {
      const wonders = begin();
      expect(keysOf(...wonders.asleep(over(id).look, untouched))).toEqual([key]);
      expect(wonders.needs(over(id))).toEqual([]);
      expect(wonders.asleep(over('nothing').look, untouched)).toEqual([]);
      // What does not move is a part of the picture for every reader.
      expect(keysOf(...begin({ still: true }).asleep(over(id).look, untouched))).toEqual(still ? [key] : []);
    });

    it('load nothing of the three suns but the stone in the mist, and not even that from afar', () => {
      expect(keysOf(...begin().asleep(over('suns').look, untouched))).toEqual([SUNS_PICTURES.stone.key]);
      expect(keysOf(...begin({ still: true }).asleep(over('suns').look, untouched))).toEqual([SUNS_PICTURES.stone.key]);
      expect(keysOf(...begin().asleep(over('suns', { scale: .07 }).look, untouched))).not.toContain(SUNS_PICTURES.stone.key);
      // The heads of the golden figure are seen without the saddle under it.
      const heads = lookAt({ east: 856, north: 7780, scale: 8 }, { width: 1200, height: 800, ratio: 1 });
      expect(keysOf(...begin().asleep(heads, untouched))).toContain(SUNS_PICTURES.stone.key);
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

    it('leave the writing table out of a wide opening view, then show it without the hand', () => {
      const wonders = begin();
      const near = (scale: number) => keysOf(...wonders.asleep(over('desk', { scale }).look, untouched));
      expect(near(.15)).not.toContain(DESK_PICTURES.table.key);
      expect(near(.24)).toEqual([DESK_PICTURES.table.key]);
    });

    it('pass over the monk from afar and load the finer stone only on the last approach', () => {
      const wonders = begin();
      const seen = (scale: number) => keysOf(...wonders.asleep(over('monk', { scale }).look, untouched));
      expect(seen(.5)).not.toContain(MONK_PICTURES.monk.key);
      expect(seen(12)).toEqual(keysOf(MONK_PICTURES.monk, MONK_PICTURES.gate));
    });
  });

  it('answer a reader who points at the city with the shadows over it', () => {
    const wonders = begin();
    wonders.needs(over('city', { near: true }));
    expect(keysOf(...wonders.needs(over('city', { now: 400, near: true })))).toEqual(keysOf(CITY_PICTURES.time));
  });

  it('keeps the light on the first ridge after the pointer leaves and prepares the stone on the second', () => {
    const cast = createEncounters();
    const wonders = begin({ cast });
    const frame = over('veins');
    cast.veins.press({ part: 0, clock: frame.clock });
    expect(wonders.needs(frame)).toEqual([VEIN_PICTURES.light]);
    cast.veins.press({ part: 1, clock: frame.clock });
    expect(wonders.needs(frame)).toEqual([VEIN_PICTURES.light, VEIN_PICTURES.stone]);
    expect(wonders.needs(over('nothing'))).toEqual([]);
  });

  it.each([
    ['veins', [], [VEIN_PICTURES.light]], ['kun', [], [KUN_PICTURES.body]], ['deer', [], Object.values(DEER_PICTURES)],
    ['web', [], [WEB_PICTURES.leg]], ['dragon', [DRAGON_PICTURES.eye], [DRAGON_PICTURES.eye, DRAGON_PICTURES.embers, DRAGON_PICTURES.flames]],
    ['alchemy', [], [ALCHEMY_PICTURES.house, ALCHEMY_PICTURES.action]],
    ['bargain', [], [BARGAIN_PICTURES.stall, BARGAIN_PICTURES.chase]],
    ['sunset', [], [SUNSET_PICTURES.ice, SUNSET_PICTURES.light]],
    ['fox', [], [FOX_PICTURES.action]],
    ['shed', [], Object.values(SHED_PICTURES)],
    ['falls', [], [FALLS_ROCK]],
    ['feather', [], Object.values(FEATHER_PICTURES)],
    ['hundred', [], [HUNDRED_PICTURE]],
    ['ape', [], Object.values(APE_PICTURES)],
    ['bottle', [], [BOTTLE_PICTURES.glass, BOTTLE_PICTURES.house, BOTTLE_PICTURES.answer]],
    ['desk', [], Object.values(DESK_PICTURES)],
    ['explosion', [], [EXPLOSION_PICTURES.waits, EXPLOSION_PICTURES.acts, EXPLOSION_PICTURES.ledge, EXPLOSION_PICTURES.ridge]],
    ['suns', [], [SUNS_PICTURES.stone, SUNS_PICTURES.pilgrim, SUNS_PICTURES.saddle, SUNS_PICTURES.light, SUNS_PICTURES.form]],
    ['duel', [], Object.values(DUEL_PICTURES)],
  ] as const)('load what the %s wakes with only for a reader who stays over it', (id, first, all) => {
    const wonders = begin();
    const asked = (now: number, near = true) => keysOf(...wonders.needs(over(id, { now, near })));
    expect([asked(0), asked(500)]).toEqual([keysOf(...first), keysOf(...first)]);
    expect(new Set(asked(900))).toEqual(new Set(keysOf(...all)));
    // Whoever comes back later has only just come.
    expect([asked(2000, false), asked(2100)]).toEqual([[], keysOf(...first)]);
  });

  // What they were painted with is several times as fine as the map ever shows them.
  it.each([
    ['fox', FOX_PICTURES.action], ['ape', APE_PICTURES.hand], ['bargain', BARGAIN_PICTURES.chase], ['alchemy', ALCHEMY_PICTURES.action],
    ['bottle', BOTTLE_PICTURES.answer], ['tenth', TENTH_PICTURES.room],
  ] as const)('take no more pixels for the %s than the reader sees', (id, { key, width }) => {
    const wonders = begin();
    expect(wonders.needs(over(id, { since: 0 })).find((picture) => picture.key === key)?.width).toBeLessThanOrEqual(width / 2);
  });

  it('keep the monk at the size in which he was woken while the camera draws back from him', () => {
    const wonders = begin();
    const [woken, wide] = [wonders.needs(over('monk', { since: 0, scale: 8 })), wonders.needs(over('monk', { since: 6, scale: 0.4 }))];
    expect(woken).not.toEqual([]);
    expect(wide).toEqual(woken);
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
    it('holds the ink and its island on a press and leaves the water clear until the next dip', () => {
      const wonders = begin();
      const look = lookAt({ east: 5850, north: -2700, scale: .52 }, { width: 1440, height: 900, ratio: 1 });
      held.add(DESK_PICTURES.table.key);
      const painted = (clock: number, since?: number) => {
        const frame = { ...over('desk', { now: clock * 1000, since }), look, clock };
        wonders.needs(frame);
        const draw = vi.fn<Draw>();
        wonders.paint(draw, frame);
        return draw.mock.calls.map(([call]) => call.pipeline);
      };
      const dip = painted(3, 0);
      expect(dip).toContain('inkIsland');
      // The map clock passes another tide while the sleeve is loading. The brush stays where it was tapped.
      expect(painted(6, 0)).toEqual(dip);
      held.add(DESK_PICTURES.hand.key);
      expect(painted(22.5, 16.5)).not.toContain('inkIsland');
      expect(painted(22.7)).toEqual(['desk']);
      expect(painted(25.5)).toContain('inkIsland');
    });

    it('keeps the ice and sun visible on the first frame of a tap without a hover', () => {
      const wonders = begin();
      const frame = over('sunset', { since: .01, now: 1000 });
      for (const picture of wonders.needs(frame)) held.add(picture.key);
      const draw = vi.fn<Draw>();
      wonders.ground(draw, frame);
      wonders.paint(draw, frame);
      expect(draw.mock.calls).toMatchObject([[{ numbers: { opacity: 1 } }], [{ numbers: { opacity: 1 } }]]);
    });

    it('asks for no more shaders at the first touch of a sun than one praise takes, and for those of the golden figure while the pilgrim keeps still', () => {
      const cast = createEncounters();
      const wonders = begin({ cast });
      const { course, press, story } = cast.suns;
      const asked = new Map<string, number>();
      let since = 0;
      vi.spyOn(device, 'ready').mockImplementation((...names: readonly string[]) => {
        for (const name of names) if (!asked.has(name)) asked.set(name, since);
        return true;
      });
      press({ part: LEFT });
      for (; since < 9; since += 1 / 60) {
        const frame = over('suns', { since, now: 1000 * since });
        course.visible(frame.look.ground, frame.look.view.scale);
        course.update(since);
        for (const { key } of wonders.needs(frame)) held.add(key);
        wonders.paint(() => {}, frame);
      }
      expect([...asked].flatMap(([name, at]) => at === 0 ? [name] : []).sort()).toEqual(['daylight', 'pilgrim', 'saddle', 'shafts', 'sunlit']);
      const stands = story()?.acts.find(({ kind }) => kind === 'praise')?.stands ?? Infinity;
      for (const name of ['golden', 'stones', 'ashes']) {
        expect(asked.get(name), name).toBeGreaterThan(stands);
        expect(asked.get(name), name).toBeLessThan(stands + 1);
      }
    });

    it('hold the pilgrim lost in thought until the golden figure can be drawn behind him', () => {
      const cast = createEncounters();
      const wonders = begin({ cast });
      let made = false;
      vi.spyOn(device, 'ready').mockImplementation((...wanted: readonly string[]) => made || !wanted.includes('golden'));
      const { course, press, story } = cast.suns;
      let [since, touched] = [0, 0];
      for (; since < 45 && (since === 0 || wonders.pace('suns') === 'goes'); since += 1 / 60) {
        if (since >= 6.5 * touched && touched < 3) press({ part: [LEFT, RIGHT, MIDDLE][touched++], since: since || undefined });
        const frame = over('suns', { since, now: 1000 * since });
        course.visible(frame.look.ground, frame.look.view.scale);
        course.update(since);
        for (const { key } of wonders.needs(frame)) held.add(key);
        wonders.paint(() => {}, frame);
      }
      const { muses = Infinity } = story()?.acts.find(({ kind }) => kind === 'avatar') ?? {};
      expect(since - muses).toBeCloseTo(AVATAR_TIME.cracks, 1);
      made = true;
      expect(wonders.pace('suns')).toBe('goes');
    });

    it.each(TARGET_IDS)('draw nothing for the %s that the driver was not told of from the press on, or it would only be finished in the middle of the scene', (id) => {
      const cast = createEncounters();
      const wonders = begin({ cast });
      const { course, press }: Encounter = cast[id];
      const told = new Set<string>();
      const ready = vi.spyOn(device, 'ready');
      /** What is drawn in a frame, once all its pictures are there. */
      const drawnIn = (frame: Frame) => {
        ready.mockClear();
        for (const { key } of [...wonders.asleep(frame.look, untouched), ...wonders.needs(frame)]) held.add(key);
        for (const name of ready.mock.calls.flat()) told.add(name);
        const drawn: string[] = [];
        const draw: Draw = ({ pipeline }) => { drawn.push(pipeline); };
        wonders.ground(draw, frame);
        wonders.paint(draw, frame);
        wonders.over(draw, frame);
        return drawn;
      };
      const resting = new Set(drawnIn(over(id)));
      told.clear();
      const missed = new Map<string, number>();
      press?.({ part: 0, clock: 100, now: 0 });
      const ends = Math.min(course?.lasts('untouched') ?? 0, 60);
      for (let since = 0; since < ends; since += .1) {
        const frame = over(id, { since, now: since * 1000 });
        course?.visible?.(frame.look.ground, frame.look.view.scale);
        course?.update?.(since, false);
        for (const name of drawnIn(frame)) if (!resting.has(name) && !told.has(name) && !missed.has(name)) missed.set(name, since);
      }
      expect(ends).toBeGreaterThan(1);
      expect([...missed]).toEqual([]);
      ready.mockRestore();
    });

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
      ['alchemy', 0, [ALCHEMY_PICTURES.house, ALCHEMY_PICTURES.action]],
      ['ape', 0, [APE_PICTURES.hand, APE_PICTURES.cub]],
      ['fox', 0, [FOX_PICTURES.action]],
      ['web', WEB_TIME.part, [WEB_PICTURES.leg]],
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

    it.each([['veins', VEIN_PICTURES.light], ['city', CITY_PICTURES.city], ['dragon', DRAGON_PICTURES.embers], ['deer', DEER_PICTURES.times], ['army', ARMY_PICTURES.times], ['explosion', EXPLOSION_PICTURES.acts], ['duel', DUEL_PICTURES.arms]] as const)('put the %s back to sleep before anything of it shows where a picture is not to be had', async (id, { key }) => {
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
    const lands = (awake: Frame['awake'], changed: readonly ChangeId[] = []) => begin().lands({ ...over('nothing'), awake, changed: changedBy(changed) });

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

    it('keep the meadow until the fire of the explosion covers all of the crater', () => {
      const [before, burning, bare] = [-.1, .35, .7].map((after) => lands({ explosion: EXPLODES.bursts + after }));
      expect([before, burning, bare].map(({ changed }) => [...changed])).toEqual([[], [], ['explosion']]);
      expect([before, bare].map(({ up }) => up?.shares.explosion)).toEqual([0, 1]);
      expect(before.up).toMatchObject({ before: untouched, after: changedBy(['explosion']) });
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

  it('give the map back where their shaders are not to be had, above all the login, which nobody can leave by themselves', () => {
    const wonders = begin();
    const [ready, missing] = [vi.spyOn(device, 'ready').mockReturnValue(false), vi.spyOn(device, 'missing').mockReturnValue(false)];
    wonders.needs(over('link', { since: 0 }));
    expect([wonders.pace('link'), wonders.able('link')]).toEqual(['waits', true]);
    missing.mockReturnValue(true);
    expect([wonders.pace('link'), wonders.able('link')]).toEqual(['ends', false]);
    missing.mockReturnValue(false);
    expect(wonders.able('link')).toBe(true);
    for (const spy of [ready, missing]) spy.mockRestore();
  });

  describe('of which some are filmed', () => {
    const FILMED: readonly TargetId[] = ['kun', 'deer', 'army'];

    it('cannot be woken where the browser decodes no films, as far as it turns out', async () => {
      const wonders = begin({ knows: [] });
      // The tenth storey can remain shut independently of the decoder.
      const available = TARGET_IDS.filter((id) => wonders.able(id));
      expect(FILMED.every((id) => available.includes(id))).toBe(true);
      await vi.waitFor(() => { wonders.needs(over('kun', { since: 0 })); expect(wonders.able('kun')).toBe(false); });
      expect(available.filter((id) => !wonders.able(id))).toEqual(FILMED);
    });
  });

  it('only lie there where nothing moves', () => {
    const wonders = begin({ still: true });
    expect(TARGET_IDS.some((id) => wonders.able(id))).toBe(false);
    expect(wonders.needs(over('city', { near: true }))).toEqual([]);
    expect(wonders.moves(over('deer', { near: true }))).toMatchObject({ breath: [0, 0, 0], lifts: [0, 0, 0] });
    const drawn: string[] = [];
    wonders.paint((({ pipeline }) => { drawn.push(pipeline); }) as Draw, over('deer', { near: true }));
    expect(drawn).toEqual([]);
  });
});
