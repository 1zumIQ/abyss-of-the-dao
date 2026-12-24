import { describe, expect, it } from 'vitest';
import type { Device, Mesh, Recording, Texture } from './device';
import { createRecorder, placesOf } from './recorder';

const mesh: Mesh = { kind: 'mesh' };
const texture = (): Texture => ({ release() {} });
const frame = { camera: [1, 2, 3], level: 4, pixels: [5, 6], time: 7, ratio: 8, scale: 9, alive: 1 };

/** Records frames as a device with this alignment would get them. */
function setup(alignment: number) {
  const recordings: Recording[] = [];
  const record = createRecorder({ alignment, submit: (recording) => { recordings.push(recording); } } as Partial<Device> as Device);
  return { record, recordings };
}

describe('placesOf', () => {
  it('lays numbers out as uniform blocks do', () => {
    const { places, length } = placesOf({ hue: 3, amount: 1, second: 3, spot: 2, level: 1, rings: { rows: 2 }, beam: 2 });
    expect(Object.fromEntries(places.map(({ name, from }) => [name, from]))).toEqual({ hue: 0, amount: 3, second: 4, spot: 8, level: 10, rings: 12, beam: 20 });
    expect(length).toBe(24);
  });
});

describe('createRecorder', () => {
  it('begins with the numbers of the frame, and those of every draw where the device can bind them', () => {
    const { record, recordings } = setup(256);
    const picture = texture();
    record(frame, (pass) => {
      pass('ground', (draw) => {
        for (const opacity of [0.25, 0.5]) draw({ pipeline: 'outline', mesh, numbers: { area: [10, 20, 30, 40], opacity }, textures: { picture } });
      });
    });
    const [{ numbers, passes: [{ on, draws }] }] = recordings;
    expect([...numbers.subarray(0, 10)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 1]);
    expect(on).toBe('ground');
    expect(draws.map((each) => each.numbers)).toEqual([64, 128]);
    expect([...numbers.subarray(128, 133)]).toEqual([10, 20, 30, 40, 0.5]);
  });

  it('hands textures over in the order in which the pipeline names them', () => {
    const { record, recordings } = setup(4);
    const [picture, grainMap, home] = [texture(), texture(), texture()];
    record(frame, (pass) => {
      pass('maps', (draw) => { draw({ pipeline: 'pieceMaps', mesh, stream: new Float32Array(28), numbers: { window: [0, 0, 1], opacity: 1, halo: 0, awake: 0 }, textures: { home, grainMap, picture } }); });
    });
    const { textures } = recordings[0].passes[0].draws[0];
    expect([picture, grainMap, home].map((each) => textures.indexOf(each))).toEqual([0, 1, 2]);
  });

  it('puts what draws bring for their meshes into one list, and leaves out draws of nothing', () => {
    const { record, recordings } = setup(4);
    const numbers = { band: [0, 0, 1, 1], veil: [0, 0, 1, 1], opacity: 1, turned: 0 };
    record(frame, (pass) => {
      pass('ground', (draw) => {
        for (const stream of [Float32Array.of(1, 2), new Float32Array(), Float32Array.of(3)]) draw({ pipeline: 'wheel', mesh, stream, numbers, textures: { picture: texture() } });
      });
    });
    const [{ streams, passes: [{ draws }] }] = recordings;
    expect(draws.map(({ stream }) => stream)).toEqual([{ from: 0, length: 2 }, { from: 2, length: 1 }]);
    expect([...streams]).toEqual([1, 2, 3]);
  });

  it('keeps what was recorded when a frame outgrows its list, and leaves nothing of the frame before', () => {
    const { record, recordings } = setup(256);
    const draws = (opacity: number, count: number) => {
      record(frame, (pass) => {
        pass('ground', (draw) => { for (let index = 0; index < count; index += 1) draw({ pipeline: 'outline', mesh, numbers: { area: [index], opacity }, textures: { picture: texture() } }); });
      });
    };
    draws(1, 200);
    draws(0, 1);
    const [large, small] = recordings;
    expect(large.passes[0].draws.map(({ numbers }) => large.numbers[numbers])).toEqual(Array.from({ length: 200 }, (_, index) => index));
    expect([...small.numbers.subarray(64, 72)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(small.numbers).toHaveLength(128);
  });
});
