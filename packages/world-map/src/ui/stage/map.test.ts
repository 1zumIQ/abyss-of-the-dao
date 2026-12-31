import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { WANDERER } from '@daoyuan/world-map/atlas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { core } from 'zod/mini';
import type { Graphics } from '../render/device';
import { receiveOrder, receiveReport, sending, type Orders, type Reports, type Spot } from './contract';
import { runMap } from './map';

// There is no graphics card here, so the page shows the marks and names where the map says.
vi.mock('../render/graphics', () => ({ openGraphics: ((_canvas, life, begin) => { begin(undefined, life); }) satisfies Graphics }));

const size = { width: 1600, height: 1000 };
const labels = new Map(['shushan', 'kunlun', WANDERER].map((id) => [id, { width: 70, height: 21 }]));

describe('runMap', () => {
  const life = { current: createLifetime(liveRunner) };
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  /** Goes on by so many frames, each of which takes 80 milliseconds. */
  const play = (count: number) => {
    for (let frame = 0; frame < count; frame += 1) {
      now += 80;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    }
  };
  let spots: ReadonlyMap<string, Spot> = new Map();
  const heard = { opened: [] as boolean[], pressed: [] as Parameters<Reports['onPress']>[] };

  function begin(still = false): Orders {
    const page: Reports = {
      onReady() {}, onStill() {}, onBare() {}, onSight() {},
      onSpots: (all) => { spots = all; }, onOpen: (open) => { heard.opened.push(open); }, onPress: (...press) => { heard.pressed.push(press); }, onStay() {}, onFind() {}, onShowing() {},
    };
    const map = runMap({ canvas: {} as OffscreenCanvas, still }, page, life.current);
    map.arrange({ size, ratio: 1, overlays: { mini: false, tools: [], tale: null, chart: false }, labels, course: null });
    map.heed({ people: new Map([['shushan', 3], [WANDERER, 1]]), chosen: new Set() });
    play(10);
    return map;
  }
  const spotOf = (id: string) => {
    const { x = NaN, y = NaN } = spots.get(id) ?? {};
    return [x, y] as const;
  };

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [frames, now, heard.opened, heard.pressed] = [[], 0, [], []];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Math, 'random').mockReturnValue(0.02);
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects a malformed worker press before it can change the selection', () => {
    const map = begin();
    const spot = spotOf('shushan');
    expect(() => receiveOrder(map, ['press', spot, 'false'])).toThrow(core.$ZodError);
    expect(heard.pressed).toEqual([]);
    receiveOrder(map, ['press', spot, false]);
    expect(heard.pressed).toEqual([['shushan', true]]);
  });

  it('rejects a worker handoff containing an unknown target', () => {
    const accept = vi.fn();
    const page = sending<Reports>(accept);
    expect(() => receiveReport(page, ['onBare', ['deer', 'unknown']])).toThrow(core.$ZodError);
    expect(accept).not.toHaveBeenCalled();
    receiveReport(page, ['onBare', ['deer', 'kun']]);
    expect(accept).toHaveBeenCalledWith(['onBare', ['deer', 'kun']]);
  });

  it('points at a place that drifts under a resting mouse while the map rests', () => {
    const map = begin();
    const [x, y] = spotOf(WANDERER);
    play(50);
    const [laterX, laterY] = spotOf(WANDERER);
    // It keeps to its way for so short a time, so the mouse can wait for it farther along.
    const ahead = 90 / Math.hypot(laterX - x, laterY - y);
    map.hover([laterX + (laterX - x) * ahead, laterY + (laterY - y) * ahead]);
    play(1);
    expect(heard.opened).toEqual([]);
    play(1500);
    expect(heard.opened[0]).toBe(true);
  });

  it.each([['finds the place whose mark is pressed', 0, 'shushan'], ['finds it a little beside for a finger', 14, 'shushan']])('%s', (_, beside, id) => {
    const map = begin();
    const [x, y] = spotOf(id);
    map.press([x, y - beside], beside > 0);
    expect(heard.pressed).toEqual([[id, true]]);
  });

  it('brings a location that it was sent to into the middle', () => {
    const map = begin();
    map.visit('shushan');
    play(60);
    const [x, y] = spotOf('shushan');
    expect(Math.abs(x - 800)).toBeLessThan(120);
    expect(Math.abs(y - 500)).toBeLessThan(200);
  });

  it('arrives at once where the reader wants nothing to move', () => {
    const map = begin(true);
    const [before] = spotOf('shushan');
    map.zoom(2);
    play(12);
    const [after] = spotOf('shushan');
    expect((after - 800) / (before - 800)).toBeCloseTo(2, 1);
  });
});
