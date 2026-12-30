import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { WANDERER, type Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { CROWNS, EYES, SCENES } from '../art/deer';
import { MEANT_FROM, TARGET_IDS, TARGETS, type Target } from '../art/encounters';
import { holds } from '../art/ground';
import { changedBy } from '../art/lands';
import { REFLECTIONS } from '../art/moons';
import { wandererAt } from '../art/sites';
import { LEFT, MIDDLE, RIGHT, SUNS, THREE_SUNS, type Sun } from '../art/suns';
import { ARMY_COURSE } from '../life/army';
import type { Pace } from '../life/course';
import { DARKENS, wakesFor } from '../life/deer';
import type { Graphics } from '../render/device';
import { groundOf, type Moment, type View } from '../render/look';
import type { Painting } from '../render/painting';
import type { Beginning, Reports } from './contract';
import { runMap } from './map';

/** What the last frame showed, and by what it was painted. */
let view: View | undefined;
let moment: Moment | undefined;
/** Whether this browser can show what is filmed, and whether time goes on for what is awake. */
let [able, pace]: [boolean, Pace] = [true, 'goes'];
let surroundings: ReturnType<typeof createSurroundings>;
let loseGraphics: () => void;
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => {
  begin(surroundings.device, life);
  loseGraphics = () => { begin(undefined, life); };
}) satisfies Graphics }));
vi.mock('../render/painting', async (original) => {
  const { createPainting } = await original<typeof import('../render/painting')>();
  return {
    createPainting: (...given: Parameters<typeof createPainting>): Painting => {
      const painting = createPainting(...given);
      return {
        ...painting, able: (id) => able && painting.able(id), pace: () => pace,
        draw(...painted) {
          [view, moment] = painted;
          return true;
        },
      };
    },
  };
});

const FULL = { width: 1440, height: 900 };
const MINIMAP = { width: 380, height: 240 };
/** The skull of the dragon, and open ground of its land. */
const SKULL: Point = [838, -3496];
const LAVA: Point = [-900, -3900];
/** The eye of the Kun, just offshore. */
const EYE: Point = [2213, 3983];
/** The little lake over the eye of the deer, and its chin in the sea once it has changed the land. */
const LAKE = EYES.untouched.at;
const CHIN: Point = [5480, 1640];
/** The glacier over the host. */
const ICE: Point = [-770, 1550];
/** The palace of 炎极仙域, north of the pilgrim. */
const GATE: Point = [737, 7780];
/** The turn in the road just below the stairs. */
const MONK: Point = [-1853, -410];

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
  const heard = { opened: [] as boolean[], pressed: [] as Parameters<Reports['onPress']>[], found: [] as string[], showing: [] as boolean[] };

  /** Opens a map on the mortal world, or so many times closer about a spot, and tells where on the stage it shows one. */
  function begin(size = FULL, still = false, about?: Point, closer = 1, fallbackWoken?: Beginning['fallbackWoken']) {
    const onBare = vi.fn<Reports['onBare']>();
    const page: Reports = { onReady() {}, onStill() {}, onBare, onSight() {}, onSpots() {}, onOpen: (open) => { heard.opened.push(open); }, onPress: (...press) => { heard.pressed.push(press); }, onStay() {}, onFind: (id) => { heard.found.push(id); }, onShowing: (is) => { heard.showing.push(is); } };
    const map = runMap({ canvas: {} as OffscreenCanvas, still, fallbackWoken }, page, life.current);
    const arrange = (next: typeof size) => { map.arrange({ size: next, ratio: 1, overlays: { mini: next === MINIMAP, tools: [], tale: null, chart: false }, labels: new Map(), course: null }); };
    arrange(size);
    map.heed({ people: new Map([['nanli', 1]]), chosen: new Set() });
    play(6);
    const shownIn = ({ east: middle, north: height, scale }: View = { east: NaN, north: NaN, scale: NaN }) => ([east, north]: Point): Point => [size.width / 2 + (east - middle) * scale, size.height / 2 - (north - height) * scale];
    if (about) map.zoom(closer, shownIn(view)(about), false);
    play(1);
    return { map, arrange, onBare, at: shownIn(view), /** Where a spot is by now. */ atNow: (spot: Point) => shownIn(view)(spot) };
  }
  const signOf = (id: string): Point => {
    const sign = moment?.signage.signs.find((each) => each.id === id);
    if (!sign?.present) throw new Error(`There is no mark for ${id}`);
    return [sign.x, sign.y];
  };
  const placed = ({ east, north, scale }: View = { east: NaN, north: NaN, scale: NaN }) => [east, north, scale].map((value) => value.toFixed(3));

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    surroundings = createSurroundings();
    [frames, now, heard.opened, heard.pressed, heard.found, heard.showing, view, moment, able, pace] = [[], 0, [], [], [], [], undefined, undefined, true, 'goes'];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => { frames.splice(handle - 1, 1); });
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([['dragon', SKULL, 1], ['kun', EYE, 1], ['deer', LAKE, 1], ['army', ICE, 6]] as const)('answers the mouse and wakes %s on a press without changing the choice', (id, spot, closer) => {
    const { map, at } = begin(FULL, false, spot, closer);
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
    map.hover(at(SKULL));
    play(3);
    expect(moment?.pointed).toBeNull();
    map.press(at(SKULL), false);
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
    map.hover(at(SKULL));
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

  it('shakes the ground no farther on a small stage than its picture can take without flashing', () => {
    const shaken = (size: typeof FULL) => {
      const { map, at } = begin(size, false, LAKE, 3);
      map.press(at(LAKE), true);
      for (let frame = 0; frame < 60 * (DARKENS + 4.76); frame += 1) play(1, 1000 / 60);
      return trembles();
    };
    const full = shaken(FULL);
    life.current.close();
    life.current = createLifetime(liveRunner);
    [frames, moment, view] = [[], undefined, undefined];
    expect(shaken({ width: FULL.width / 2, height: FULL.height / 2 }) / full).toBeCloseTo(.5, 1);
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
    map.arrange({ size: { ...FULL, height: FULL.height - 56 }, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart: false }, labels: new Map(), course: null });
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
      map.arrange({ size, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart: false }, labels: new Map(), course: null });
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
    expect(moment?.changed.size).toBe(0);
  });

  it('frames the whole buried city on a tap and returns without changing the filter', () => {
    const { map, at } = begin();
    map.heed({ people: new Map([['ximo', 1]]), chosen: new Set(['ximo']) });
    const gate = at([-3000, -701]);
    map.zoom(4, gate, false);
    play(2);
    const from = view;
    map.press(gate, true);
    play(78);
    expect(moment?.awake.city).toBeDefined();
    const shown = groundOf(view as View, FULL);
    for (const corner of [[-3137, -771], [-2436, -477]] as const) expect(holds(shown, corner)).toBe(true);
    play(100);
    expect(view).toEqual(from);
    expect(heard.pressed).toEqual([]);
  });

  it.each([
    ['alchemy', 'xinglingu', [139, -1035]],
    ['ape', 'wanyao', [1778, 1155]],
    ['shed', 'biyu', [2988, 1334]],
    ['falls', 'kunlun', [-933, -387]],
    ['hundred', 'xingchenta', [4.3, 3386.5]],
    ['bargain', 'wanbaolou', [-33.85, -58.4]],
    ['bottle', 'penglai', [5641.4, -114.7]],
  ] as const)('leaves the camera and the selected place to a reader who taps on %s', (id, place, spot) => {
    const { map, atNow } = begin({ width: 390, height: 844 });
    map.heed({ people: new Map([[place, 1]]), chosen: new Set([place]) });
    map.visit(place);
    play(40);
    const target = atNow(spot);
    map.zoom(3, target, false);
    play(3);
    const from = view;
    map.press(target, true);
    play(58);
    expect(moment?.awake[id]).toBeDefined();
    expect(view).toEqual(from);
    play(150);
    expect(moment?.awake).toEqual({});
    expect(view).toEqual(from);
    expect(heard.pressed).toEqual([]);
  });

  it('waits for each tap on the cub and leaves the view of 青丘 alone through all three attempts', () => {
    const { map, atNow } = begin({ width: 390, height: 844 });
    map.heed({ people: new Map([['qingqiu', 1]]), chosen: new Set(['qingqiu']) });
    map.visit('qingqiu');
    play(40);
    const cub = () => atNow([3047, 960]);
    map.zoom(3, cub(), false);
    play(3);
    const from = view;
    // Wait longer than the whole scene at each pause. The cub does not go on by itself.
    map.press(cub(), true);
    play(220);
    const first = moment?.awake.fox ?? NaN;
    expect(first).toBeGreaterThan(0);
    expect(view).toEqual(from);
    map.press(cub(), true);
    play(220);
    expect(moment?.awake.fox).toBeGreaterThan(first);
    map.press(cub(), true);
    play(220);
    expect(moment?.awake.fox).toBeUndefined();
    expect(view).toEqual(from);
    expect(heard.pressed).toEqual([]);
  });

  it('keeps the cub waiting during a small pan but starts a new encounter after leaving the terrace', () => {
    const { map, atNow } = begin();
    const approach = () => {
      map.visit('qingqiu');
      play(40);
      const cub: Point = [3047, 960];
      map.zoom(3, atNow(cub), false);
      play(2);
      map.press(atNow(cub), true);
      play(50);
    };
    approach();
    const waiting = moment?.awake.fox;
    map.pan(12, 0);
    play(5);
    expect(moment?.awake.fox).toBe(waiting);
    map.visit('guanghan');
    play(40);
    expect(moment?.awake.fox).toBeUndefined();
    approach();
    expect(moment?.awake.fox).toBeGreaterThan(0);
    expect(moment?.awake.fox).toBe(waiting);
  });

  it('keeps the cub waiting for as long as the map is small', () => {
    const { map, arrange, atNow } = begin();
    map.visit('qingqiu');
    play(40);
    const cub: Point = [3047, 960];
    map.zoom(3, atNow(cub), false);
    play(2);
    map.press(atNow(cub), true);
    play(50);
    const waiting = moment?.awake.fox;
    expect(waiting).toBeGreaterThan(0);
    arrange(MINIMAP);
    play(20);
    expect(moment?.awake.fox).toBe(waiting);
  });

  it('takes three clicks on the monk, shows the desert and returns without zooming on the second or changing the choice', () => {
    const { map, atNow } = begin();
    map.heed({ people: new Map([['xumi', 1]]), chosen: new Set(['xumi']) });
    map.visit('xumi');
    play(40);
    const spot = atNow(MONK);
    map.zoom(3, spot, false);
    map.hover(spot);
    play(3);
    expect(moment?.pointed).toBe('monk');
    const from = view;
    map.press(spot, false);
    map.press(spot, false, 2);
    play(4);
    expect(view).toEqual(from);
    expect(moment?.awake.monk).toBeUndefined();
    map.press(spot, false, 3);
    play(80);
    expect(view?.east).toBeLessThan(-2600);
    play(90);
    expect(view).toEqual(from);
    expect(heard.pressed).toEqual([]);
  });

  it('stirs the leaves on a touch but forgets taps before a pause', () => {
    const { map, atNow } = begin();
    map.visit('xumi');
    play(40);
    const spot = atNow(MONK);
    // At this distance the figure fits under a fingertip.
    map.zoom(1.5, spot, false);
    map.press(spot, true);
    play(1);
    expect(moment?.pointed).toBe('monk');
    play(22);
    map.press(spot, true);
    map.press(spot, true);
    play(2);
    expect(moment?.awake.monk).toBeUndefined();
    map.press(spot, true);
    play(2);
    expect(moment?.awake.monk).toBeDefined();
  });

  it('keeps the plucked strand in place while the reader takes the camera back', () => {
    const { map, at } = begin();
    const east: Point = [4156, -1427];
    const finger = at(east);
    map.zoom(6, finger, false);
    play(2);
    map.press(finger, true);
    play(16);
    map.pan(94, 31);
    play(1);
    const taken = view;
    play(38);
    expect(view).toEqual(taken);
    expect(moment?.awake.web).toBeGreaterThan(4);
    expect(moment?.pressed.web).toEqual(east.map((coordinate) => expect.closeTo(coordinate)));
    expect(heard.pressed).toEqual([]);
  });

  it('counts different ridges across a pan, even when a second tap lands farther along the same crest', () => {
    const { map, atNow } = begin(FULL, false, [0, -250], 18);
    map.press(atNow([-178, -284]), true);
    map.press(atNow([-135, -268]), true, 2);
    map.pan(31, 15);
    play(1);
    map.press(atNow([129, -202]), false);
    play(5);
    expect(moment?.awake.veins).toBeUndefined();
    const before = view;
    map.press(atNow([-58, -142]), false);
    play(20);
    expect(moment?.awake.veins).toBeGreaterThan(0);
    expect(view).not.toEqual(before);
    expect(heard.pressed).toEqual([]);
  });

  it('counts the three suns across a pan and a zoom, leaves the camera alone and the gate to the reader, and starts anew after the end', () => {
    const { map, atNow } = begin();
    map.visit('yanji');
    play(40);
    /** Drags the map until this sun stands in the middle, and touches it. */
    const praise = (sun: Sun) => {
      const [east, north] = THREE_SUNS[sun];
      const [x, y] = atNow([east, north]);
      map.pan(FULL.width / 2 - x, FULL.height / 2 - y);
      play(2);
      const before = view;
      map.press(atNow([east, north]), true);
      play(2);
      expect(view).toEqual(before);
    };
    /** Drags it back to the pilgrim, for he only goes on while he is seen. */
    const back = () => {
      const [x, y] = atNow(SUNS.foot);
      map.pan(FULL.width / 2 - x, FULL.height / 2 - y);
      play(2);
    };
    praise(LEFT);
    back();
    play(100);
    praise(LEFT);
    back();
    play(60);
    map.zoom(1.4, [720, 450], false);
    praise(RIGHT);
    back();
    play(200);
    // Three touches, but only two suns: he goes on waiting for the third.
    const waiting = moment?.awake.suns ?? 0;
    expect(waiting).toBeGreaterThan(29);
    map.press(atNow(GATE), true);
    expect(heard.pressed).toEqual([['yanji', false]]);
    praise(MIDDLE);
    back();
    play(550);
    expect(moment?.awake.suns).toBeUndefined();
    praise(RIGHT);
    expect(moment?.awake.suns).toBeLessThan(1);
  });

  it('keeps the selected capital’s distance lines off the nine veins and returns to the same view', () => {
    const { map, atNow } = begin(FULL, false, [0, -250], 8);
    map.heed({ people: new Map([['luoyang', 1]]), chosen: new Set(['luoyang']) });
    const tale = { x: 270, y: 450, width: 540, height: 610 };
    map.arrange({ size: FULL, ratio: 1, overlays: { mini: false, tools: [], tale, chart: false }, labels: new Map(), course: null });
    play(3);
    const ridge = atNow([-132, -180]);
    map.hover(ridge);
    play(1);
    const from = view;
    expect(moment?.pointed).toBe('veins');
    map.press(ridge, true);
    map.press(atNow([86, -145]), true);
    map.press(atNow([195, -301]), true);
    play(80);
    expect(moment?.awake.veins).toBeDefined();
    expect(moment?.signage.told?.hideDistances).toBe(true);
    play(100);
    expect(view).toEqual(from);
    expect(moment?.signage.told?.hideDistances).toBe(false);
    expect(heard.pressed).toEqual([]);
    map.press(ridge, true);
    play(2);
    expect(moment?.awake.veins).toBeUndefined();
  });

  it('leaves the capital its name and its mark until its veins begin', () => {
    const { map, at } = begin(FULL, false, [0, -250], 18);
    pace = 'waits';
    map.press(at([113, -309]), true);
    map.press(at([30, -358]), true);
    map.press(at([-103, -360]), true);
    play(12);
    expect(moment?.awake.veins).toBe(0);
    map.press(signOf('luoyang'), true);
    expect(heard.pressed).toEqual([['luoyang', true]]);
    pace = 'goes';
    play(20);
    expect(() => signOf('luoyang')).toThrow('There is no mark');
  });

  it('keeps the first two ridges if the reader drags away while the last is still loading', () => {
    const { map, atNow } = begin(FULL, false, [0, -250], 18);
    pace = 'waits';
    map.press(atNow([113, -309]), true);
    map.press(atNow([30, -358]), true);
    map.press(atNow([-103, -360]), true);
    play(2);
    map.pan(50, 0);
    pace = 'goes';
    play(2);
    map.press(atNow([30, -358]), true);
    play(2);
    expect(moment?.awake.veins).toBeUndefined();
    map.press(atNow([-103, -360]), true);
    play(2);
    expect(moment?.awake.veins).toBeGreaterThan(0);
  });

  it.each([
    ['its mark up close', [0, -283], 24, false, true],
    ['the walls up close', [-100, -250], 24, false, false],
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

  it.each([['kun', EYE, 1], ['deer', LAKE, 1], ['army', ICE, 6], ['city', [-3000, -701], 4], ['web', [4156, -1427], 6]] as const)('takes the camera along only the first time, and leaves the map to the reader the next: %s', (id, spot, closer) => {
    const { map, atNow } = begin(FULL, false, spot, closer);
    const from = view;
    map.press(atNow(spot), true);
    play(50);
    expect(placed(view)).not.toEqual(placed(from));
    play(500);
    expect([moment?.awake, placed(view)]).toEqual([{}, placed(from)]);
    // Where the deer lies by then is another spot.
    const again = id === 'deer' ? CHIN : spot;
    map.press(atNow(again), true);
    map.hover(atNow(again));
    for (let frame = 0; frame < 50; frame += 1) {
      play(1);
      expect(view).toEqual(from);
    }
    expect(moment?.awake[id]).toBeGreaterThan(3);
    expect(moment).toMatchObject({ pointed: id, unnamed: false });
  });

  it('keeps every mark open to a reader while a small one is awake', () => {
    const { map, atNow } = begin();
    map.visit('kunlun');
    play(40);
    map.press(atNow([-933, -387]), true);
    play(20);
    expect(moment?.awake.falls).toBeGreaterThan(1);
    map.press(signOf('kunlun'), true);
    expect(heard.pressed).toEqual([['kunlun', true]]);
  });

  it.each([['feather', [816.5, 10_782.6], 60], ['desk', [6513, -3087], 6]] as const)('takes the camera along every time to what cannot be seen without it, and gives it back: %s', (id, spot, closer) => {
    const { map, atNow } = begin();
    if (id === 'feather') map.ascend();
    play(40);
    map.zoom(closer, atNow(spot), false);
    play(2);
    const from = view;
    for (let time = 0; time < 2; time += 1) {
      map.press(atNow(spot), true);
      play(75);
      // Several times as close as a reader can come by themselves.
      expect(view?.scale).toBeGreaterThan((from?.scale ?? NaN) * 3);
      play(160);
      expect([moment?.awake, view]).toEqual([{}, from]);
    }
  });

  it('keeps the camera with the reader when a worker hands back a started crossing', () => {
    const first = begin();
    first.map.press(first.at(EYE), true);
    play(2);
    loseGraphics();
    const [woken] = first.onBare.mock.calls[0];
    life.current.close();
    life.current = createLifetime(liveRunner);
    const { map, at } = begin(FULL, false, undefined, 1, woken);
    const from = view;
    map.press(at(EYE), true);
    play(50);
    expect(moment?.awake.kun).toBeGreaterThan(3);
    expect(view).toEqual(from);
  });

  it('counts as woken for a reader who took the camera back halfway', () => {
    const { map, at, atNow } = begin();
    map.press(at(EYE), true);
    play(20);
    map.visit(null);
    play(300);
    const from = view;
    map.press(atNow(EYE), true);
    play(50);
    expect(moment?.awake.kun).toBeGreaterThan(3);
    expect(view).toEqual(from);
  });

  it('goes on when it is pressed while it is awake', () => {
    const { map, at } = begin();
    map.press(at(SKULL), false);
    play(20);
    map.press(at(SKULL), false);
    play(1);
    expect(moment?.awake.dragon).toBeGreaterThan(1);
  });

  it('leaves the ground beside it to its land', () => {
    const { map, at } = begin();
    map.press(at(LAVA), false);
    expect(heard.pressed).toEqual([['nanli', false]]);
  });

  it('catches a sweep between samples just once, even if the pointer comes back and rests on the broken moon', () => {
    // The lake is already large enough to brush on a narrow phone at the scale of a visit.
    const { map, atNow } = begin({ width: 320, height: 710 });
    map.visit('qingyinhu');
    play(50);
    const held = view;
    const [first, second] = REFLECTIONS;
    map.hover(atNow([-477, -690]));
    map.hover(atNow([-448, -690]));
    play(5);
    expect(moment?.awake.moons).toBeGreaterThan(0);
    map.hover(atNow(first.at));
    play(10);
    // Tapping the still-forming second reflection neither selects the sect nor starts a third.
    map.press(atNow(second.at), true);
    play(22);
    map.hover(atNow(first.at));
    play(32);
    // Exactly two answer. A third would have intercepted this press.
    map.press(atNow(REFLECTIONS[2].at), true);
    map.press(atNow(second.at), true);
    play(3);
    expect(moment?.pressed.moons).toEqual(second.at.map((v) => expect.closeTo(v)));
    expect(heard.pressed).toEqual([['qingyinhu', false]]);
    expect(view).toBe(held);
  });

  it('leaves the lake around the moon, including a reflection that has not appeared yet, to 青玉宗', () => {
    const { map, atNow } = begin();
    map.visit('qingyinhu');
    play(50);
    const water = atNow(REFLECTIONS[1].at);
    map.hover(water);
    map.press(water, true);
    play(4);
    expect(heard.pressed).toEqual([['qingyinhu', false]]);
    expect(moment?.awake.moons).toBeUndefined();
  });

  it('does not count a drag ending over the moon or the camera passing under a stationary mouse', () => {
    const { map, atNow } = begin();
    map.visit('qingyinhu');
    play(50);
    map.hover(null);
    map.pan(18, 0);
    play(2);
    map.hover(atNow(REFLECTIONS[0].at));
    play(4);
    map.pan(90, 0);
    play(4);
    map.pan(-90, 0);
    play(28);
    expect(moment?.pointed).toBe('moons');
    map.press(atNow(REFLECTIONS[1].at), true);
    expect(heard.pressed).toEqual([['qingyinhu', false]]);
  });

  it('is told as a find once it is over, and not again', () => {
    const { map, at } = begin();
    const from = view;
    for (const again of [false, true]) {
      map.press(at(EYE), true);
      play(1);
      while (moment?.awake.kun !== undefined) {
        expect(heard.found).toEqual(again ? ['kun'] : []);
        play(1);
      }
      play(2);
      expect(heard.found).toEqual(['kun']);
      expect(view).toEqual(from);
    }
    // Only the first time does it take the camera, so only then is nothing to lie over it.
    expect(heard.showing).toEqual([true, false]);
  });

  it('says that nothing is to lie over it until the reader takes the camera back', () => {
    const { map, at } = begin();
    map.press(at(EYE), true);
    play(20);
    expect(heard.showing).toEqual([true]);
    map.pan(40, 0);
    play(1);
    expect(heard.showing).toEqual([true, false]);
    while (moment?.awake.kun !== undefined) play(1);
    expect(heard.found).toEqual(['kun']);
  });

  it('is no find while its pictures are missing', () => {
    const { map, at } = begin();
    pace = 'waits';
    map.press(at(EYE), true);
    play(20);
    pace = 'ends';
    play(5);
    expect(moment?.awake).toEqual({});
    expect(heard.found).toEqual([]);
  });

  it.each([['on the minimap', { mini: true, chart: false }], ['under the chart', { mini: false, chart: true }]])('goes on %s, where nothing else begins', (_, over) => {
    const { map, at } = begin();
    map.press(at(SKULL), false);
    play(20);
    expect(moment?.passing).toBe(false);
    map.arrange({ size: over.mini ? MINIMAP : FULL, ratio: 1, overlays: { ...over, tools: [], tale: null }, labels: new Map(), course: null });
    play(1);
    expect(moment?.passing).toBe(true);
    // Its names would show through the chart.
    expect(moment?.unnamed).toBe(over.chart);
    while (moment?.awake.dragon !== undefined) play(1);
    expect(heard.found).toEqual(['dragon']);
  });

  it.each([[{ width: 375, height: 553 }, 270], [{ width: 844, height: 390 }, 242]] as const)('is near enough to answer where the chart sends the reader, even beside an inscription (%o)', (size, tall) => {
    const { map } = begin();
    const tale = { x: size.width / 2, y: size.height - tall / 2 - 20, width: size.width - 100, height: tall };
    map.arrange({ size, ratio: 2, overlays: { mini: false, tools: [], tale, chart: false }, labels: new Map(), course: null });
    for (const id of TARGET_IDS) {
      map.seek(id);
      play(60);
      const { bounds: [west, , east], meantFrom = MEANT_FROM }: Target = TARGETS[id];
      expect((east - west) * (view?.scale ?? 0), id).toBeGreaterThanOrEqual(meantFrom);
    }
  });

  it('does not begin on the minimap after a press just before that', () => {
    const { map, arrange, at } = begin();
    pace = 'waits';
    map.press(at(EYE), true);
    play(1);
    arrange(MINIMAP);
    pace = 'goes';
    play(3);
    expect(moment?.awake).toEqual({});
  });

  it('leaves the mouse and a press alone on the minimap, however close that is', () => {
    const { map, at } = begin(MINIMAP, false, SKULL, 9);
    map.hover(at(SKULL));
    play(3);
    expect(moment?.pointed).not.toBe('dragon');
    map.press(at(SKULL), false);
    play(1);
    expect(heard.pressed).toEqual([[null, false]]);
    expect(moment?.awake).toEqual({});
  });

  it('is a part of the painting and no more where the reader wants nothing to move', () => {
    const { map, at } = begin(FULL, true);
    map.press(at(SKULL), false);
    play(3);
    expect(heard.pressed).toEqual([['nanli', false]]);
    expect(moment?.awake).toEqual({});
  });

  describe('that changes its land', () => {
    const untouched = changedBy([]);
    /** Frames that show so many seconds. */
    const seconds = (count: number) => Math.ceil(count / 0.08);
    const whole = seconds(wakesFor('untouched')) + 2;

    it.each(['waits', 'goes'] as const)('keeps the army and only a started deer shot on graphics failure (pace: %s)', (state) => {
      const { map, at, onBare } = begin(FULL, false, LAKE, 1, ['army']);
      pace = state;
      map.press(at(LAKE), true);
      play(2);
      loseGraphics();
      expect(onBare).toHaveBeenCalledWith(state === 'goes' ? ['army', 'deer'] : ['army']);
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
    });

    it.each([['deer', LAKE, 1], ['army', ICE, 6]] as const)('keeps the new land after the %s settles', (id, spot, closer) => {
      const { map, at } = begin(FULL, false, spot, closer);
      map.press(at(spot), false);
      play(seconds(4));
      // Until it sleeps again the painting goes by the land on which it was woken.
      expect(moment?.changed).toBe(untouched);
      play(whole);
      expect(moment).toMatchObject({ changed: changedBy([id]), awake: {} });
      expect(heard.pressed).toEqual([]);
    });

    it('leaves alone what another has changed', () => {
      const { map, at } = begin(FULL, false, ICE, 6, ['deer']);
      map.press(at(ICE), false);
      play(seconds(ARMY_COURSE.lasts('untouched')) + 2);
      expect(moment).toMatchObject({ changed: changedBy(['army', 'deer']), awake: {} });
    });

    it('does so even where the rest of it cannot be had', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(seconds(4));
      pace = 'ends';
      play(1);
      expect(moment).toMatchObject({ changed: changedBy(['deer']), awake: {} });
    });

    it('moves the deer target from the lake to its chin until the map closes', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(whole);
      map.press(at(LAKE), false);
      play(2);
      expect(moment?.awake).toEqual({});
      map.press(at(CHIN), false);
      play(2);
      expect(moment?.awake.deer).toBeGreaterThan(0);

      life.current.close();
      life.current = createLifetime(liveRunner);
      const reopened = begin();
      reopened.map.press(reopened.at(LAKE), false);
      play(2);
      expect(moment?.changed).toBe(untouched);
      expect(moment?.awake.deer).toBeGreaterThan(0);
    });

    it('leaves the camera with the reader where it has nothing new to show, and answers from the spot that they pressed', () => {
      const { map, at, atNow } = begin(FULL, false, ICE, 6, ['army']);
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
      expect(heard.pressed).toEqual([]);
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
