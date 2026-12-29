import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Device, RecordedDraw, Recording } from '../device';
import { QUAD } from '../meshes';
import { AT_ONCE, PIPELINES } from '../pipelines';
import { openWebgl } from './device';

const life = { current: createLifetime(liveRunner) };
beforeEach(() => { life.current = createLifetime(liveRunner); });
afterEach(() => { life.current.close(); });

/** Opens the map on a graphics card on which every constant is its own name, and all else is there and works but for these. */
function open(answers: Readonly<Record<string, (...given: never[]) => unknown>> = {}) {
  const own: typeof answers = { isContextLost: () => false, getParameter: () => 256, getExtension: () => null, ...answers };
  const gl = new Proxy({}, { get: (_, name: string) => (name === 'canvas' ? canvas : own[name] ?? (/^[A-Z]/.test(name) ? name : () => ({}))) });
  const canvas = { width: 0, height: 0, getContext: () => gl, addEventListener() {}, removeEventListener() {} } as unknown as OffscreenCanvas;
  let device: Device | undefined;
  openWebgl(canvas, life.current, (made) => { device = made; });
  if (!device) throw new Error('There are no graphics');
  device.resize(512, 512, { resting: 1, moving: 1 });
  return device;
}
const FRAME: Recording = { numbers: new Float32Array(256), streams: new Float32Array(12), areas: 1, pace: 'resting', seen: [1, 1], steady: false, watched: false, passes: [] };

it('brings the areas that many draws share to the graphics card once a frame', () => {
  const streamed: number[][] = [];
  const device = open({ bufferData: (_target: string, _data: Float32Array, usage: string, from: number, length: number) => { if (usage === 'STREAM_DRAW' && length !== undefined) streamed.push([from, length]); } });
  const rectangle = device.mesh({ row: 'corner', data: QUAD }, { row: 'area' });
  const tile: RecordedDraw = { pipeline: 'tile', mesh: rectangle, textures: [], numbers: 0 };
  const own: RecordedDraw = { ...tile, stream: { from: 8, length: 4 } };
  const [squares, whole] = [{ from: 0, length: 4 }, { from: 4, length: 4 }];
  const frame: Recording = {
    ...FRAME,
    passes: [
      { on: 'ground', rests: [tile, tile, tile], through: whole, moves: [own], resting: false },
      { on: 'maps', rests: [tile, tile], through: whole, moves: [], resting: false },
      { on: 'fronts', rests: [tile, tile], through: squares, moves: [], resting: true },
    ],
  };
  device.submit(frame);
  // What a draw brings for itself takes their place in the buffer, so they come again after it.
  expect(streamed).toEqual([[4, 4], [8, 4], [4, 4], [0, 4]]);
  device.submit(frame);
  expect(streamed).toHaveLength(8);
});

it('gathers the mist in every second frame while the view rests, and in each while it moves', () => {
  let drawn = 0;
  const device = open({ drawArrays: () => { drawn += 1; } });
  const haze: RecordedDraw = { pipeline: 'haze', mesh: device.mesh({ row: 'corner', data: QUAD }), textures: [], numbers: 0 };
  const gathered = (...steady: readonly boolean[]) => steady.map((rests) => {
    const before = drawn;
    device.submit({ ...FRAME, steady: rests, passes: [{ on: 'mist', rests: [], through: { from: 0, length: 0 }, moves: [haze], resting: false }] });
    return drawn - before;
  });
  expect(gathered(false, true, true, true, true, false, false, true)).toEqual([1, 0, 1, 0, 1, 1, 1, 0]);
});

it('raises a shader that the driver refuses once, and from then on tells that nobody has to wait for it', async () => {
  /** The driver takes what the map begins with, and nothing after that. */
  let refuses = false;
  const device = open({
    createProgram: () => ({ refused: refuses }), getShaderInfoLog: () => 'too long',
    getProgramParameter: (program: Readonly<{ refused: boolean }>, asked: string) => asked === 'LINK_STATUS' && !program.refused,
  });
  refuses = true;
  expect([device.ready('passage'), device.missing('passage')]).toEqual([false, false]);
  await vi.waitFor(() => { expect(() => device.ready('passage')).toThrow(/passage: .*too long/u); }, 5000);
  expect([device.ready('passage'), device.missing('passage'), device.missing('tile', 'passage')]).toEqual([false, true, true]);
  expect([device.ready('tile'), device.missing('tile')]).toEqual([true, false]);
});

it('begins without the shaders of the scenes, and compiles all of them as soon as they are there where the driver would hold a frame up for each', async () => {
  let compiled = 0;
  const device = open({ createProgram: () => { compiled += 1; return {}; } });
  const begun = compiled;
  expect(begun).toBeLessThan(AT_ONCE.length + 5);
  expect([device.ready('tile'), device.ready('ferry'), compiled]).toEqual([true, false, begun]);
  await vi.waitFor(() => { expect(device.ready('ferry')).toBe(true); }, 5000);
  expect(compiled - begun).toBe(Object.keys(PIPELINES).length - AT_ONCE.length);
});
