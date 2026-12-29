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

it('gives back what it is painted on while the page is out of sight, and goes on in the same view without loading that again', async () => {
  const map = runMap({ canvas: {} as OffscreenCanvas, ratio: 1, still: false }, {
    onReady() {}, onStill() {}, onBare() {}, onSight() {}, onSpots() {}, onOpen() {}, onPress() {}, onStay() {},
  }, life.current);
  map.arrange({ size: { width: 800, height: 500 }, overlays: { mini: false, tools: [], tale: null }, labels: new Map(), course: null });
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
