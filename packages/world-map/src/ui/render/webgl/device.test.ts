import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, expect, it } from 'vitest';
import type { Device, RecordedDraw, Recording } from '../device';
import { QUAD } from '../meshes';
import { openWebgl } from './device';

const life = createLifetime(liveRunner);
afterEach(() => { life.close(); });

it('brings the areas that many draws share to the graphics card once a frame', () => {
  const streamed: number[][] = [];
  const answers: Readonly<Record<string, (...given: never[]) => unknown>> = {
    isContextLost: () => false,
    getParameter: () => 256,
    getExtension: () => null,
    bufferData: (_target: string, _data: Float32Array, usage: string, from: number, length: number) => { if (usage === 'STREAM_DRAW' && length !== undefined) streamed.push([from, length]); },
  };
  // Every constant is its own name, and all else is there and works.
  const gl = new Proxy({}, { get: (_, name: string) => (name === 'canvas' ? canvas : answers[name] ?? (/^[A-Z]/.test(name) ? name : () => ({}))) });
  const canvas = { width: 0, height: 0, getContext: () => gl, addEventListener() {}, removeEventListener() {} } as unknown as OffscreenCanvas;
  let device: Device | undefined;
  openWebgl(canvas, life, (made) => { device = made; });
  if (!device) throw new Error('There are no graphics');
  device.resize(512, 512, { resting: 1, moving: 1 });
  const rectangle = device.mesh({ row: 'corner', data: QUAD }, { row: 'area' });
  const tile: RecordedDraw = { pipeline: 'tile', mesh: rectangle, textures: [], numbers: 0 };
  const own: RecordedDraw = { ...tile, stream: { from: 8, length: 4 } };
  const [squares, whole] = [{ from: 0, length: 4 }, { from: 4, length: 4 }];
  const frame: Recording = {
    numbers: new Float32Array(256), streams: new Float32Array(12), areas: 1, pace: 'resting', seen: [1, 1], steady: false, watched: false,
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
