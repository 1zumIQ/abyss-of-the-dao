import type { Device, Mesh, RecordedDraw, RecordedPass, Texture } from './device';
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
/** A rectangle of the canvas by its south-west and its north-east corner, in pixels. */
export type Area = readonly [west: number, south: number, east: number, north: number];
/**
 * Paints on a target. What `rests` comes first, and stays from one frame to the next as long as it is recorded alike. What
 * `moves` over it is painted anew in every frame. A target on which nothing rests is painted anew as a whole.
 */
export type Pass = (on: TargetName, paint: Readonly<{ rests?: (draw: Draw) => void; moves: (draw: Draw) => void }>) => void;

const BYTES = Float32Array.BYTES_PER_ELEMENT;
/** Pixels along a side of the squares of the canvas that are painted anew where something moves. No pixel is painted twice for two things that lie over each other. */
export const SQUARE = 64;

/** Where each number goes: as uniform blocks lay them out, twos on even places, threes, fours and lists on every fourth. */
export function placesOf(sizes: Sizes) {
  let end = 0;
  const places = Object.entries(sizes).map(([name, size]) => {
    const [length, step] = typeof size === 'number' ? [size, size === 3 ? 4 : size] : [size.rows * 4, 4];
    const from = Math.ceil(end / step) * step;
    end = from + length;
    return { name, from, length };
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

/** The numbers of the squares that some areas touch, row by row from the south-west. */
function squaresIn(areas: readonly Area[], columns: number, rows: number): ReadonlySet<number> {
  const squares = new Set<number>();
  for (const [west, south, east, north] of areas) {
    for (let row = Math.max(Math.floor(south / SQUARE), 0); row < Math.min(north / SQUARE, rows); row += 1) {
      for (let column = Math.max(Math.floor(west / SQUARE), 0); column < Math.min(east / SQUARE, columns); column += 1) squares.add(row * columns + column);
    }
  }
  return squares;
}

/** Records a frame and hands it to the device as a whole, unless the canvas shows the same already. It knows the last one, so it serves one size of the canvas only. */
export function createRecorder(device: Device) {
  let [numbers, before] = [createList(device.alignment / BYTES), createList(device.alignment / BYTES)];
  let [streams, streamsBefore] = [createList(), createList()];
  let last: readonly RecordedPass[] = [];
  /** Whether all of the last frame could be drawn, and nothing was left out for a pipeline that was not ready. */
  let complete = false;
  /** The squares in which something moved over what rests, in the last frame. */
  let moved: ReadonlySet<number> = new Set();

  const alike = (length: number, from: number, earlier: number) => {
    const [now, then] = [numbers.all, before.all];
    for (let index = 0; index < length; index += 1) if (now[from + index] !== then[earlier + index]) return false;
    return true;
  };
  /** Whether draws paint the same as earlier ones in the same view, but for what they bring for their meshes. */
  const repeat = (draws: readonly RecordedDraw[], earlier: readonly RecordedDraw[]) => draws.length === earlier.length && draws.every((draw, index) => {
    const { pipeline, mesh, count, stream, textures, numbers: from } = earlier[index];
    return draw.pipeline === pipeline && draw.mesh === mesh && draw.count === count && draw.stream?.length === stream?.length
      && draw.textures.every((texture, place) => texture === textures[place]) && alike(PLACES[pipeline].length, draw.numbers, from);
  });
  const sameStreams = () => {
    const [now, then] = [streams.filled, streamsBefore.filled];
    return now.length === then.length && now.every((value, index) => value === then[index]);
  };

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

  /** `within` says where on the canvas something moves over what rests. */
  return (frame: Values<typeof FRAME>, within: readonly Area[], paint: (pass: Pass) => void) => {
    [numbers, before] = [before, numbers];
    [streams, streamsBefore] = [streamsBefore, streams];
    numbers.empty();
    streams.empty();
    put(FRAME_PLACES, frame);
    const [across, up] = frame.pixels;
    const columns = Math.ceil(across / SQUARE);
    const moving = squaresIn(within, columns, Math.ceil(up / SQUARE));
    const areas = [...new Set([...moved, ...moving])].flatMap((square) => {
      const [west, south] = [(square % columns) * SQUARE, Math.floor(square / columns) * SQUARE];
      return [west / across, south / up, Math.min((west + SQUARE) / across, 1), Math.min((south + SQUARE) / up, 1)];
    });
    // Making room may replace the list, so it comes first.
    const areasFrom = streams.room(areas.length);
    streams.all.set(areas, areasFrom);
    moved = moving;
    const sameView = last.length > 0 && FRAME_PLACES.places.every(({ name, from, length }) => name === 'time' || alike(length, from, from));
    let steady = sameView;
    const passes: RecordedPass[] = [];
    const record = (within: (draw: Draw) => void) => {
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
      return draws;
    };
    paint((on, { rests: still, moves: over }) => {
      const [rests, moves] = [still ? record(still) : [], record(over)];
      const resting = still !== undefined && sameView && rests.every(({ stream }) => !stream) && repeat(rests, last[passes.length].rests);
      if (still && !resting) steady = false;
      passes.push({ on, rests, moves, resting });
    });
    // Where nothing moves by itself, time does not go by either.
    const shown = complete && steady && alike(FRAME_PLACES.length, 0, 0) && passes.every(({ moves }, index) => repeat(moves, last[index].moves)) && sameStreams();
    last = passes;
    if (shown) return;
    complete = device.ready(...passes.flatMap(({ rests, moves }) => [...rests, ...moves]).map(({ pipeline }) => pipeline));
    device.submit({ numbers: numbers.filled, streams: streams.filled, areas: areas.length / 4, steady, passes });
  };
}
