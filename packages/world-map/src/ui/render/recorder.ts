import type { Device, Mesh, RecordedDraw, Recording, Texture } from './device';
import { FRAME, PIPELINES, type Numbers, type Pipeline, type Reads, type Sizes, type TargetName, type Values } from './pipelines';

/** Draws a mesh, or nothing while its pipeline is not ready. */
export type Draw = <Name extends Pipeline>(call: Readonly<{
  pipeline: Name;
  mesh: Mesh;
  /** The numbers the mesh was made without. */
  stream?: Float32Array;
  count?: number;
  numbers: Numbers<Name>;
  textures: Readonly<Record<Reads<Name>, Texture>>;
}>) => void;
/** Paints on a target from nothing on. */
export type Pass = (on: TargetName, paint: (draw: Draw) => void) => void;

const BYTES = Float32Array.BYTES_PER_ELEMENT;

/** Where each number goes: as uniform blocks lay them out, twos on even places, threes, fours and lists on every fourth. */
export function placesOf(sizes: Sizes) {
  let end = 0;
  const places = Object.entries(sizes).map(([name, size]) => {
    const [length, step] = typeof size === 'number' ? [size, size === 3 ? 4 : size] : [size.rows * 4, 4];
    const from = Math.ceil(end / step) * step;
    end = from + length;
    return { name, from };
  });
  return { places, length: Math.ceil(end / 4) * 4 };
}

/** A list of numbers that is filled anew for every frame and grows with the largest. */
function createList(step = 1) {
  let [list, end] = [new Float32Array(4096), 0];
  return {
    empty() { end = 0; },
    /** Makes room for so many numbers and says where it begins. */
    room(length: number) {
      const from = end;
      end = Math.ceil((from + length) / step) * step;
      if (end > list.length) {
        const larger = new Float32Array(Math.max(end, list.length * 2));
        larger.set(list);
        list = larger;
      }
      return from;
    },
    get all() { return list; },
    get filled() { return list.subarray(0, end); },
  };
}

const FRAME_PLACES = placesOf(FRAME);
const PLACES = Object.fromEntries(Object.entries(PIPELINES).map(([name, { numbers }]) => [name, placesOf(numbers)])) as Record<Pipeline, ReturnType<typeof placesOf>>;

/** Records a frame and hands it to the device as a whole. */
export function createRecorder(device: Device) {
  const [numbers, streams] = [createList(device.alignment / BYTES), createList()];

  function put({ places, length }: ReturnType<typeof placesOf>, values: Readonly<Record<string, number | readonly number[] | Float32Array>>) {
    const start = numbers.room(length);
    const list = numbers.all;
    list.fill(0, start, start + length);
    for (const { name, from } of places) {
      const value = values[name];
      if (typeof value === 'number') list[start + from] = value;
      else for (let index = 0; index < value.length; index += 1) list[start + from + index] = value[index];
    }
    return start;
  }

  return (frame: Values<typeof FRAME>, paint: (pass: Pass) => void) => {
    numbers.empty();
    streams.empty();
    put(FRAME_PLACES, frame);
    const passes: Recording['passes'][number][] = [];
    paint((on, within) => {
      const draws: RecordedDraw[] = [];
      within(({ pipeline, mesh, stream, count, numbers: values, textures }) => {
        if (stream?.length === 0 || count === 0) return;
        const from = stream && streams.room(stream.length);
        if (stream && from !== undefined) streams.all.set(stream, from);
        draws.push({
          pipeline, mesh, count,
          textures: PIPELINES[pipeline].textures.map((name) => textures[name as keyof typeof textures]),
          numbers: put(PLACES[pipeline], values),
          stream: stream && from !== undefined ? { from, length: stream.length } : undefined,
        });
      });
      passes.push({ on, draws });
    });
    device.submit({ numbers: numbers.filled, streams: streams.filled, passes });
  };
}
