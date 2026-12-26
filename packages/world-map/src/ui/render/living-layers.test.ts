import { expect, it } from 'vitest';
import { createLivingLayers } from './living-layers';
import { lookAt } from './look';
import type { Numbers } from './pipelines';

const texture = { release() {} };
const layers = createLivingLayers(
  { mesh: () => ({ kind: 'mesh' }) },
  { grainMap: texture, scene: texture, air: texture, front: texture },
  [
    { kind: 'halo', at: [0, 0], radius: 40, turn: 2, hue: [1, 1, 1], strength: 1 },
    { kind: 'motes', at: [0, 0], radius: 180, shape: 'glow', size: 8, speed: [0, 1], hue: [1, 1, 1], count: 60 },
  ],
  false, { show: () => undefined, drawn: () => 0 },
);

/** Sizes the renderer sends to the device for a ring, lights over the ground and foreground weather. */
function sizesAt(scale: number) {
  const look = lookAt({ east: 0, north: 0, scale }, { width: 1600, height: 1400, ratio: 2 });
  const frame = { look, now: 0, clock: 0, pan: [0, 0] as const, woken: new Map<string, number>() };
  const rings: Numbers<'halo'>[] = [];
  const lights: number[] = [];
  const weather: number[] = [];
  layers.paint(({ pipeline, numbers }) => {
    if (pipeline === 'halo') rings.push(numbers as Numbers<'halo'>);
    if (pipeline === 'spark') lights.push((numbers as Numbers<'spark'>).size);
  }, frame);
  layers.weather(({ numbers }) => { weather.push((numbers as Numbers<'spark'>).size); }, frame);
  return { ring: rings[0], light: lights[0], weather: weather[0] };
}

it('halves both the fine stroke and its glow when a ring recedes to half its size', () => {
  const { ring: near } = sizesAt(1.28);
  const { ring: far } = sizesAt(0.64);
  expect(far.width).toBeCloseTo(near.width / 2);
  expect(far.reach).toBeCloseTo(near.reach / 2);
});

it('shrinks the lights of a place while the weather keeps its size on screen', () => {
  const near = sizesAt(1.28);
  const far = sizesAt(0.64);
  expect(far.light).toBeCloseTo(near.light / 2);
  expect(far.weather).toBeCloseTo(near.weather);
});
