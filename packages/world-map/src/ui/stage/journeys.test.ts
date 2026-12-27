import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { EYES } from '../art/deer';
import { HOLLOW } from '../art/market';
import { REFLECTIONS } from '../art/moons';
import { CARP, MARKET_PICTURES } from '../art/pictures';
import { MOON_TIME } from '../life/moons';
import { contentsOf, picturesIn } from '../render/contents';
import type { Graphics } from '../render/device';
import { lookAt, type Moment, type View } from '../render/look';
import { lengthOf } from '../render/pipelines';
import { runMap } from './map';

let surroundings: ReturnType<typeof createSurroundings>;
/** What the last frame showed. */
let last: Readonly<{ view: View; moment: Moment }> | undefined;
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin(surroundings.device, life); }) satisfies Graphics }));
vi.mock('../render/painting', async (original) => {
  const { createPainting } = await original<typeof import('../render/painting')>();
  return {
    createPainting: (...given: Parameters<typeof createPainting>) => {
      const painting = createPainting(...given);
      return { ...painting, draw: (view: View, moment: Moment) => { last = { view, moment }; return painting.draw(view, moment); } };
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
  async function begin() {
    const map = runMap({ canvas: {} as OffscreenCanvas, ratio: 1, still: false, land: 'untouched' }, { onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onChanged() {}, onOpen() {}, onPress() {} }, life.current);
    map.arrange({ size: STAGE, overlays: { mini: false, tools: [], tale: null }, labels: new Map(), course: null });
    map.heed({ people: new Map([['kunlun', 1]]), chosen: new Set() });
    await pass(1);
    return map;
  }
  const at = ([east, north]: Point): Point => {
    const { view } = last ?? { view: { east: NaN, north: NaN, scale: NaN } };
    return [STAGE.width / 2 + (east - view.east) * view.scale, STAGE.height / 2 - (north - view.north) * view.scale];
  };
  const awake = () => last?.moment.awake ?? {};
  /** Each light and each traveller that reached the graphics card is a square on the canvas. */
  const market = () => surroundings.painted?.passes.flatMap(({ moves }) => moves).reduce((count, { pipeline, stream }) => (
    pipeline === 'market' && stream ? count + stream.length / lengthOf('market') : count
  ), 0);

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
    const shown = picturesIn(contentsOf(lookAt(view ?? { east: NaN, north: NaN, scale: NaN }, { ...STAGE, ratio: 1 }), false, 'untouched')).map(({ url }) => url);
    const asked = surroundings.asked.filter((url) => !url.includes('/tiles/'));
    expect(asked.length).toBeGreaterThan(3);
    expect(asked.filter((url) => !shown.includes(url))).toEqual([]);
  });
});
