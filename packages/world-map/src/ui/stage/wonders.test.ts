import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device, Graphics } from '../render/device';
import type { Moment, View } from '../render/look';
import type { Painting } from '../render/painting';
import type { Reports } from './contract';
import { runMap } from './map';

/** What the last frame showed, and by what it was painted. */
let view: View | undefined;
let moment: Moment | undefined;
/** Whether the water of the Kun has come. */
let leaps: boolean | undefined = true;
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin({ software: false } as Device, life); }) satisfies Graphics }));
vi.mock('../render/painting', () => ({
  createPainting: (): Painting => ({
    resize() {}, prepare() {}, letter() {},
    get leaps() { return leaps; },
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
  const heard = { opened: [] as boolean[], pressed: [] as Parameters<Reports['onPress']>[] };

  /** Opens a map on the mortal world, and tells where on the stage it shows a spot. */
  function begin(size = FULL, still = false) {
    const page: Reports = { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onOpen: (open) => { heard.opened.push(open); }, onPress: (...press) => { heard.pressed.push(press); } };
    const map = runMap({ canvas: {} as OffscreenCanvas, ratio: 1, still }, page, life.current);
    map.arrange({ size, overlays: { mini: size === MINIMAP, tools: [], tale: null }, labels: new Map(), course: null });
    map.heed({ people: new Map([['nanli', 1]]), chosen: new Set() });
    play(6);
    const { east: middle, north: height, scale } = view ?? { east: NaN, north: NaN, scale: NaN };
    return { map, at: ([east, north]: Point): Point => [size.width / 2 + (east - middle) * scale, size.height / 2 - (north - height) * scale] };
  }

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [frames, now, heard.opened, heard.pressed, view, moment, leaps] = [[], 0, [], [], undefined, undefined, true];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('VideoDecoder', class {});
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([['dragon', RIBS], ['kun', EYE]] as const)('answers the mouse and wakes %s on a press without changing the choice', (id, spot) => {
    const { map, at } = begin();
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

  it('leaves the Kun asleep where the browser cannot play its water', () => {
    vi.stubGlobal('VideoDecoder', undefined);
    const { map, at } = begin();
    map.hover(at(EYE));
    map.press(at(EYE), false);
    play(3);
    expect(moment?.pointed).toBeNull();
    expect(moment?.awake.kun).toBeUndefined();
  });

  it('lets the Kun sink back where its water cannot be had', () => {
    leaps = false;
    const { map, at } = begin();
    const from = view;
    map.press(at(EYE), true);
    play(60);
    expect(moment?.awake.kun).toBeUndefined();
    expect(view).toEqual(from);
  });

  it.each([80, 1000 / 60, 1000 / 144])('keeps the Kun in the deep until its water has come, with a frame every %f milliseconds', (every) => {
    leaps = undefined;
    const { map, at } = begin();
    map.press(at(EYE), true);
    play(4800 / every, every);
    const waited = moment?.awake.kun ?? NaN;
    expect(waited).toBeLessThan(1.1);
    leaps = true;
    play(10);
    expect(moment?.awake.kun).toBeCloseTo(waited + 0.8);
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

  it('leaves the camera with the reader after a drag during the leap', () => {
    const { map, at } = begin();
    map.press(at(EYE), true);
    play(42);
    map.pan(120, -25);
    play(1);
    const held = view;
    play(180);
    expect(view).toEqual(held);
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
});
