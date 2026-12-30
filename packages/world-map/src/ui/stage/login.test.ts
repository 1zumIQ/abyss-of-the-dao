import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { LINK } from '../art/link';
import { LINK_TIME } from '../life/link';
import type { Stay } from '../life/stay';
import type { Graphics } from '../render/device';
import type { Moment, View } from '../render/look';
import type { Painting } from '../render/painting';
import type { Beginning, Orders, Reports, Spot } from './contract';
import { runMap } from './map';

let view: View | undefined;
let moment: Moment | undefined;
let surroundings: ReturnType<typeof createSurroundings>;
let begins: Parameters<Graphics>[2];
let session: Parameters<Graphics>[1];
/** Whether the driver has made what the login is drawn with. */
let pace: ReturnType<Painting['pace']> = 'goes';
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => {
  [begins, session] = [begin, life];
  begin(surroundings.device, life);
}) satisfies Graphics }));
vi.mock('../render/painting', async (original) => {
  const { createPainting } = await original<typeof import('../render/painting')>();
  return { createPainting: (...given: Parameters<typeof createPainting>): Painting => ({ ...createPainting(...given), pace: () => pace, draw(...painted) { [view, moment] = painted; return true; } }) };
});

const FULL = { width: 1440, height: 900 };
const PORTRAIT = { width: 390, height: 844 };
const MINIMAP = { width: 384, height: 304 };
const LOGIN = LINK_TIME.end + .2;
const [RIFT_EAST, RIFT_NORTH] = LINK.rift;

describe('the login behind the rift', () => {
  const life = { current: createLifetime(liveRunner) };
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  let stays: Stay[] = [];
  let pressed: unknown[] = [];
  let spots: ReadonlyMap<string, Spot> = new Map();
  /** Whether the rift was ever near enough to be touched. */
  let near = false;
  const onBare = vi.fn<Reports['onBare']>();

  const play = (seconds: number, rate = 30) => {
    for (let left = seconds; left > 1e-6; left -= 1 / rate) {
      now += 1000 / rate;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    }
  };
  const layoutOf = (size: Readonly<{ width: number; height: number }>) => ({ size, ratio: 1, overlays: { mini: size === MINIMAP, tools: [], tale: null, chart: false }, labels: new Map<string, never>(), course: null });
  function open({ size = FULL, still = false, stay }: { size?: Readonly<{ width: number; height: number }>; still?: boolean; stay?: Beginning['stay'] } = {}) {
    const map = runMap({ canvas: {} as OffscreenCanvas, still, stay }, {
      onReady() {}, onStill() {}, onBare, onSight: ({ rift }) => { near ||= rift; }, onSpots: (all) => { spots = all; }, onOpen() {}, onPress: (...press) => { pressed.push(press); }, onStay: (next) => { stays.push(next); }, onFind() {}, onShowing() {},
    }, life.current);
    map.arrange(layoutOf(size));
    map.heed({ people: new Map([['shushan', 3]]), chosen: new Set(['shushan']) });
    play(.2);
    // The page lays the stage out once more when its letters are there.
    map.arrange(layoutOf(size));
    play(.2);
    return map;
  }
  const shown = ([east, north]: Point, { width, height } = FULL): Point => [width / 2 + (east - view!.east) * view!.scale, height / 2 - (north - view!.north) * view!.scale];
  /** Goes to the rift as a reader does, until it can be told from the wall, and gives where it is then. */
  function approach(map: Orders, size = FULL, rate = 30): Point {
    for (let step = 0; step < 6; step += 1) {
      map.zoom(.5 / view!.scale, undefined, false);
      map.pan((view!.east - RIFT_EAST) * view!.scale, (RIFT_NORTH - view!.north) * view!.scale);
      play(.1, rate);
    }
    return shown(LINK.rift, size);
  }
  const enter = (map: Orders, size = FULL) => { map.press(approach(map, size), false, 1); };
  /** The view with which a map of that size opens. */
  const openings = new Map<object, View>();
  const opening = (size: Readonly<{ width: number; height: number }>) => openings.get(size);

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    surroundings = createSurroundings();
    [frames, now, stays, pressed, spots, view, moment, pace] = [[], 0, [], [], new Map(), undefined, undefined, 'goes'];
    near = false;
    onBare.mockClear();
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Math, 'random').mockReturnValue(.3);
    for (const size of [FULL, PORTRAIT]) {
      open({ size });
      openings.set(size, view!);
      life.current.close();
      life.current = createLifetime(liveRunner);
      frames = [];
    }
    [stays, pressed, spots] = [[], [], new Map()];
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds the reader with the first visit and lets them go with the second, each time on the view with which the map opens', () => {
    const map = open();
    enter(map);
    expect(stays).toEqual(['entering']);
    play(LOGIN);
    expect(stays).toEqual(['entering', 'held']);
    expect(view).toEqual(opening(FULL));
    enter(map);
    play(LOGIN);
    expect(stays).toEqual(['entering', 'held', 'leaving', 'free']);
    expect(view).toEqual(opening(FULL));
    // The choice of the reader was never asked for.
    expect(pressed).toEqual([]);
    expect(moment?.chosen).toEqual(new Set(['shushan']));
  });

  it('hears nothing while it plays, neither the rest of a double tap nor a finger that is still down when it ends', () => {
    const map = open();
    const at = approach(map);
    map.press(at, true, 1);
    map.press(at, true, 2);
    play(LINK_TIME.bare + .1);
    const settled = view;
    map.grasp(at, true);
    for (const order of [() => map.pan(80, 40, 'move'), () => map.pan(90, 0), () => map.glide(900, 0), () => map.zoom(3), () => map.approach(1), () => map.ascend(), () => map.visit('kunlun'), () => map.release(), () => map.press(at, false, 1), () => map.touch()]) {
      order();
      play(.1);
    }
    expect(view).toEqual(settled);
    play(LOGIN);
    map.pan(120, 0, 'move');
    play(.1);
    expect(view).toEqual(settled);
    expect(stays).toEqual(['entering', 'held']);
    map.loosen(true);
    map.press(shown(LINK.rift), true, 1);
    expect(pressed).toEqual([]);
    map.grasp(at, true);
    map.pan(120, 0, 'start');
    play(.1);
    expect(view).not.toEqual(settled);
  });

  it('takes the reader into the rift with every visit, before the login covers the map', () => {
    const map = open();
    for (const visit of ['first', 'second']) {
      enter(map);
      const from = view!.scale;
      play(LINK_TIME.bare - .05);
      expect(view!.scale, visit).toBeGreaterThan(from * 20);
      // The tools of the page keep it a little off the middle.
      expect(Math.hypot(view!.east - RIFT_EAST, view!.north - RIFT_NORTH), visit).toBeLessThan(4);
      play(LOGIN);
      expect(view, visit).toEqual(opening(FULL));
    }
  });

  it('is out of reach on the minimap', () => {
    const map = open({ size: MINIMAP });
    enter(map, MINIMAP);
    play(1);
    expect(moment?.awake.link).toBeUndefined();
    expect(stays).toEqual([]);
    expect(near).toBe(false);
  });

  it('waits on a map that has just shrunk until the page has given it the whole screen, and fits its end to that', () => {
    const map = open();
    enter(map);
    play(.2);
    const since = moment?.awake.link;
    map.arrange(layoutOf(MINIMAP));
    play(1);
    expect(moment?.awake.link).toBe(since);
    expect(stays).toEqual(['entering']);
    map.arrange(layoutOf(PORTRAIT));
    play(LOGIN);
    expect(stays).toEqual(['entering', 'held']);
    expect(view).toEqual(opening(PORTRAIT));
  });

  it('ends on the screen as it is by then when the reader turns it meanwhile', () => {
    const map = open({ size: PORTRAIT });
    enter(map, PORTRAIT);
    play(3);
    map.arrange(layoutOf(FULL));
    play(LOGIN);
    expect(view).toEqual(opening(FULL));
    expect(stays.at(-1)).toBe('held');
  });

  it('is not undone by moving on, by waiting or by a choice', () => {
    const map = open({ stay: 'held' });
    map.ascend();
    play(3);
    map.visit('kunlun');
    play(3);
    map.heed({ people: new Map([['shushan', 3]]), chosen: new Set() });
    map.arrange(layoutOf(PORTRAIT));
    map.arrange(layoutOf(FULL));
    play(5);
    expect(stays).toEqual([]);
    enter(map);
    expect(stays).toEqual(['leaving']);
  });

  it('takes a tap beside the hairline only from a reader who is held', () => {
    const beside: Point = [RIFT_EAST + 55, RIFT_NORTH - 22];
    const free = open();
    approach(free);
    free.press(shown(beside), true, 1);
    expect(stays).toEqual([]);
    life.current.close();
    life.current = createLifetime(liveRunner);
    const held = open({ stay: 'held' });
    approach(held);
    held.press(shown(beside), true, 1);
    expect(stays).toEqual(['leaving']);
  });

  it('is too far away to be touched on the view with which the map opens', () => {
    const map = open({ stay: 'held' });
    map.press(shown(LINK.rift), true, 1);
    expect(stays).toEqual([]);
    expect(spots.get('link')?.present).toBe(false);
  });

  it('offers the rift to the keyboard only while it is the way out and in sight', () => {
    const map = open();
    approach(map);
    play(1);
    expect(spots.get('link')?.present).toBe(false);
    map.touch();
    expect(stays).toEqual([]);
    enter(map);
    play(LOGIN + 1);
    expect(spots.get('link')?.present).toBe(false);
    const [x, y] = approach(map);
    play(1);
    expect(spots.get('link')).toMatchObject({ present: true, x: expect.closeTo(x, 0) as number, y: expect.closeTo(y, 0) as number });
    map.touch();
    play(LOGIN);
    expect(stays).toEqual(['entering', 'held', 'leaving', 'free']);
  });

  it('lets the reader go again if the first login cannot begin', () => {
    const map = open();
    pace = 'ends';
    enter(map);
    play(.2);
    expect(stays).toEqual(['entering', 'free']);
  });

  it('goes on after the graphics came back, and still holds the reader', () => {
    const map = open();
    enter(map);
    play(3);
    begins(surroundings.device, session);
    play(LOGIN);
    expect(stays).toEqual(['entering', 'held']);
  });

  it('holds nobody to a rift that cannot be drawn any more', () => {
    const map = open({ stay: 'held' });
    begins(undefined, session);
    expect(onBare).toHaveBeenCalled();
    map.strand();
    expect(stays).toEqual(['free']);
  });

  it.each<readonly [string, Stay, () => void]>([
    ['held, and only a processor is left to paint', 'held', () => { begins({ ...surroundings.device, software: true }, session); }],
    ['held, and the driver never gives the graphics back', 'held', () => { begins({ ...surroundings.device, lost: true }, session); }],
    ['held, and the shaders of the rift cannot be had', 'held', () => { begins({ ...surroundings.device, missing: () => true }, session); }],
    ['in a login, and the driver never gives the graphics back', 'leaving', () => {
      begins({ ...surroundings.device, lost: true }, session);
      pace = 'waits';
    }],
  ])('lets a reader go who is %s', (_, stay, happens) => {
    const map = open({ stay: 'held' });
    if (stay === 'leaving') enter(map);
    happens();
    play(8);
    expect(stays.at(-1)).toBe('free');
  });

  it('still holds the reader when the graphics were only gone for a moment', () => {
    open({ stay: 'held' });
    begins({ ...surroundings.device, lost: true }, session);
    play(2);
    begins(surroundings.device, session);
    play(8);
    expect(stays).toEqual([]);
  });

  it.each([['late', 'on the way into the rift', LINK_TIME.bare, 30], ['slow', 'behind it', 6, 14]] as const)('is not held up to spare a device pixels that is %s %s', (_, __, seconds, rate) => {
    const map = open();
    const resize = vi.fn();
    begins({ ...surroundings.device, resize }, session);
    const at = approach(map, FULL, 60);
    play(1, 60);
    resize.mockClear();
    map.press(at, false, 1);
    play(seconds, rate);
    play(LINK_TIME.stands, 60);
    expect(moment?.awake.link).toBeDefined();
    expect(resize).not.toHaveBeenCalled();
  });

  it('gives the sheet of its texts back with the map', () => {
    const map = open();
    const close = vi.fn();
    map.legend({ sheet: { width: 1, height: 1, close }, lines: new Map(), cells: new Map() });
    expect(close).not.toHaveBeenCalled();
    life.current.close();
    expect(close).toHaveBeenCalledOnce();
  });

  it('is not there for a reader who wants nothing to move', () => {
    const map = open({ still: true });
    enter(map);
    play(1);
    expect(stays).toEqual([]);
    expect(near).toBe(false);
  });
});
