import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import type { Graphics } from '../render/device';
import { runMap } from './map';

let surroundings: ReturnType<typeof createSurroundings>;
/** What the canvas is painted on: nothing, or as many pixels as it was sized to. */
let easel: number | undefined;
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => {
  begin({ ...surroundings.device, resize(width, height) { easel = width * height; }, strip() { easel = undefined; } }, life);
}) satisfies Graphics }));

const life = { current: createLifetime(liveRunner) };
beforeEach(() => {
  [surroundings, life.current, easel] = [createSurroundings(), createLifetime(liveRunner), undefined];
  // The scene's clock begins at a moment at which nothing drifts into the view.
  vi.spyOn(Math, 'random').mockReturnValue(0.02);
});
afterEach(() => {
  life.current.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens the map. Its stage keeps its size, whatever screen it is on. */
function open() {
  const map = runMap({ canvas: {} as OffscreenCanvas, still: false }, {
    onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onOpen() {}, onPress() {}, onStay() {},
  }, life.current);
  const arrange = (ratio: number) => { map.arrange({ size: { width: 800, height: 500 }, ratio, overlays: { mini: false, tools: [], tale: null }, labels: new Map(), course: null }); };
  arrange(1);
  return { map, arrange };
}

it('gives back what it is painted on while the page is out of sight, and goes on in the same view without loading that again', async () => {
  const { map } = open();
  map.visit('shushan');
  // It has all that it shows once it has asked for nothing new for some frames.
  let [before, quiet] = [0, 0];
  await vi.waitFor(() => {
    surroundings.frame();
    quiet = surroundings.asked.length > 0 && surroundings.asked.length === before ? quiet + 1 : 0;
    before = surroundings.asked.length;
    expect(quiet).toBeGreaterThan(8);
  }, { interval: 1 });
  const { view } = map;
  expect(easel).toBe(400_000);

  map.doze();
  expect(easel).toBeUndefined();

  surroundings.frame();
  surroundings.frame();
  expect(easel).toBe(400_000);
  expect(map.view).toEqual(view);
  expect(surroundings.asked).toHaveLength(before);
});

it('is painted anew with the pixels of another screen, in the same view', async () => {
  const { map, arrange } = open();
  await vi.waitFor(() => {
    surroundings.frame();
    expect(easel).toBe(400_000);
  }, { interval: 1 });
  const { view } = map;
  arrange(2);
  surroundings.frame();
  expect(easel).toBe(1_600_000);
  expect(map.view).toEqual(view);
});

it('lets a reader come as close to the painting on a denser screen, which only shows it sharper', () => {
  const { map, arrange } = open();
  const closest = [1, 2, 3].map((ratio) => {
    arrange(ratio);
    map.zoom(1e6, undefined, false);
    map.zoom(1e6, undefined, false);
    const { scale } = map.view;
    map.zoom(1e-6, undefined, false);
    return scale;
  });
  expect(closest[1] * 2).toBeCloseTo(closest[0], 6);
  expect(closest[2]).toBeCloseTo(closest[1], 6);
});
