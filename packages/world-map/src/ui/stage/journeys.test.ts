import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { atSpan } from '../art/cranes';
import { EYES } from '../art/deer';
import { changedBy } from '../art/lands';
import { LINK } from '../art/link';
import { HOLLOW } from '../art/market';
import { REFLECTIONS } from '../art/moons';
import { onPeak, PEAK_ROOT } from '../art/peak';
import { CARP, HUNDRED_PICTURE, MARKET_PICTURES, TENTH_PICTURES } from '../art/pictures';
import { RABBIT, RABBIT_SHEET } from '../art/rabbit';
import { TENTH } from '../art/tenth';
import { WEDDING_SHEET } from '../art/wedding';
import { LINK_TIME } from '../life/link';
import { MOON_TIME } from '../life/moons';
import { BEND } from '../life/peaches';
import type { Stay } from '../life/stay';
import { contentsOf, picturesIn } from '../render/contents';
import type { Graphics } from '../render/device';
import { lookAt, type Moment, type View } from '../render/look';
import type { Painting } from '../render/painting';
import { lengthOf, PIPELINES, PLACES, type Pipeline } from '../render/pipelines';
import type { Reports } from './contract';
import { runMap } from './map';

let surroundings: ReturnType<typeof createSurroundings>;
/** What the last frame showed. */
let last: Readonly<{ view: View; moment: Moment; hands: Painting['hands'] }> | undefined;
let replaceDevice: () => void;
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => {
  let session = life.child();
  begin(surroundings.device, session);
  replaceDevice = () => {
    session.close();
    session = life.child();
    begin({ ...surroundings.device, lost: false }, session);
  };
}) satisfies Graphics }));
vi.mock('../render/painting', async (original) => {
  const { createPainting } = await original<typeof import('../render/painting')>();
  return {
    createPainting: (...given: Parameters<typeof createPainting>) => {
      const painting = createPainting(...given);
      return { ...painting, draw: (view: View, moment: Moment) => { last = { view, moment, hands: painting.hands }; return painting.draw(view, moment); } };
    },
  };
});

const STAGE = { width: 1440, height: 900 };
/** The little lake over the eye of the deer, the eye of the Kun, just offshore, and the gate of the buried city. */
const [LAKE, EYE, GATE]: readonly [Point, Point, Point] = [EYES.untouched.at, [2213, 3983], [-3000, -701]];

/** A press goes through the stage, the wonders, their pictures and their films, and none of these is pretended here. */
describe('a map as a whole', () => {
  const life = { current: createLifetime(liveRunner) };
  const pass = async (seconds: number) => {
    for (let left = Math.round(seconds * 60); left > 0; left -= 1) {
      surroundings.frame();
      await new Promise((done) => { setImmediate(done); });
    }
  };
  async function begin(onPress: Reports['onPress'] = () => {}, still = false, { stay, onStay = () => {}, onFind = () => {} }: { stay?: Stay } & Partial<Pick<Reports, 'onStay' | 'onFind'>> = {}) {
    const map = runMap({ canvas: {} as OffscreenCanvas, still, stay }, { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onOpen() {}, onPress, onStay, onFind, onShowing() {} }, life.current);
    map.arrange({ size: STAGE, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart: false }, labels: new Map(), course: null });
    map.heed({ people: new Map([['kunlun', 1]]), chosen: new Set() });
    await pass(1);
    return map;
  }
  const at = ([east, north]: Point): Point => {
    const { view } = last ?? { view: { east: NaN, north: NaN, scale: NaN } };
    return [STAGE.width / 2 + (east - view.east) * view.scale, STAGE.height / 2 - (north - view.north) * view.scale];
  };
  const awake = () => last?.moment.awake ?? {};
  const painted = (name: Pipeline) => surroundings.painted?.passes.some(({ moves }) => moves.some(({ pipeline }) => pipeline === name));
  /** What each instance is drawn with. */
  const rows = (name: 'market' | 'tails' | 'wedding') => surroundings.painted?.passes.flatMap(({ moves }) => moves).flatMap(({ pipeline, stream }) => {
    if (pipeline !== name || !stream) return [];
    const length = lengthOf(PIPELINES[name].instances);
    return Array.from({ length: stream.length / length }, (_, i) => surroundings.painted!.streams.slice(stream.from + i * length, stream.from + (i + 1) * length));
  }) ?? [];
  const instances = (name: 'market' | 'tails') => rows(name).length;
  /** One number of every draw. */
  const told = (name: 'skiff' | 'ferry' | 'poses', key: string) => {
    const { from } = PLACES[name].places.find((place) => place.name === key)!;
    const { passes, numbers } = surroundings.painted!;
    return passes.flatMap(({ moves }) => moves.filter(({ pipeline }) => pipeline === name).map((draw) => numbers[draw.numbers + from]));
  };
  const market = () => instances('market');
  /** The drawing of the rabbit followed by any ice flowers still aloft. */
  const gallery = () => told('poses', 'pose');

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    surroundings = createSurroundings();
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lets no scene begin under the chart, and starts it once the reader is back', async () => {
    const found: string[] = [];
    const map = await begin(undefined, false, { onFind: (id) => { found.push(id); } });
    const arrange = (chart: boolean) => { map.arrange({ size: STAGE, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart }, labels: new Map(), course: null }); };
    map.seek('isle');
    arrange(true);
    await pass(14);
    expect(found).toEqual([]);
    arrange(false);
    map.seek('isle');
    await pass(14);
    expect(found).toEqual(['isle']);
  });

  describe('where the driver refuses a shader', () => {
    /** It takes the driver a moment to come to that. */
    const refuses = (...refused: readonly Pipeline[]) => {
      let asked = 0;
      Object.assign(surroundings.device, {
        ready: (...names: readonly Pipeline[]) => { asked += Number(names.some((name) => refused.includes(name))); return !names.some((name) => refused.includes(name)); },
        missing: (...names: readonly Pipeline[]) => asked > 20 && names.some((name) => refused.includes(name)),
      });
    };
    const approach = async (map: Awaited<ReturnType<typeof begin>>) => {
      for (let step = 0; step < 6; step += 1) {
        const { view: { east, north, scale } } = last!;
        map.zoom(.5 / scale, undefined, false);
        map.pan((east - LINK.rift[0]) * scale, (LINK.rift[1] - north) * scale);
        await pass(.1);
      }
    };

    it.each<readonly [string, Pipeline]>([['the way into the rift', 'passage'], ['what lies behind it', 'loginDiscs'], ['the world that is woven at the end', 'woven']])('lets the reader go who has touched the rift, if it is one for %s', async (_, name) => {
      const stays: Stay[] = [];
      const map = await begin(undefined, false, { onStay: (stay) => { stays.push(stay); } });
      await approach(map);
      map.press(at(LINK.rift), false, 1);
      expect(stays).toEqual(['entering']);
      refuses(name);
      await pass(LINK_TIME.stands + 1);
      expect(stays).toEqual(['entering', 'free']);
      expect(awake().link).toBeUndefined();
      // The rift does not take them in once more.
      await approach(map);
      map.press(at(LINK.rift), false, 1);
      expect(stays).toHaveLength(2);
    });

    it.each<readonly [string, Pipeline]>([['the rift', 'loginVoid'], ['the map itself', 'scene']])('holds nobody to the rift, if it is one for %s', async (_, name) => {
      const stays: Stay[] = [];
      refuses(name);
      await approach(await begin(undefined, false, { stay: 'held', onStay: (stay) => { stays.push(stay); } }));
      expect(stays).toEqual(['free']);
    });
  });

  it('pauses the ripple while the device is lost and resumes it on the replacement', async () => {
    const map = await begin();
    map.visit('qingyinhu');
    await pass(4);
    map.press(at(REFLECTIONS[0].at), true);
    await pass(.3);
    const before = awake().moons;
    expect(before).toBeGreaterThan(0);
    Object.assign(surroundings.device, { lost: true });
    await pass(MOON_TIME.calm);
    expect(awake().moons).toBe(before);
    replaceDevice();
    await pass(.4);
    expect(awake().moons).toBeGreaterThan(before!);
  });

  it('still answers on the second reflection after replacing the graphics device', async () => {
    const onPress = vi.fn<Reports['onPress']>();
    const map = await begin(onPress);
    map.visit('qingyinhu');
    await pass(4);
    map.press(at(REFLECTIONS[0].at), true);
    await pass(MOON_TIME.calm + .2);
    replaceDevice();
    await pass(1);
    map.press(at(REFLECTIONS[1].at), true);
    await pass(.2);
    expect(awake().moons).toBeGreaterThan(0);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('paints one more moon per calm, then the carp takes eight and leaves the first where it was', async () => {
    const map = await begin();
    map.visit('qingyinhu');
    await pass(4);
    const counts: number[] = [];
    let first: number[] | undefined;
    let lastMoon: number[] | undefined;
    vi.spyOn(surroundings.device, 'submit').mockImplementation(({ passes, streams }) => {
      const light = passes.find(({ on }) => on === 'canvas')?.moves.find(({ pipeline }) => pipeline === 'moon')?.stream;
      if (!light) return;
      const count = light.length / lengthOf('moon');
      if (count !== counts.at(-1)) counts.push(count);
      if (count === 1) {
        lastMoon = [...streams.subarray(light.from, light.from + 2)];
        first ??= lastMoon;
      }
    });
    const touch = () => map.press(at(REFLECTIONS[0].at), true);
    for (let i = 0; i < 7; i++) {
      touch();
      await pass(MOON_TIME.calm + .1);
    }
    expect(surroundings.asked).not.toContain(CARP.url);
    touch();
    await pass(MOON_TIME.leap);
    expect(surroundings.asked).toContain(CARP.url);
    expect(counts).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    touch();
    await pass(MOON_TIME.end - MOON_TIME.leap + .2);
    expect(counts.slice(9)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(lastMoon).toEqual(first);
    touch();
    await pass(MOON_TIME.calm + .1);
    expect(counts.at(-1)).toBe(2);
  });

  it('plays the chase from the stall without waking the tenth storey or taking the view', async () => {
    const map = await begin();
    map.visit('wanbaolou');
    await pass(3);
    const stall: Point = [-33.85, -58.4];
    map.zoom(2, at(stall), false);
    await pass(.8);
    const home = last?.view;
    map.press(at(stall), true);
    await pass(4);
    expect(painted('bargain')).toBe(true);
    expect(awake().tenth).toBeUndefined();
    expect(last?.view).toEqual(home);
    await pass(7);
    expect(last?.view).toEqual(home);
    expect(awake().bargain).toBeUndefined();
  });

  it('answers only at the lit window and keeps the room for a late tap until the curtain closes', async () => {
    const map = await begin();
    map.zoom(60, at(TENTH.lamp), false);
    await pass(.5);
    map.press(at(TENTH.lamp), false);
    await pass(.1);
    expect(awake().tenth).toBeUndefined();

    for (let step = 0; step < 60 && !painted('tenth'); step++) await pass(.1);
    map.press(at([3, 54]), false); // The dark shutter next to it.
    await pass(6.6);
    expect(painted('tenth')).toBe(true);
    expect(surroundings.asked).not.toContain(TENTH_PICTURES.curtain.url);

    const [x, y] = at([TENTH.bounds[2], TENTH.lamp[1]]);
    map.press([x + 4, y], true);
    await pass(4.8);
    expect(awake().tenth).toBeGreaterThan(4);
    expect(painted('tenth')).toBe(true);
    await pass(3.3);
    expect(painted('tenth')).toBe(false);
  });

  it('lights the room on a fingertip tap beside the needle without a hover, and leaves the view alone', async () => {
    const map = await begin();
    map.visit('xingchenta');
    await pass(4);
    const tip: Point = [4.3, 3386.5];
    map.zoom(2, at(tip), false);
    await pass(.6);
    const before = last?.view;
    expect(surroundings.asked).not.toContain(HUNDRED_PICTURE.url);
    const [x, y] = at(tip);
    map.press([x + 14, y], true);
    await pass(1.6);
    expect(painted('hundred')).toBe(true);
    expect(last?.view).toEqual(before);
    await pass(10.4);
    expect(painted('hundred')).toBe(false);
    expect(last?.view).toEqual(before);
  });

  it('puts out all four lights at a touch of the mouse, even halfway through lighting them again', async () => {
    const map = await begin();
    expect(surroundings.asked).not.toContain(MARKET_PICTURES.lamps.url);
    map.zoom(45, at(HOLLOW), false);
    await pass(.8);
    expect(market()).toBe(4);
    map.hover(at(HOLLOW));
    await pass(.05);
    expect(market()).toBe(0);
    map.hover(null);
    await pass(1.4);
    expect(market()).toBe(2);
    map.hover(at(HOLLOW));
    await pass(4);
    expect(market()).toBe(0);
    expect(surroundings.asked).not.toContain(MARKET_PICTURES.porters.url);
  });

  it('leaves a press at the market to the map where nothing moves', async () => {
    const press = vi.fn();
    const map = await begin(press, true);
    map.zoom(45, at(HOLLOW), false);
    await pass(1);
    expect(market()).toBe(4);
    map.press(at(HOLLOW), false);
    expect(press).toHaveBeenCalledOnce();
  });

  it('lets a tap send the porters into hiding until the lights have been back for a while', async () => {
    const map = await begin();
    map.zoom(45, at(HOLLOW), false);
    await pass(5);
    expect(market()).toBeGreaterThan(4);
    map.press(at(HOLLOW), true);
    await pass(.05);
    expect(market()).toBe(0);
    await pass(2.6);
    expect(market()).toBe(4);
    await pass(2);
    expect(market()).toBeGreaterThan(4);
  });

  it.each(['hover', 'tap'])('leaves only the wake after a %s near the skiff without moving the camera or clearing the choice', async (gesture) => {
    const press = vi.fn();
    const map = await begin(press);
    const notch: Point = [-2340, -1210];
    // Only the hull, boatman and paddle are cut by the surface. The tracks lie on top.
    const aboveSand = () => told('skiff', 'cut').some(Boolean);
    map.zoom(24, at(notch), false);
    await pass(11);
    const view = last?.view;
    expect(aboveSand()).toBe(true);
    if (gesture === 'hover') map.hover(at(notch));
    else map.press(at(notch), true);
    await pass(6);
    expect(aboveSand()).toBe(false);
    expect(painted('skiff')).toBe(true);
    expect(last?.view).toEqual(view);
    expect(press).not.toHaveBeenCalled();
  });

  it('opens the ridge even between two distant pointer samples, then buries the sky again', async () => {
    const map = await begin();
    map.visit('jingxiang');
    await pass(4);
    map.hover(at([-1603, -246]));
    await pass(.05);
    map.hover(at([-1507, -228]));
    await pass(.5);
    expect(painted('dunes')).toBe(true);
    await pass(3.5);
    expect(painted('dunes')).toBe(false);
  });

  it('catches a finger entering from beside the ridge even as the map follows the whole drag', async () => {
    const map = await begin();
    map.visit('jingxiang');
    await pass(4);
    const ridge: Point = [-1555, -237];
    const [x, y] = at(ridge);
    const [west, south] = at([-1601, -246]);
    map.hover([west, south], true);
    await pass(.05);
    map.pan(x - west, y - south);
    map.hover([x, y], true);
    map.hover(null, true);
    await pass(.4);
    expect(painted('dunes')).toBe(true);
    expect(at(ridge)[0] - x).toBeCloseTo(x - west);
    expect(at(ridge)[1] - y).toBeCloseTo(y - south);
  });

  it('leaves the ridge undisturbed by a slow pass', async () => {
    const map = await begin();
    map.visit('jingxiang');
    await pass(4);
    const [x, y] = at([-1555, -237]);
    for (let dx = -30; dx <= 30; dx += 10) {
      map.hover([x + dx, y]);
      await pass(.1);
    }
    expect(painted('dunes')).toBe(false);
  });

  it('adds just one tail to the nine even on a fast crossing, then loses it without a pointer leave', async () => {
    const map = await begin();
    map.visit('qingqiu');
    await pass(7.6);
    expect(instances('tails')).toBe(9);
    map.hover(at([2918, 1178]));
    await pass(.05);
    map.hover(at([3114, 1178]));
    await pass(.1);
    expect(instances('tails')).toBe(10);
    await pass(1);
    expect(instances('tails')).toBe(9);
    await pass(5);
    expect(painted('tails')).toBe(false);
  });

  it('trails the dragging finger through the mist while the ground stays under it', async () => {
    const map = await begin();
    map.visit('qingqiu');
    await pass(4);
    const mist: Point = [2991, 1174];
    // The nine have grains of their own, and the drawn one the next.
    const drawn = () => rows('tails').find((row) => row[8] === 9);
    const [x, y] = at(mist);
    map.hover([x, y], true);
    await pass(.1);
    expect(drawn()).toBeUndefined();
    map.pan(90, 0);
    map.hover([x + 90, y], true);
    await pass(.05);
    const [root, , tip] = drawn()!;
    expect(at(mist)[0]).toBeCloseTo(x + 90);
    expect(tip).toBeLessThan(root);
    await pass(1);
    expect(drawn()).toBeUndefined();
  });

  it('waits for the ferry to dock and takes a single crossing without zooming or choosing a place', async () => {
    const press = vi.fn();
    const map = await begin(press);
    const berth: Point = [-324.55, -2170.5];
    map.visit('huangquan');
    await pass(3);
    map.zoom(4, at(berth), false);
    await pass(3);
    const view = last?.view;
    // The boat is still rounding the bend. The same tap at the berth calls the shadows.
    map.press(at([-329.6, -2167.2]), false);
    await pass(3);
    map.press(at(berth), true);
    // None of the shadows has risen from the water.
    expect(told('ferry', 'reflected').filter((share) => share > 0 && share < 1)).toEqual([]);
    await pass(.3);
    map.press(at(berth), false, 2);
    await pass(.4);
    expect(told('ferry', 'reflected').filter((share) => share > 0 && share < 1)).not.toEqual([]);
    expect(last?.view).toEqual(view);
    expect(press).not.toHaveBeenCalled();
  });

  it('takes one catch on a dip of the float and keeps early and repeated taps out of the gallery', async () => {
    const press = vi.fn();
    const map = await begin(press);
    const cork: Point = [117.5, -868.85];
    map.visit('jiankang');
    await pass(4);
    map.zoom(5, at(cork), false);
    await pass(1);
    const before = last?.view;
    map.press(at(cork), false);
    await pass(1.25);
    expect(last?.hands.under(cork, 0)).toBeDefined();
    map.press(at(cork), true);
    await pass(.15);
    expect(last?.hands.under(cork, 0)?.tap).toBeUndefined();
    map.press(at(cork), false, 2);
    await pass(.7);
    // The line is out of the water with what it has caught.
    expect(last?.hands.under(cork, 0)).toBeUndefined();
    expect(last?.view).toEqual(before);
    expect(press).not.toHaveBeenCalled();
  });

  it('lifts the curtain on a tap and leaves the flagstone to the ground once the chair has moved on', async () => {
    const press = vi.fn<Reports['onPress']>();
    const map = await begin(press);
    // The flagstone between the pavilion and the first steps.
    const stone: Point = [-82.2, -291.5];
    map.visit('luoyang');
    await pass(3);
    map.zoom(8, at(stone), false);
    await pass(6);
    const curtain = () => rows('wedding').find((row) => row[5] === WEDDING_SHEET.rows.indexOf('silk'))?.[4];
    map.press(at(stone), true);
    await pass(.8);
    expect(press).not.toHaveBeenCalled();
    expect(curtain()).toBeGreaterThan(0);
    await pass(1);
    expect(curtain()).toBe(0);
    await pass(8);
    map.press(at(stone), false);
    await pass(.25);
    expect(press).toHaveBeenCalledWith(null, false);
  });

  it.each([
    ['the thief', false, 628, 276],
    ['the pursuing bird', true, 486, 251],
  ] as const)('startles the cranes on a tap over %s and leaves the camera on the bridge', async (_, finger, x, y) => {
    const map = await begin();
    map.visit('xinglingu');
    await pass(3);
    map.zoom(8, at(atSpan(672, 408)), false);
    // The birds over the falls in the stage's view just before the tap.
    await pass(7.76);
    const view = last?.view;
    const bird = () => last?.hands.under(atSpan(x, y), .5);
    expect(bird()).toBeDefined();
    map.press(at(atSpan(x, y)), finger);
    await pass(1 / 60);
    // They answer nobody while they flee.
    expect(bird()).toBeUndefined();
    expect(last?.view).toEqual(view);
  });

  it('carries the whole view with each drag while only the small peak lags, then steps home', async () => {
    const map = await begin();
    map.visit('shushan');
    await pass(4);
    const [x, y] = at(PEAK_ROOT);
    // In the still painting this point is mist, west of both pines.
    const lags = () => last?.hands.under(onPeak(104, 390), 0) !== undefined;
    map.pan(-50, 15, 'start');
    map.pan(-50, 15, 'move');
    await pass(.1);
    expect(at(PEAK_ROOT)).toEqual([expect.closeTo(x - 100), expect.closeTo(y + 30)]);
    expect(lags()).toBe(false);
    map.hover([360, 410], true);
    map.pan(100, -30, 'start');
    await pass(.65);
    expect(lags()).toBe(true);
    map.hover(null, true);
    await pass(.1);
    expect(at(PEAK_ROOT)).toEqual([expect.closeTo(x), expect.closeTo(y)]);
    expect(lags()).toBe(true);
    await pass(1.32);
    expect(lags()).toBe(false);

    // Bringing the peak into view mid-drag cannot revive a lag from a previous gesture.
    map.pan(-x - 80, 0);
    map.pan(20, 0, 'start');
    map.pan(x + 60, 0, 'move');
    await pass(.1);
    expect(lags()).toBe(false);
  });

  it('takes a tap on the displaced western flank without selecting Shushan or moving the camera', async () => {
    const pressed = vi.fn();
    const map = await begin(pressed);
    map.visit('shushan');
    await pass(4);
    map.pan(-100, 0, 'start');
    map.pan(100, 0, 'start');
    await pass(.1);
    const view = last?.view;
    // In the still painting this point is mist, west of both pines.
    map.press(at(onPeak(104, 390)), true);
    await pass(1.4);
    // The mountain has run for the clouds.
    expect(last?.hands.under(PEAK_ROOT, 0)).toBeUndefined();
    expect(pressed).not.toHaveBeenCalled();
    expect(last?.view).toEqual(view);
  });

  it('waits for a continuous pause by the peach path, then lets the reader follow the chase', async () => {
    const map = await begin();
    map.zoom(45, at(BEND), false);
    map.approach(1);
    await pass(1.3);
    map.pan(22, 0);
    await pass(1.3);
    expect(painted('peaches')).toBe(false);
    await pass(1.6);
    map.pan(-48, 16);
    await pass(.1);
    expect(painted('peaches')).toBe(true);
    map.approach(.4);
    await pass(.2);
    expect(painted('peaches')).toBe(false);
    map.approach(1);
    await pass(.5);
    expect(painted('peaches')).toBe(false);
  });

  it('hides the pestle and lets the last flowers fall, then drops fresh ones only after the mouse leaves', async () => {
    const map = await begin();
    map.visit(RABBIT.place);
    await pass(3);
    const spot = at([75, 3102]);
    map.zoom(3, spot, false);
    map.hover(spot);
    await pass(.5);
    map.press(spot, false);
    await pass(3);
    expect(gallery()).toEqual([RABBIT_SHEET.hidden]);
    map.hover(null);
    await pass(1);
    expect(gallery()).toHaveLength(1);
    await pass(.42);
    const [working, ...flowers] = gallery();
    expect(working).toBeLessThan(RABBIT_SHEET.raised);
    expect([1, 2]).toContain(flowers.length);
  });

  it('takes three rapid taps over the gallery without zooming, remains a stone and gets up again on touch screens', async () => {
    const map = await begin();
    map.visit(RABBIT.place);
    await pass(3);
    // At this zoom the visible rabbit is just over twenty CSS pixels wide. The fingertip lands by the tail.
    const spot = at([78.5, 3102]);
    map.zoom(1.1, spot, false);
    await pass(.5);
    const held = last?.view;
    for (const clicks of [1, 2, 3]) map.press(spot, true, clicks);
    await pass(2.5);
    expect(gallery()).toEqual([RABBIT_SHEET.stone]);
    expect(last?.view).toEqual(held);
    await pass(4.1);
    expect(gallery()[0]).toBeLessThan(RABBIT_SHEET.raised);
  });

  it('wakes the deer once all that it takes has come', async () => {
    const map = await begin();
    surroundings.network.picture = (url) => (url.includes('deer-standing') ? 'stalls' : 'comes');
    map.press(at(LAKE), true);
    await pass(0.5);
    expect(awake()).toEqual({ deer: 0 });
    surroundings.resume();
    await pass(0.5);
    expect(awake().deer).toBeGreaterThan(0.3);
  });

  it.each([
    ['the Kun, whose sea could not be loaded while the mouse rested on it', EYE, 1.5, 'breach'], ['the Kun, whose sea cannot be loaded', EYE, 0, 'breach'], ['the city, whose sheets cannot be loaded', GATE, 0, 'city'],
  ] as const)('leaves the camera where it is, or brings it back without a jump, for %s', async (_, spot, rests, missing) => {
    const map = await begin();
    if (missing === 'breach') surroundings.network.film = () => new ReadableStream({ start(stream) { stream.error(new TypeError('offline')); } });
    else surroundings.network.picture = (url) => (/city-time|city\.avif/.test(url) ? 'fails' : 'comes');
    if (missing === 'city') map.zoom(8, at(spot), false);
    await pass(0.5);
    const from = last?.view;
    map.hover(at(spot));
    await pass(rests);
    map.press(at(spot), true);
    let [widest, before] = [0, from?.scale ?? NaN];
    for (let frame = 0; frame < 180; frame += 1) {
      await pass(1 / 60);
      const { scale = NaN } = last?.view ?? {};
      [widest, before] = [Math.max(widest, Math.abs(Math.log2(scale / before))), scale];
    }
    expect(awake()).toEqual({});
    expect(widest).toBeLessThan(0.1);
    expect(last?.view.scale).toBeCloseTo(from?.scale ?? NaN);
  });

  it('wakes it on a press after it could not be loaded for a while', async () => {
    const map = await begin();
    surroundings.network.picture = (url) => (url.includes('deer-') ? 'fails' : 'comes');
    map.press(at(LAKE), true);
    await pass(0.5);
    expect(awake()).toEqual({});
    surroundings.network.picture = () => 'comes';
    // Nothing is asked for again right after it has failed.
    await pass(6);
    map.press(at(LAKE), true);
    await pass(1);
    expect(awake().deer).toBeGreaterThan(0.5);
  });

  it('lets the deer go on while the Kun waits for its sea', async () => {
    const map = await begin();
    surroundings.network.film = (film, file) => (film === 'kun-breach' ? new ReadableStream() : new ReadableStream({ start(stream) { stream.enqueue(file.slice(0, file.length - 1)); } }));
    map.press(at(LAKE), true);
    await pass(3);
    map.visit(null);
    await pass(3);
    const before = awake().deer ?? NaN;
    map.press(at(EYE), true);
    await pass(3);
    expect(awake().deer).toBeCloseTo(before + 3, 1);
    // Its time stands still as the sea is about to open.
    expect(awake().kun).toBeCloseTo(1.2, 1);
  });

  it('loads nothing but the painting of what a flight passes by, and all that its end shows', async () => {
    const map = await begin();
    map.visit('kunlun');
    await pass(4);
    surroundings.asked.length = 0;
    map.visit('wanfa');
    await pass(4);
    const { view, moment } = last ?? {};
    expect(moment?.passing).toBe(false);
    const shown = picturesIn(contentsOf(lookAt(view ?? { east: NaN, north: NaN, scale: NaN }, { ...STAGE, ratio: 1 }), false, changedBy([]))).map(({ url }) => url);
    const asked = surroundings.asked.filter((url) => !url.includes('/tiles/'));
    expect(asked.length).toBeGreaterThan(3);
    expect(asked.filter((url) => !shown.includes(url))).toEqual([]);
  });

  it('asks for nothing more of where a flight went once the reader has stopped it', async () => {
    const map = await begin();
    map.visit('kunlun');
    await pass(4);
    surroundings.network.picture = () => 'stalls';
    map.visit('wanfa');
    await pass(.2);
    map.pan(0, 0, 'start');
    surroundings.network.picture = () => 'comes';
    surroundings.asked.length = 0;
    surroundings.resume();
    await pass(2);
    const { view } = last ?? {};
    const shown = picturesIn(contentsOf(lookAt(view ?? { east: NaN, north: NaN, scale: NaN }, { ...STAGE, ratio: 1 }), false, changedBy([]))).map(({ url }) => url);
    expect(surroundings.asked.filter((url) => !shown.includes(url))).toEqual([]);
  });
});
