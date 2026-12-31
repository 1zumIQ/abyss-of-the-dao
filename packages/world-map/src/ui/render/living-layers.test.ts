import { expect, it } from 'vitest';
import { LAYERS } from '../life/atmosphere';
import type { CourseTimes } from '../life/course';
import { DUEL_TIME } from '../life/duel';
import { createLivingLayers } from './living-layers';
import { lookAt } from './look';
import type { Numbers } from './pipelines';

const texture = { release() {} };
const device = { mesh: () => ({ kind: 'mesh' as const }) };
const textures = { grainMap: texture, scene: texture, air: texture, front: texture };
const makeLayers = () => createLivingLayers(
  device, textures,
  [
    { kind: 'halo', at: [0, 0], radius: 40, turn: 2, hue: [1, 1, 1], strength: 1 },
    { kind: 'motes', at: [0, 0], radius: 180, shape: 'glow', size: 8, speed: [0, 1], hue: [1, 1, 1], count: 60 },
  ],
  false,
);

/** Sizes the renderer sends to the device for a ring, lights over the ground and foreground weather. */
function sizesAt(scale: number) {
  const layers = makeLayers();
  const look = lookAt({ east: 0, north: 0, scale }, { width: 1600, height: 1400, ratio: 2 });
  const frame = { look, clock: 0, seconds: 0, pan: [0, 0] as const, awake: {} };
  const rings: Numbers<'halo'>[] = [];
  const lights: number[] = [];
  const weather: number[] = [];
  layers.paint(({ pipeline, numbers }) => {
    if (pipeline === 'halo') rings.push(numbers as Numbers<'halo'>);
    if (pipeline === 'spark') lights.push((numbers as Numbers<'spark'>).size);
  }, frame, []);
  layers.weather(({ numbers }) => { weather.push((numbers as Numbers<'spark'>).size); }, frame, 0, 0);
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

it('puts the light on the swords of the heap out for all of the duel, and no light anywhere else', () => {
  const layers = createLivingLayers(device, textures, LAYERS, false);
  const litAt = ([east, north]: readonly [number, number], awake: CourseTimes) => {
    const look = lookAt({ east, north, scale: 4 }, { width: 1200, height: 800, ratio: 1 });
    const amounts: number[] = [];
    layers.paint(({ pipeline, numbers }) => { if (pipeline === 'vein') amounts.push((numbers as Numbers<'vein'>).amount); }, { look, clock: 9, seconds: 0, pan: [0, 0], awake }, []);
    return amounts;
  };
  const [heap, capital] = [[-1575, 22], [0, -170]] as const;
  const [swords, veins] = [heap, capital].map((place) => litAt(place, {}));
  expect([swords.length > 0, veins.length > 0]).toEqual([true, true]);
  for (const since of [DUEL_TIME.stills, DUEL_TIME.meets, DUEL_TIME.swat, DUEL_TIME.shut]) expect(litAt(heap, { duel: since }), `second ${since}`).toEqual([]);
  for (const since of [0, DUEL_TIME.ends]) expect(litAt(heap, { duel: since }), `second ${since}`).toEqual(swords);
  expect(litAt(capital, { duel: DUEL_TIME.meets })).toEqual(veins);
});
