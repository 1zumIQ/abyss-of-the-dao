import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { WANDERER, type Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROWNS, EYES, SCENES } from '../art/deer';
import { holds } from '../art/ground';
import { changedBy } from '../art/lands';
import { wandererAt } from '../art/sites';
import type { WonderId } from '../art/wonders';
import { ARMY_COURSE } from '../life/army';
import { DARKENS, wakesFor } from '../life/deer';
import type { Device, Graphics } from '../render/device';
import type { Pace } from '../render/films';
import { groundOf, type Moment, type View } from '../render/look';
import type { Painting } from '../render/painting';
import type { Reports } from './contract';
import { runMap } from './map';

/** What the last frame showed, and by what it was painted. */
let view: View | undefined;
let moment: Moment | undefined;
/** Whether this browser can show what is filmed, and whether time goes on for what is awake. */
let [able, pace]: [boolean, Pace] = [true, 'goes'];
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin({ software: false } as Device, life); }) satisfies Graphics }));
vi.mock('../render/painting', () => ({
  createPainting: (_device: Device, _life: unknown, still: boolean): Painting => ({
    resize() {}, prepare() {}, letter() {}, able: () => able && !still, pace: () => pace,
    draw(...painted) {
      [view, moment] = painted;
      return true;
    },
  }),
}));

const FULL = { width: 1440, height: 900 };
const MINIMAP = { width: 380, height: 240 };
/** The ribs of the dragon, and open ground of its land. */
const RIBS: Point = [-10, -3240];
const LAVA: Point = [-900, -3900];
/** The eye of the Kun, just offshore. */
const EYE: Point = [2213, 3983];
/** The little lake over the eye of the deer, and its chin in the sea once it has changed the land. */
const LAKE = EYES.untouched.at;
const CHIN: Point = [5480, 1640];
/** The glacier over the host. */
const ICE: Point = [-770, 1550];

describe('a wonder', () => {
  const life = { current: createLifetime(liveRunner) };
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const play = (count: number, milliseconds = 80) => {
    for (let frame = 0; frame < count; frame += 1) {
      now += milliseconds;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    }
  };
  /** Frames of a sixtieth of a second, until the deer has been awake for so many seconds. */
  const playTo = (since: number) => { while ((moment?.awake.deer ?? 0) < since) play(1, 1000 / 60); };
  /** By how many CSS pixels the view goes up and down in half a second. */
  function trembles() {
    const heights = Array.from({ length: 30 }, () => { play(1, 1000 / 60); return (view?.north ?? NaN) * (view?.scale ?? NaN); });
    return Math.max(...heights) - Math.min(...heights);
  }
  const heard = { opened: [] as boolean[], pressed: [] as Parameters<Reports['onPress']>[], changed: [] as WonderId[] };

  /** Opens a map on the mortal world, or so many times closer about a spot, and tells where on the stage it shows one. */
  function begin(size = FULL, still = false, changed: readonly WonderId[] = [], about?: Point, closer = 1) {
    const page: Reports = { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onChanged: (id) => { heard.changed.push(id); }, onOpen: (open) => { heard.opened.push(open); }, onPress: (...press) => { heard.pressed.push(press); } };
    const map = runMap({ canvas: {} as OffscreenCanvas, ratio: 1, still, changed }, page, life.current);
    map.arrange({ size, overlays: { mini: size === MINIMAP, tools: [], tale: null }, labels: new Map(), course: null });
    map.heed({ people: new Map([['nanli', 1]]), chosen: new Set() });
    play(6);
    const shownIn = ({ east: middle, north: height, scale }: View = { east: NaN, north: NaN, scale: NaN }) => ([east, north]: Point): Point => [size.width / 2 + (east - middle) * scale, size.height / 2 - (north - height) * scale];
    if (about) map.zoom(closer, shownIn(view)(about), false);
    play(1);
    return { map, at: shownIn(view), /** Where a spot is by now. */ atNow: (spot: Point) => shownIn(view)(spot) };
  }
  const signOf = (id: string): Point => {
    const sign = moment?.signage.signs.find((each) => each.id === id);
    if (!sign?.present) throw new Error(`There is no mark for ${id}`);
    return [sign.x, sign.y];
  };
  const placed = ({ east, north, scale }: View = { east: NaN, north: NaN, scale: NaN }) => [east, north, scale].map((value) => value.toFixed(3));

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [frames, now, heard.opened, heard.pressed, heard.changed, view, moment, able, pace] = [[], 0, [], [], [], undefined, undefined, true, 'goes'];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([['dragon', RIBS, 1], ['kun', EYE, 1], ['deer', LAKE, 1], ['army', ICE, 6]] as const)('answers the mouse and wakes %s on a press without changing the choice', (id, spot, closer) => {
    const { map, at } = begin(FULL, false, [], spot, closer);
    map.hover(at(spot));
    play(3);
    expect(moment?.pointed).toBe(id);
    expect(heard.opened).toEqual([true]);
    map.press(at(spot), false);
    play(1);
    expect(moment?.awake[id]).toBeCloseTo(.08);
    expect(heard.pressed).toEqual([]);
  });

  it('follows a tap from the eastern water to the western water and returns to the original view', () => {
    const { map, at } = begin();
    const from = view;
    map.press(at(EYE), true);
    play(32);
    expect(view?.east).toBeGreaterThan(1750);
    map.press(at(EYE), true);
    play(104);
    expect(view?.east).toBeLessThan(-1750);
    play(95);
    expect(view).toEqual(from);
    expect(moment?.awake).toEqual({});
    expect(heard.pressed).toEqual([]);
  });

  it('is ground like any other where the browser cannot show it', () => {
    able = false;
    const { map, at } = begin();
    map.hover(at(RIBS));
    play(3);
    expect(moment?.pointed).toBeNull();
    map.press(at(RIBS), false);
    expect(heard.pressed).toEqual([['nanli', false]]);
    expect(moment?.awake).toEqual({});
  });

  it('sleeps on where what it takes cannot be had, and the camera flies back to where the reader was', () => {
    const { map, at } = begin();
    const from = view;
    const scale = () => view?.scale ?? NaN;
    map.press(at(EYE), true);
    play(60, 1000 / 60);
    expect(scale()).toBeGreaterThan(2 * (from?.scale ?? NaN));
    pace = 'ends';
    const steps = Array.from({ length: 170 }, () => { const before = scale(); play(1, 1000 / 60); return Math.abs(Math.log2(scale() / before)); });
    expect(moment?.awake.kun).toBeUndefined();
    expect(Math.max(...steps)).toBeLessThan(0.1);
    expect(placed(view)).toEqual(placed(from));
  });

  it.each([80, 1000 / 60, 1000 / 144])('waits where it is until what it takes has come, with a frame every %f milliseconds', (every) => {
    const { map, at } = begin();
    map.press(at(EYE), true);
    play(960 / every, every);
    const [since, seen] = [moment?.awake.kun ?? NaN, view];
    pace = 'waits';
    play(4800 / every, every);
    expect([moment?.awake.kun, view]).toEqual([since, seen]);
    pace = 'goes';
    play(10);
    expect(moment?.awake.kun).toBeCloseTo(since + 0.8);
  });

  it('leaves the map to the reader as long as it waits to begin', () => {
    const { map, at } = begin();
    pace = 'waits';
    map.press(at(LAKE), true);
    map.hover(at(RIBS));
    play(3);
    expect(moment).toMatchObject({ pointed: 'dragon', awake: { deer: 0 } });
    map.press(at(LAVA), false);
    expect(heard.pressed).toEqual([['nanli', false]]);
  });

  it('leaves the map to the reader in the middle of it as well, once it has had to wait for a while', () => {
    const { map, at, atNow } = begin();
    map.press(at(EYE), true);
    play(15);
    pace = 'waits';
    map.hover(atNow(EYE));
    play(5);
    // Whoever watches does not notice a short stop.
    expect(moment?.pointed).toBeNull();
    play(3);
    expect(moment?.pointed).toBe('kun');
    expect(heard.opened.at(-1)).toBe(true);
  });

  it.each([['begins', LAKE, 1], ['goes on', EYE, 15]] as const)('has nothing stay lit that the mouse came upon in the meantime once it %s', (_, spot, before) => {
    const { map, at, atNow } = begin();
    if (before === 1) pace = 'waits';
    map.press(at(spot), true);
    play(before);
    pace = 'waits';
    map.hover(atNow(spot));
    play(10);
    expect(moment?.pointed).not.toBeNull();
    pace = 'goes';
    play(2);
    expect(moment?.pointed).toBeNull();
    expect(heard.opened.at(-1)).toBe(false);
  });

  it('shakes the ground as long as its time goes by, and not while that stands still', () => {
    const { map, at } = begin();
    map.press(at(LAKE), true);
    playTo(DARKENS + 4.76);
    pace = 'waits';
    play(1);
    expect(trembles()).toBe(0);
    pace = 'goes';
    expect(trembles()).toBeGreaterThan(5);
    // The painting is told, for a slow device paints what moves with fewer pixels.
    expect(moment?.moving).toBe(true);
  });

  it('is felt around it and nowhere else', () => {
    const { map, at, atNow } = begin();
    map.press(at(LAKE), true);
    playTo(DARKENS + 1);
    // Nothing is named while the reader watches it in the dark, so nothing answers there either.
    expect(moment?.unnamed).toBe(true);
    map.press(signOf('qingqiu'), true);
    expect(heard.pressed).toEqual([]);
    map.visit('kunlun');
    playTo(DARKENS + 4.7);
    expect(trembles()).toBe(0);
    // Whoever has taken the camera gets the names back, also close by.
    expect(moment?.unnamed).toBe(false);
    for (const id of ['kunlun', 'penglai']) {
      map.visit(id);
      play(180, 1000 / 60);
      map.press(signOf(id), true);
    }
    expect(heard.pressed).toEqual([['kunlun', true], ['penglai', true]]);
    // Another one that the camera goes with is not in the dark.
    map.visit(null);
    play(180, 1000 / 60);
    map.press(atNow(EYE), true);
    play(60, 1000 / 60);
    expect(Object.keys(moment?.awake ?? {})).toEqual(['kun', 'deer']);
    expect(moment?.unnamed).toBe(false);
  });

  it('begins from the view that there is after a resize, and comes back to that', () => {
    const { map, at } = begin();
    const first = view;
    pace = 'waits';
    map.press(at(EYE), true);
    play(3);
    map.arrange({ size: { ...FULL, height: FULL.height - 56 }, overlays: { mini: false, tools: [], tale: null }, labels: new Map(), course: null });
    play(3);
    const resized = view;
    // The smaller stage frames the world anew.
    expect(resized?.scale).toBeLessThan(first?.scale ?? 0);
    pace = 'goes';
    play(32);
    expect(view?.east).toBeGreaterThan(1750);
    play(200);
    expect(moment?.awake).toEqual({});
    expect(placed(view)).toEqual(placed(resized));
  });

  // As when a phone is turned.
  it.each([['has the whole world before them', false], ['has moved the map', true]] as const)('goes on with the camera when the stage is resized under way, and brings a reader back who %s', (_, moved) => {
    const { map, atNow } = begin();
    const seenOn = (size: typeof FULL) => {
      map.arrange({ size, overlays: { mini: false, tools: [], tale: null }, labels: new Map(), course: null });
      play(1);
      return view;
    };
    if (moved) map.zoom(1.6, atNow(EYE), false);
    const turned = { width: 900, height: 900 };
    const views = [turned, FULL].map((size) => placed(seenOn(size)));
    // What the reader moves is framed for nothing any more.
    if (moved) map.pan(0, 0);
    map.press(atNow(EYE), true);
    play(42);
    const shot = view;
    expect(Math.abs((seenOn(turned)?.east ?? NaN) - (shot?.east ?? NaN))).toBeLessThan(150);
    expect(moment?.awake.kun).toBeGreaterThan(3);
    play(200);
    expect(moment?.awake).toEqual({});
    expect([placed(view), placed(seenOn(FULL))]).toEqual(views);
  });

  it('brings a reader back to their own view who pressed it again on the way there', () => {
    const { map, at, atNow } = begin();
    const from = view;
    map.press(at(EYE), true);
    play(60, 1000 / 60);
    pace = 'ends';
    play(20, 1000 / 60);
    pace = 'goes';
    const between = view;
    map.press(atNow(EYE), true);
    play(1, 1000 / 60);
    // It sets out from where the camera is.
    expect(Math.abs(Math.log2((view?.scale ?? NaN) / (between?.scale ?? NaN)))).toBeLessThan(0.1);
    play(300);
    expect(moment?.awake).toEqual({});
    expect(placed(view)).toEqual(placed(from));
  });

  it('does not keep a reader from the place they were flying to when they pressed it, if it cannot begin', () => {
    const { map, atNow } = begin();
    map.visit('penglai');
    play(60);
    const there = view;
    map.visit(null);
    play(60);
    map.visit('penglai');
    play(5);
    pace = 'ends';
    map.press(atNow(LAKE), true);
    play(60);
    expect(moment?.awake).toEqual({});
    expect(placed(view)).toEqual(placed(there));
  });

  it('gives the camera back to 天机阁 for a reader who followed that', () => {
    // It is on its way past the buried city just then.
    vi.spyOn(Math, 'random').mockReturnValue(2765 / 9000);
    const { map, atNow } = begin();
    /** How far from it the middle of the view is, to the east and to the north. */
    const beside = () => {
      const [east, north] = wandererAt(moment?.clock ?? NaN);
      return [(view?.east ?? NaN) - east, (view?.north ?? NaN) - north];
    };
    map.visit(WANDERER);
    play(60);
    const [east, north] = beside();
    pace = 'waits';
    map.press(atNow([-3000, -701]), true);
    play(3);
    const waiting = view;
    play(3);
    // Nothing follows it in the meantime, so that the painting can rest.
    expect(view).toBe(waiting);
    pace = 'goes';
    play(60);
    expect(moment?.awake.city).toBeGreaterThan(4);
    play(200);
    expect(moment?.awake).toEqual({});
    expect(Math.hypot(beside()[0] - east, beside()[1] - north)).toBeLessThan(5);
  });

  it('is not missed by a reader who goes with another one before it has begun', () => {
    const { map, at } = begin();
    pace = 'waits';
    map.press(at(LAKE), true);
    play(3);
    map.press(at(EYE), true);
    pace = 'goes';
    play(10);
    expect(Object.keys(moment?.awake ?? {})).toEqual(['kun']);
    expect(heard.changed).toEqual([]);
  });

  it('frames the buried city on a tap, lingers on the eastern tower and returns without changing the filter', () => {
    const { map, at } = begin();
    map.heed({ people: new Map([['ximo', 1]]), chosen: new Set(['ximo']) });
    const gate = at([-3000, -701]);
    map.zoom(4, gate, false);
    play(2);
    const from = view;
    map.press(gate, true);
    play(78);
    expect(moment?.awake.city).toBeDefined();
    const { east, scale } = view ?? { east: NaN, scale: NaN };
    play(58);
    // After the gust the view comes closer to the tower at the eastern end of the broken wall.
    const tower = -2490;
    expect(Math.abs((view?.east ?? NaN) - tower)).toBeLessThan(Math.abs(east - tower));
    expect(view?.scale).toBeGreaterThan(scale);
    play(42);
    expect(view).toEqual(from);
    expect(heard.pressed).toEqual([]);
  });

  it('keeps the selected capital’s distance lines off the nine veins and returns to the same view', () => {
    const { map, at } = begin();
    map.heed({ people: new Map([['luoyang', 1]]), chosen: new Set(['luoyang']) });
    const wall = at([-100, -250]);
    map.zoom(7, wall, false);
    const tale = { x: 270, y: 450, width: 540, height: 610 };
    map.arrange({ size: FULL, overlays: { mini: false, tools: [], tale }, labels: new Map(), course: null });
    map.hover(wall);
    play(3);
    const from = view;
    expect(moment?.pointed).toBe('veins');
    map.press(wall, true);
    play(80);
    expect(moment?.awake.veins).toBeDefined();
    expect(moment?.signage.told?.hideDistances).toBe(true);
    play(100);
    expect(view).toEqual(from);
    expect(moment?.signage.told?.hideDistances).toBe(false);
    expect(heard.pressed).toEqual([]);
  });

  it('leaves the capital its name and its mark until its veins begin', () => {
    const { map, at } = begin();
    const wall = at([-100, -250]);
    map.zoom(7, wall, false);
    play(3);
    pace = 'waits';
    map.press(wall, true);
    play(12);
    expect(moment?.awake.veins).toBe(0);
    map.press(signOf('luoyang'), true);
    expect(heard.pressed).toEqual([['luoyang', true]]);
    pace = 'goes';
    play(20);
    expect(() => signOf('luoyang')).toThrow('There is no mark');
  });

  it.each([
    ['its mark up close', [0, -283], 24, false, true],
    ['the walls from afar', [-100, -250], 3, false, false],
    ['the walls with reduced motion', [-100, -250], 24, true, false],
  ] as const)('still chooses Luoyang by %s', (_, spot, zoom, still, bySign) => {
    const { map, at } = begin(FULL, still);
    const target = at(spot);
    map.zoom(zoom, target, false);
    play(3);
    map.press(target, false);
    expect(heard.pressed).toEqual([['luoyang', bySign]]);
  });

  it('does not open a hidden mark through the fin and restores it after the crossing', () => {
    const { map, at } = begin();
    map.press(at(EYE), true);
    play(73);
    const voidSign = () => moment?.signage.signs.find(({ id }) => id === 'tianyuan');
    const sign = voidSign();
    if (!sign) throw new Error('Missing sign');
    expect(sign.present).toBe(false);
    map.press([sign.x, sign.y], true);
    expect(heard.pressed).toEqual([]);
    play(36);
    expect(voidSign()?.present).toBe(true);
  });

  it.each([['Kun', EYE, 42], ['deer', LAKE, 160]] as const)('leaves the camera with a reader who drags the map while the %s is up', (_, spot, after) => {
    const { map, at } = begin();
    map.press(at(spot), true);
    play(after);
    map.pan(120, -25);
    play(1);
    const held = view;
    play(400);
    expect(placed(view)).toEqual(placed(held));
  });

  it('goes on when it is pressed while it is awake', () => {
    const { map, at } = begin();
    map.press(at(RIBS), false);
    play(20);
    map.press(at(RIBS), false);
    play(1);
    expect(moment?.awake.dragon).toBeGreaterThan(1);
  });

  it('leaves the ground beside it to its land', () => {
    const { map, at } = begin();
    map.press(at(LAVA), false);
    expect(heard.pressed).toEqual([['nanli', false]]);
  });

  it('leaves a press to its land where it is too small to be meant', () => {
    const { map, at } = begin(MINIMAP);
    map.press(at(RIBS), false);
    play(1);
    expect(heard.pressed).toEqual([['nanli', false]]);
    expect(moment?.awake).toEqual({});
  });

  it('is a part of the painting and no more where the reader wants nothing to move', () => {
    const { map, at } = begin(FULL, true);
    map.press(at(RIBS), false);
    play(3);
    expect(heard.pressed).toEqual([['nanli', false]]);
    expect(moment?.awake).toEqual({});
  });

  describe('that changes its land', () => {
    const untouched = changedBy([]);
    /** Frames that show so many seconds. */
    const seconds = (count: number) => Math.ceil(count / 0.08);
    const whole = seconds(wakesFor('untouched')) + 2;

    it('does so once its time goes by, and not before', () => {
      const { map, at } = begin();
      pace = 'waits';
      map.press(at(LAKE), true);
      play(40);
      expect(moment).toMatchObject({ changed: untouched, awake: { deer: 0 } });
      expect(heard.changed).toEqual([]);
      pace = 'goes';
      play(2);
      expect(heard.changed).toEqual(['deer']);
    });

    it('leaves it as it was for a reader who moves on before anything has begun', () => {
      const { map, at } = begin();
      pace = 'waits';
      map.press(at(LAKE), true);
      play(3);
      map.pan(20, 0);
      pace = 'goes';
      play(whole);
      expect(moment).toMatchObject({ changed: untouched, awake: {} });
      expect(heard.changed).toEqual([]);
    });

    it.each([['deer', LAKE, 1], ['army', ICE, 6]] as const)('does so for good, and says so once: the %s', (id, spot, closer) => {
      const { map, at } = begin(FULL, false, [], spot, closer);
      map.press(at(spot), false);
      play(seconds(4));
      // Until it sleeps again the painting goes by the land on which it was woken.
      expect(moment?.changed).toBe(untouched);
      play(whole);
      expect(moment).toMatchObject({ changed: changedBy([id]), awake: {} });
      expect(heard).toMatchObject({ changed: [id], pressed: [] });
    });

    it('leaves alone what another has changed', () => {
      const { map, at } = begin(FULL, false, ['deer'], ICE, 6);
      map.press(at(ICE), false);
      play(seconds(ARMY_COURSE.lasts('untouched')) + 2);
      expect(moment).toMatchObject({ changed: changedBy(['army', 'deer']), awake: {} });
      expect(heard.changed).toEqual(['army']);
    });

    it('does so even where the rest of it cannot be had', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(seconds(4));
      pace = 'ends';
      play(1);
      expect(moment).toMatchObject({ changed: changedBy(['deer']), awake: {} });
    });

    it('wakes again from the land that it has changed, wherever it lies on that', () => {
      const { map, at } = begin(FULL, false, ['deer']);
      map.press(at(LAKE), false);
      play(2);
      expect(moment?.awake).toEqual({});
      map.press(at(CHIN), false);
      play(2);
      expect(moment?.awake.deer).toBeGreaterThan(0);
      // That it will never be again as it was the page knows already.
      expect(heard.changed).toEqual([]);
    });

    it('leaves the camera with the reader where it has nothing new to show, and answers from the spot that they pressed', () => {
      const { map, at, atNow } = begin(FULL, false, ['army'], ICE, 6);
      const [from, spot]: [View | undefined, Point] = [view, [-700, 1600]];
      map.hover(at(spot));
      play(3);
      map.press(at(spot), false);
      play(seconds(1));
      expect(view).toEqual(from);
      expect(moment).toMatchObject({ pointed: 'army', moving: false });
      expect(moment?.awake.army).toBeGreaterThan(0.9);
      for (const told of [moment?.pressed.army, moment?.pointer]) expect(told).toEqual(spot.map((value) => expect.closeTo(value, 3)));
      // It goes on under a reader who moves the map, and lies where it was touched.
      map.pan(120, 40);
      play(1);
      map.hover(atNow([-760, 1540]));
      play(seconds(1));
      expect(moment?.awake.army).toBeGreaterThan(1.8);
      expect(moment?.pressed.army?.[0]).toBeCloseTo(spot[0], 3);
      expect(moment?.pointer?.[0]).toBeCloseTo(-760, 3);
      const moved = placed(view);
      play(seconds(ARMY_COURSE.lasts('changed')));
      expect([moment?.awake, placed(view)]).toEqual([{}, moved]);
      expect(heard).toMatchObject({ changed: [], pressed: [] });
    });

    it('is shown whole while it is up, and leaves the reader where they were', () => {
      const { map, at } = begin();
      const before = view;
      map.press(at(LAKE), false);
      play(seconds(DARKENS + SCENES.rise + 1));
      const shown = groundOf(view as View, FULL);
      for (const spot of CROWNS) expect(holds(shown, spot), spot.join()).toBe(true);
      expect(view?.scale).toBeGreaterThan((before?.scale ?? 0) * 3);
      play(whole);
      expect(placed(view)).toEqual(placed(before));
    });
  });
});
