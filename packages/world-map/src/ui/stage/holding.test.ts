import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { GINSENG } from '../art/ginseng';
import type { createStone } from '../life/ginseng';
import { LINK_TIME } from '../life/link';
import type { Graphics } from '../render/device';
import type { Moment, View } from '../render/look';
import type { Painting } from '../render/painting';
import type { Beginning, Orders, Reports } from './contract';
import { runMap } from './map';

let [view, moment]: [View?, Moment?] = [];
let surroundings: ReturnType<typeof createSurroundings>;
/** The stone on the map that is open. */
let stone: ReturnType<typeof createStone>;
vi.mock('../life/ginseng', async (original) => {
  const real = await original<typeof import('../life/ginseng')>();
  return { ...real, createStone: () => { stone = real.createStone(); return stone; } };
});
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin(surroundings.device, life); }) satisfies Graphics }));
vi.mock('../render/painting', async (original) => {
  const { createPainting } = await original<typeof import('../render/painting')>();
  return {
    createPainting: (...given: Parameters<typeof createPainting>): Painting => ({
      ...createPainting(...given), able: () => true, pace: () => 'goes',
      draw(...painted) {
        [view, moment] = painted;
        return true;
      },
    }),
  };
});

const SIZE = { width: 1440, height: 900 };
/** Seconds after which the hand has it, with some to spare. */
const FOR_LONG = .4;

/** What the page tells the map while a hand holds something, step by step, and what comes of that. */
describe('something on the map that can be held', () => {
  let life = createLifetime(liveRunner);
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const pressed = vi.fn<Reports['onPress']>();
  let found: string[] = [];
  const pass = (seconds: number) => {
    for (let left = Math.round(seconds * 60); left > 0; left -= 1) {
      now += 1000 / 60;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    }
  };
  const at = ([east, north]: Point): Point => [
    SIZE.width / 2 + (east - (view?.east ?? NaN)) * (view?.scale ?? NaN), SIZE.height / 2 - (north - (view?.north ?? NaN)) * (view?.scale ?? NaN),
  ];
  const spot = () => at(GINSENG.stone);
  const last = () => stone.story().lifts.at(-1);
  const isUp = () => last() !== undefined && last()?.let === undefined;

  /** Opens a map with the stone in its middle. */
  function begin(stay?: Beginning['stay']): Orders {
    const map = runMap({ canvas: {} as OffscreenCanvas, still: false, stay }, { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onOpen() {}, onPress: pressed, onStay() {}, onFind: (id) => { found.push(id); }, onShowing() {} }, life);
    map.arrange({ size: SIZE, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart: false }, labels: new Map(), course: null });
    map.heed({ people: new Map(), chosen: new Set() });
    pass(.1);
    for (let step = 0; step < 6; step += 1) {
      map.zoom(4, spot(), false);
      const [x, y] = spot();
      map.pan(SIZE.width / 2 - x, SIZE.height / 2 - y);
      pass(.02);
    }
    return map;
  }
  /** A finger goes down and stays there. */
  function rest(map: Orders, seconds: number, finger = true) {
    map.grasp(spot(), finger);
    map.hover(spot(), true);
    pass(seconds);
  }
  /** It lifts off again, and the click follows. */
  function lift(map: Orders, finger = true) {
    const here = spot();
    map.loosen(true);
    map.hover(finger ? null : here, finger);
    map.press(here, finger);
    pass(.02);
  }

  it('is still found if the map shrinks before all is quiet again', () => {
    const map = begin();
    rest(map, 1);
    lift(map);
    expect(isUp()).toBe(false);
    map.arrange({ size: { width: 384, height: 304 }, ratio: 1, overlays: { mini: true, tools: [], tale: null, chart: false }, labels: new Map(), course: null });
    pass(1);
    expect(found).toEqual([]);
    pass(30);
    expect(found).toEqual(['ginseng']);
  });

  beforeEach(() => {
    life = createLifetime(liveRunner);
    surroundings = createSurroundings();
    [frames, now, view, moment, found] = [[], 0, undefined, undefined, []];
    pressed.mockClear();
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Math, 'random').mockReturnValue(.3);
  });
  afterEach(() => {
    life.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([['the mouse', false], ['a finger', true]])('is held once %s has rested on it, and falls when that lets go, whatever the click after it', (_, finger) => {
    const map = begin();
    const from = view;
    rest(map, .3, finger);
    expect(moment?.awake).toEqual({});
    pass(.2);
    expect(isUp()).toBe(true);
    pass(30);
    expect(isUp()).toBe(true);
    lift(map, finger);
    expect(last()).toMatchObject({ gently: false });
    expect(last()?.let).toBeCloseTo(30.1, 0);
    expect(view).toEqual(from);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('is not lifted again by the click of a hand that lets go just as it has taken hold', () => {
    const map = begin();
    rest(map, .36);
    lift(map);
    pass(1);
    expect(stone.story()).toEqual({ turn: 0, lifts: [] });
    expect(moment?.awake).toEqual({});
  });

  it('stays where it is while a finger pans that has moved before', () => {
    const map = begin();
    const from = view;
    rest(map, .2);
    map.pan(12, 0, 'start');
    pass(1);
    map.pan(12, 0, 'move');
    map.loosen(true);
    pass(.1);
    expect(moment?.awake).toEqual({});
    expect(stone.story()).toEqual({ turn: 0, lifts: [] });
    expect(((from?.east ?? NaN) - (view?.east ?? NaN)) * (view?.scale ?? NaN)).toBeCloseTo(24);
  });

  it('keeps the camera where it is, however much the finger trembles', () => {
    const map = begin();
    rest(map, FOR_LONG);
    const from = view;
    map.pan(9, -7, 'start');
    map.pan(-30, 12, 'move');
    map.zoom(1.4, spot());
    pass(.2);
    map.glide(900, 300);
    lift(map);
    pass(1);
    expect(view).toEqual(from);
    expect(last()).toMatchObject({ gently: false });
    // The next finger moves the map again.
    map.grasp([20, 20], true);
    map.pan(40, 0, 'start');
    pass(.1);
    expect(view).not.toEqual(from);
  });

  it('is set down when the finger is lost, and a second one then zooms', () => {
    const map = begin();
    rest(map, 3);
    const from = view;
    map.loosen(false);
    map.hover(null, true);
    pass(.1);
    expect(last()).toMatchObject({ turn: 0, gently: true });
    expect(stone.story().turn).toBe(0);
    map.zoom(.8, spot(), false);
    pass(.1);
    expect(view?.scale).toBeCloseTo((from?.scale ?? NaN) * .8);
  });

  it('leaves nothing for its finger to do once that was lost at the edge of the picture', () => {
    const map = begin();
    rest(map, 3);
    const from = view;
    map.loosen(false);
    map.pan(0, 60, 'move');
    map.glide(0, 900);
    pass(1);
    expect(last()).toMatchObject({ turn: 0, gently: true });
    expect(view).toEqual(from);
  });

  it('is set down when the reader goes elsewhere without that finger, which cannot stop the flight', () => {
    const map = begin();
    rest(map, 3);
    map.visit(null);
    expect(last()).toMatchObject({ turn: 0, gently: true });
    map.pan(8, 0, 'move');
    pass(3);
    expect(view?.scale).toBeLessThan(.2);
    expect(moment?.awake).toEqual({});
    // The finger that comes up only now has held the stone, and does not choose the land that has come under it.
    lift(map);
    expect(pressed).not.toHaveBeenCalled();
    rest(map, .1);
    lift(map);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('is set down when the login covers the map, after which its finger has nothing left to do', () => {
    const map = begin('held');
    rest(map, 3);
    map.touch();
    expect(last()).toMatchObject({ turn: 0, gently: true });
    expect(stone.story().turn).toBe(0);
    pass(LINK_TIME.end + .2);
    const from = view;
    map.pan(60, 0, 'start');
    pass(.1);
    expect(view).toEqual(from);
    lift(map);
    expect(pressed).not.toHaveBeenCalled();
    rest(map, .1);
    lift(map);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('is lifted by a tap, stays up while the map is panned, and falls on the next one', () => {
    const map = begin();
    rest(map, .1);
    lift(map);
    pass(4);
    expect(isUp()).toBe(true);
    map.grasp([90, 90], true);
    map.pan(60, 20, 'start');
    map.loosen(true);
    pass(5);
    expect(isUp()).toBe(true);
    rest(map, .1);
    lift(map);
    expect(last()).toMatchObject({ turn: 0, gently: false });
    expect(stone.story().turn).toBe(1);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('is on the ground again when a reader comes back who has left it up there, and nothing has been counted', () => {
    const map = begin();
    rest(map, .1);
    lift(map);
    pass(3);
    map.visit(null);
    pass(3);
    expect(moment?.awake).toEqual({});
    expect(stone.story()).toEqual({ turn: 0, lifts: [] });
  });

  it('answers with a double tap instead of a zoom', () => {
    const map = begin();
    const from = view;
    map.press(spot(), true, 1);
    pass(.2);
    map.press(spot(), true, 2);
    pass(1);
    expect(view).toEqual(from);
    expect(last()?.let).toBeDefined();
  });

  it('is not held from under a map that still moves', () => {
    const map = begin();
    map.glide(-700, 0);
    pass(.05);
    rest(map, FOR_LONG);
    expect(moment?.awake).toEqual({});
  });
});
