import { describe, expect, it } from 'vitest';
import type { Device, Mesh, Recording, Texture } from './device';
import { createRecorder, SQUARE, type Area, type Draw } from './recorder';

const mesh: Mesh = { kind: 'mesh' };
const texture = (): Texture => ({ release() {} });
const frame = { camera: [1, 2, 3], level: 4, pixels: [5, 6], grain: [1, 1], time: 7, ratio: 8, scale: 9, alive: 1, dusk: 0.25, hushed: 0, detail: 0.5, patternLevel: 6 };
/** The whole canvas shows. */
const WHOLE = { seen: [1, 1], watched: false } as const;

/** Records frames as a device with this alignment would get them. */
function setup(alignment: number, ready = () => true) {
  const recordings: Recording[] = [];
  const record = createRecorder({ alignment, ready, submit: (recording) => { recordings.push(recording); } } as Partial<Device> as Device, mesh, 'resting');
  return { record, recordings };
}

describe('createRecorder', () => {
  it('begins with the numbers of the frame, and those of every draw where the device can bind them', () => {
    const { record, recordings } = setup(256);
    const picture = texture();
    record(frame, WHOLE, [], (pass) => {
      pass('ground', { moves: (draw) => {
        for (const opacity of [0.25, 0.5]) draw({ pipeline: 'outline', mesh, numbers: { area: [10, 20, 30, 40], opacity }, textures: { picture } });
      } });
    });
    const [{ numbers, passes: [{ on, moves }] }] = recordings;
    expect([...numbers.subarray(0, 16)]).toEqual([1, 2, 3, 4, 5, 6, 1, 1, 7, 8, 9, 1, 0.25, 0, 0.5, 6]);
    expect(on).toBe('ground');
    expect(moves.map((each) => each.numbers)).toEqual([64, 128]);
    expect([...numbers.subarray(128, 133)]).toEqual([10, 20, 30, 40, 0.5]);
  });

  it('hands textures over in the order in which the pipeline names them', () => {
    const { record, recordings } = setup(4);
    const [picture, grainMap, home] = [texture(), texture(), texture()];
    record(frame, WHOLE, [], (pass) => {
      pass('maps', { moves: (draw) => { draw({ pipeline: 'pieceMaps', mesh, stream: new Float32Array(28), numbers: { window: [0, 0, 1], opacity: 1, halo: 0, awake: 0 }, textures: { home, grainMap, picture } }); } });
    });
    const { textures } = recordings[0].passes[0].moves[0];
    expect([picture, grainMap, home].map((each) => textures.indexOf(each))).toEqual([0, 1, 2]);
  });

  it('puts what draws bring for their meshes into one list, and leaves out draws of nothing', () => {
    const { record, recordings } = setup(4);
    const numbers = { band: [0, 0, 1, 1], veil: [0, 0, 1, 1], opacity: 1, turned: 0 };
    record(frame, WHOLE, [], (pass) => {
      pass('ground', { moves: (draw) => {
        for (const stream of [Float32Array.of(1, 2), new Float32Array(), Float32Array.of(3)]) draw({ pipeline: 'wheel', mesh, stream, numbers, textures: { picture: texture() } });
      } });
    });
    const [{ streams, passes: [{ moves }] }] = recordings;
    expect(moves.map(({ stream }) => stream && [...streams.subarray(stream.from, stream.from + stream.length)])).toEqual([[1, 2], [3]]);
  });

  it('keeps what was recorded when a frame outgrows its list, and leaves nothing of the frame before', () => {
    const { record, recordings } = setup(256);
    const draws = (opacity: number, count: number) => {
      record(frame, WHOLE, [], (pass) => {
        pass('ground', { moves: (draw) => { for (let index = 0; index < count; index += 1) draw({ pipeline: 'outline', mesh, numbers: { area: [index], opacity }, textures: { picture: texture() } }); } });
      });
    };
    draws(1, 200);
    draws(0, 1);
    const [large, small] = recordings;
    expect(large.passes[0].moves.map(({ numbers }) => large.numbers[numbers])).toEqual(Array.from({ length: 200 }, (_, index) => index));
    expect([...small.numbers.subarray(64, 72)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(small.numbers).toHaveLength(128);
  });

  describe('what rests', () => {
    const still = { frame, seen: WHOLE.seen as readonly [number, number], opacity: 1, picture: texture() };
    /** Records a frame after the other, and says of the last one whether what rests in it does, and whether only time has gone by. */
    function follow(...frames: readonly (typeof still)[]) {
      const { record, recordings } = setup(4);
      for (const { frame: of, seen, opacity, picture } of frames) {
        record(of, { ...WHOLE, seen }, [], (pass) => { pass('ground', { rests: (draw) => { draw({ pipeline: 'outline', mesh, numbers: { area: [0, 0, 1, 1], opacity }, textures: { picture } }); }, moves: () => {} }); });
      }
      const { steady, passes: [{ resting }] } = recordings[recordings.length - 1];
      return { steady, resting };
    }

    it('is known again when only time has gone by', () => {
      expect(follow(still, { ...still, frame: { ...frame, time: 70 } })).toEqual({ steady: true, resting: true });
    });

    it.each([
      ['nothing came before', []],
      ['the camera has moved', [{ ...still, frame: { ...frame, camera: [1, 2.5, 3] } }]],
      ['less of the canvas showed', [{ ...still, seen: [0.5, 1] as const }]],
      ['it was drawn with other numbers', [{ ...still, opacity: 0.5 }]],
      ['it was drawn with another picture', [{ ...still, picture: texture() }]],
    ])('is painted anew when %s', (_, before) => {
      expect(follow(...before, still)).toEqual({ steady: false, resting: false });
    });

    it('is painted anew after a frame that left its target out, and so is all that depends on it', () => {
      const { record, recordings } = setup(4);
      const rests = (draw: Draw) => { draw({ pipeline: 'outline', mesh, numbers: { area: [0, 0, 1, 1], opacity: 1 }, textures: { picture: still.picture } }); };
      for (const [time, whole] of [[1, true], [2, false], [3, false], [4, true], [5, true]] as const) {
        record({ ...frame, time }, WHOLE, [], (pass) => {
          if (whole) {
            pass('ground', { rests, moves: () => {} });
            // What nothing rests on may have held something before.
            pass('fronts', { rests: () => {}, moves: () => {} });
          }
          pass('signs', { moves: () => {} });
        });
      }
      expect(recordings.map(({ steady, passes }) => [steady, ...passes.flatMap(({ on, resting }) => (on === 'signs' ? [] : [resting]))])).toEqual([
        [false, false, false], [true], [true], [false, false, false], [true, true, true],
      ]);
    });

    it('is drawn all over the canvas at first, and then only where something moves, once that is bare again', () => {
      const { record, recordings } = setup(4);
      const pixels = [SQUARE * 6, SQUARE * 5];
      for (const time of [1, 2]) {
        record({ ...frame, pixels, time }, WHOLE, [[SQUARE + 1, 1, SQUARE + 2, 2]], (pass) => { pass('maps', {
          rests: (draw) => { draw({ pipeline: 'window', mesh, numbers: { area: [0, 0, 1, 1], opacity: 1, covers: [] }, textures: { picture: still.picture } }); }, moves: () => {},
        }); });
      }
      /** What rests in a frame, by the share of the canvas that it is drawn through. */
      const shares = ({ streams, passes: [{ rests, through: { from, length } }] }: Recording) => rests.map(({ pipeline }) => {
        let share = 0;
        for (let at = from; at < from + length; at += 4) share += (streams[at + 2] - streams[at]) * (streams[at + 3] - streams[at + 1]);
        return [pipeline, Math.round(share * 30)];
      });
      expect(recordings.map(shares)).toEqual([[['window', 30]], [['bareMaps', 1], ['window', 1]]]);
    });
  });

  describe('a frame like the last one', () => {
    const [picture, grainMap] = [texture(), texture()];
    const numbers = { band: [0, 0, 1, 1], veil: [0, 0, 1, 1], opacity: 1, turned: 0 };
    const moment = { time: 7, opacity: 1, stream: [1, 2], picture };
    /** How many of some frames reach the device. */
    function submitted(moments: readonly (typeof moment)[], ready?: () => boolean) {
      const { record, recordings } = setup(256, ready);
      for (const { time, opacity, stream, picture: shown } of moments) {
        record({ ...frame, time }, WHOLE, [], (pass) => { pass('ground', {
          rests: (draw) => { draw({ pipeline: 'outline', mesh, numbers: { area: [0, 0, 1, 1], opacity: 1 }, textures: { picture: grainMap } }); },
          moves: (draw) => { draw({ pipeline: 'wheel', mesh, stream: Float32Array.from(stream), numbers: { ...numbers, opacity }, textures: { picture: shown } }); },
        }); });
      }
      return recordings.length;
    }

    it('is not drawn again', () => {
      expect(submitted([moment, moment, moment])).toBe(1);
    });

    it.each([
      ['time goes by', { time: 8 }],
      ['something is drawn with other numbers', { opacity: 0.5 }],
      ['something has another shape', { stream: [1, 3] }],
      ['something shows another picture', { picture: texture() }],
    ])('is drawn once %s, and again on the way back', (_, change) => {
      expect(submitted([moment, { ...moment, ...change }, moment])).toBe(3);
    });

    it('is drawn until every pipeline was ready for it', () => {
      const answers = [false, false, true];
      expect(submitted([moment, moment, moment, moment, moment], () => answers.shift() ?? true)).toBe(3);
    });
  });

  describe('the squares in which something moves', () => {
    const [across, up] = [SQUARE * 4, SQUARE * 2];
    /** The squares of the last of some frames, by column and row, when these areas move in them. */
    function squares(...moments: readonly (readonly Area[])[]) {
      const { record, recordings } = setup(4);
      for (const within of moments) record({ ...frame, pixels: [across, up] }, WHOLE, within, () => {});
      const { streams, areas } = recordings[recordings.length - 1];
      return Array.from({ length: areas }, (_, index) => `${(streams[index * 4] * across) / SQUARE},${(streams[index * 4 + 1] * up) / SQUARE}`).sort();
    }

    it('are listed once, however much lies over each other', () => {
      expect(squares([[10, 10, SQUARE + 10, 20], [12, 12, 30, 30]])).toEqual(['0,0', '1,0']);
    });

    it('take in what has moved away since the last frame', () => {
      expect(squares([[10, 10, 20, 20]], [[SQUARE + 1, SQUARE + 1, SQUARE + 9, SQUARE + 9]], [[SQUARE * 3, 0, across, 9]])).toEqual(['1,1', '3,0']);
    });

    it('find room however many they are', () => {
      const { record, recordings } = setup(4);
      const [columns, rows] = [60, 34];
      const pixels = [SQUARE * columns, SQUARE * rows];
      record({ ...frame, pixels }, WHOLE, [[0, 0, pixels[0], pixels[1]]], () => {});
      const [{ streams, areas }] = recordings;
      expect(areas).toBe(columns * rows);
      expect([...streams.subarray(areas * 4 - 4, areas * 4)]).toEqual([(columns - 1) / columns, (rows - 1) / rows, 1, 1].map(Math.fround));
    });

    it('end at the canvas', () => {
      expect(squares([[-500, SQUARE, 10, 900], [across + 5, 0, across + 9, 9]])).toEqual(['0,1']);
    });

    it.each<[string, Area]>([
      ['west', [-SQUARE * 3, 0, -SQUARE - 6, 9]],
      ['east', [across + SQUARE, 0, across + SQUARE * 2, 9]],
      ['south', [0, -SQUARE * 3, 9, -SQUARE - 6]],
      ['north', [0, up + SQUARE, 9, up + SQUARE * 2]],
    ])('are none for what lies wholly %s of the canvas', (_, area) => {
      expect(squares([area])).toEqual([]);
    });
  });
});
