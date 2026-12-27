import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device, Graphics } from '../render/device';
import { groundOf, type Moment, type View } from '../render/look';
import type { Painting } from '../render/painting';
import { CROWNS, EYES, SCENES, type Land } from '../art/deer';
import { holds } from '../art/ground';
import { DARKENS, wakesFor } from '../life/deer';
import type { Reports } from './contract';
import { runMap } from './map';

/** What the last frame showed, and by what it was painted. */
let view: View | undefined;
let moment: Moment | undefined;
/** Whether this browser can show how the beast rises, all that takes has been loaded, and its film has fallen behind. */
let [able, loaded, late] = [true, true, false];
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin({ software: false } as Device, life); }) satisfies Graphics }));
vi.mock('../render/painting', () => ({
  createPainting: (): Painting => ({
    resize() {}, prepare() {}, letter() {}, able: (id) => id !== 'deer' || able, rouse: (id) => id !== 'deer' || loaded, get late() { return late; },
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
/** The little lake over the eye of the beast, and its chin in the sea once it has changed the land. */
const LAKE = EYES.untouched.at;
const CHIN: Point = [5480, 1640];

describe('a wonder', () => {
  const life = { current: createLifetime(liveRunner) };
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const play = (count: number) => {
    for (let frame = 0; frame < count; frame += 1) {
      now += 80;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    }
  };
  const heard = { opened: [] as boolean[], pressed: [] as Parameters<Reports['onPress']>[], changed: 0 };

  /** Opens a map on the mortal world, and tells where on the stage it shows a spot. */
  function begin(size = FULL, still = false, land: Land = 'untouched') {
    const page: Reports = { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onChanged: () => { heard.changed += 1; }, onOpen: (open) => { heard.opened.push(open); }, onPress: (...press) => { heard.pressed.push(press); } };
    const map = runMap({ canvas: {} as OffscreenCanvas, ratio: 1, still, land }, page, life.current);
    map.arrange({ size, overlays: { mini: size === MINIMAP, tools: [], tale: null }, labels: new Map(), course: null });
    map.heed({ people: new Map([['nanli', 1]]), chosen: new Set() });
    play(6);
    const { east: middle, north: height, scale } = view ?? { east: NaN, north: NaN, scale: NaN };
    return { map, at: ([east, north]: Point): Point => [size.width / 2 + (east - middle) * scale, size.height / 2 - (north - height) * scale] };
  }

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [frames, now, heard.opened, heard.pressed, heard.changed, view, moment, able, loaded, late] = [[], 0, [], [], 0, undefined, undefined, true, true, false];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('answers the mouse and wakes when it is pressed, and chooses nothing', () => {
    const { map, at } = begin();
    map.hover(at(RIBS));
    play(3);
    expect(moment?.pointed).toBe('dragon');
    expect(heard.opened).toEqual([true]);
    map.press(at(RIBS), false);
    play(1);
    expect((moment?.clock ?? 0) - (moment?.woken.get('dragon') ?? 0)).toBeLessThan(0.2);
    expect(heard.pressed).toEqual([]);
  });

  it('goes on when it is pressed while it is awake', () => {
    const { map, at } = begin();
    map.press(at(RIBS), false);
    play(20);
    const first = moment?.woken.get('dragon');
    map.press(at(RIBS), false);
    play(1);
    expect(moment?.woken.get('dragon')).toBe(first);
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
    expect(moment?.woken.size).toBe(0);
  });

  it('is a part of the painting and no more where the reader wants nothing to move', () => {
    const { map, at } = begin(FULL, true);
    map.press(at(RIBS), false);
    play(3);
    expect(heard.pressed).toEqual([['nanli', false]]);
    expect(moment?.woken.size).toBe(0);
  });

  describe('that rises', () => {
    /** Frames that show so many seconds. */
    const seconds = (count: number) => Math.ceil(count / 0.08);
    const spotOf = ({ east, north, scale }: View) => [east, north, scale].map((value) => value.toFixed(3));
    const stands = DARKENS + SCENES.rise + 1;

    it('answers a press at once, and wakes when all is there that it takes', () => {
      const { map, at } = begin();
      loaded = false;
      map.press(at(LAKE), true);
      play(3);
      expect(moment).toMatchObject({ pointed: 'deer', beast: { land: 'untouched', awake: undefined } });
      loaded = true;
      play(1);
      expect(moment?.beast).toMatchObject({ land: 'changed', awake: { from: 'untouched' } });
    });

    it('changes its land for good, and says so once', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(seconds(wakesFor('untouched')) + 2);
      expect(moment?.beast).toEqual({ land: 'changed', awake: undefined });
      expect(heard).toMatchObject({ changed: 1, pressed: [] });
    });

    it('rises again from the land that it has changed, wherever it lies on that', () => {
      const { map, at } = begin(FULL, false, 'changed');
      map.press(at(LAKE), false);
      play(2);
      expect(moment?.beast.awake).toBeUndefined();
      map.press(at(CHIN), false);
      play(2);
      expect(moment?.beast.awake?.from).toBe('changed');
    });

    it('waits for a film that has fallen behind', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(seconds(2));
      const { since = NaN } = moment?.beast.awake ?? {};
      late = true;
      play(seconds(5));
      expect(moment?.beast.awake?.since).toBeCloseTo(since);
      late = false;
      play(seconds(1));
      expect(moment?.beast.awake?.since).toBeGreaterThan(since + 0.9);
    });

    it('is ground like any other where the browser cannot show how it rises', () => {
      const { map, at } = begin();
      [able, loaded] = [true, false];
      map.press(at(LAKE), false);
      play(1);
      // That is found out only when it is asked for the first time.
      able = false;
      play(1);
      expect(moment?.pointed).toBeNull();
      map.press(at(LAKE), false);
      expect(heard.pressed).toEqual([['qingmu', false]]);
    });

    it('is shown whole while it is up, and leaves the reader where they were', () => {
      const { map, at } = begin();
      const before = view;
      map.press(at(LAKE), false);
      play(seconds(stands));
      const shown = groundOf(view as View, FULL);
      for (const spot of CROWNS) expect(holds(shown, spot), spot.join()).toBe(true);
      expect(view?.scale).toBeGreaterThan((before?.scale ?? 0) * 3);
      play(seconds(wakesFor('untouched')));
      expect(spotOf(view as View)).toEqual(spotOf(before as View));
    });

    it('lets a reader who moves the map look elsewhere', () => {
      const { map, at } = begin();
      map.press(at(LAKE), false);
      play(seconds(stands));
      map.pan(300, 0);
      play(1);
      const taken = view;
      play(seconds(wakesFor('untouched')));
      expect(spotOf(view as View)).toEqual(spotOf(taken as View));
    });
  });
});
