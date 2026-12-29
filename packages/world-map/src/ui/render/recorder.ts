import { clamp } from '../math';
import type { Device, Mesh, RecordedDraw, RecordedPass, Recording, Shares, Texture } from './device';
import { FRAME_PLACES, lengthOf, PIPELINES, PLACES, type FRAME, type Numbers, type Pipeline, type Places, type Reads, type TargetName, type Values } from './pipelines';

export type DrawCall<Name extends Pipeline> = Readonly<{
  pipeline: Name;
  mesh: Mesh;
  /** The numbers the mesh was made without. */
  stream?: Float32Array;
  count?: number;
  numbers: Numbers<Name>;
  textures: Readonly<Record<Reads<Name>, Texture>>;
}>;
/** Draws a mesh, or nothing while its pipeline is not ready. */
export type Draw = <Name extends Pipeline>(call: DrawCall<Name>) => void;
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
/** Pixels along a side of the squares that make up the whole canvas: what lies hidden is left out square by square. */
const COARSE = 256;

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
    /** Gives back the room from there on. */
    cut(from: number) { end = from; },
    get all() { return list; },
    get filled() { return list.subarray(0, end); },
  };
}

/** Marks the squares that some areas touch, row by row from the south-west. */
function mark(squares: Uint8Array, areas: readonly Area[], columns: number) {
  squares.fill(0);
  for (const [west, south, east, north] of areas) {
    // An end before the first square would count from the last one.
    const [from, to] = [clamp(Math.floor(west / SQUARE), 0, columns), clamp(Math.ceil(east / SQUARE), 0, columns)];
    for (let row = Math.max(Math.floor(south / SQUARE), 0); row < Math.min(north / SQUARE, squares.length / columns); row += 1) {
      squares.fill(1, row * columns + from, row * columns + to);
    }
  }
}

const AREA = lengthOf('area');
/** Writes a square of the canvas, counted row by row from the south-west, as a row of `area`. */
function putArea(list: Float32Array, at: number, square: number, side: number, across: number, up: number) {
  const columns = Math.ceil(across / side);
  const [west, south] = [(square % columns) * side, Math.floor(square / columns) * side];
  list[at] = west / across;
  list[at + 1] = south / up;
  list[at + 2] = Math.min((west + side) / across, 1);
  list[at + 3] = Math.min((south + side) / up, 1);
}
/** The areas that make up the whole canvas. */
function wholeOf(across: number, up: number): Float32Array {
  const list = new Float32Array(Math.ceil(across / COARSE) * Math.ceil(up / COARSE) * AREA);
  for (let at = 0; at < list.length; at += AREA) putArea(list, at, at / AREA, COARSE, across, up);
  return list;
}

/** What leaves an area of a target bare, for each on which something rests. */
const BARE: Partial<Record<TargetName, Pipeline>> = { ground: 'bareGround', maps: 'bareMaps', fronts: 'bareFronts' };

/** Records a frame and hands it to the device as a whole, unless the canvas shows the same already. It knows the last one, so it serves one size of the canvas and one pace only. `rectangle` is the unit square, drawn once for each area. */
export function createRecorder(device: Device, rectangle: Mesh, pace: keyof Shares) {
  let [numbers, before] = [createList(device.alignment / BYTES), createList(device.alignment / BYTES)];
  let [streams, streamsBefore] = [createList(), createList()];
  let last: readonly Pick<RecordedPass, 'on' | 'rests' | 'moves'>[] = [];
  /** What was recorded on a target in the last frame. One that was left out of that is painted anew as a whole. */
  const lastOn = (target: TargetName) => last.find(({ on }) => on === target);
  let seenLast: Recording['seen'] = [1, 1];
  /** Whether all of the last frame could be drawn, and nothing was left out for a pipeline that was not ready. */
  let complete = false;
  /** The squares in which something moves over what rests, in this frame and in the last. */
  let [moving, moved] = [new Uint8Array(), new Uint8Array()];
  /** The areas that make up the whole canvas. */
  let everywhere: Float32Array | undefined;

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

  function put({ places, length }: Places, values: Readonly<Record<string, number | readonly number[] | Float32Array>>) {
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

  /** `within` is where on the canvas something moves over what rests. */
  return (frame: Values<typeof FRAME>, { seen, watched }: Pick<Recording, 'seen' | 'watched'>, within: readonly Area[], paint: (pass: Pass) => void) => {
    [numbers, before] = [before, numbers];
    [streams, streamsBefore] = [streamsBefore, streams];
    numbers.empty();
    streams.empty();
    put(FRAME_PLACES, frame);
    const [across, up] = frame.pixels;
    const columns = Math.ceil(across / SQUARE);
    everywhere ??= wholeOf(across, up);
    if (moving.length === 0) [moving, moved] = [new Uint8Array(columns * Math.ceil(up / SQUARE)), new Uint8Array(columns * Math.ceil(up / SQUARE))];
    mark(moving, within, columns);
    // Making room may replace the list, so the list is taken up after it.
    let end = streams.room(moving.length * AREA + everywhere.length);
    for (let square = 0; square < moving.length; square += 1) {
      if (!moving[square] && !moved[square]) continue;
      putArea(streams.all, end, square, SQUARE, across, up);
      end += AREA;
    }
    /** The areas that what rests is drawn through: the squares, or the whole canvas, which stands behind them in the list. */
    const [squares, whole] = [{ from: 0, length: end }, { from: end, length: everywhere.length }];
    streams.all.set(everywhere, end);
    streams.cut(end + everywhere.length);
    [moving, moved] = [moved, moving];
    const sameView = last.length > 0 && seen[0] === seenLast[0] && seen[1] === seenLast[1] && FRAME_PLACES.places.every(({ name, from, length }) => name === 'time' || alike(length, from, from));
    seenLast = seen;
    let steady = sameView;
    const passes: RecordedPass[] = [];
    const recorded: (typeof last)[number][] = [];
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
      const earlier = lastOn(on);
      const resting = still !== undefined && sameView && earlier !== undefined && repeat(rests, earlier.rests);
      if (still && !resting) steady = false;
      recorded.push({ on, rests, moves });
      const bare = resting ? BARE[on] : undefined;
      passes.push({ on, moves, resting, rests: bare ? [{ pipeline: bare, mesh: rectangle, textures: [], numbers: 0 }, ...rests] : rests, through: resting ? squares : whole });
    });
    // Where nothing moves by itself, time does not go by either.
    const shown = complete && steady && alike(FRAME_PLACES.length, 0, 0) && recorded.length === last.length && recorded.every(({ on, moves }) => { const earlier = lastOn(on); return earlier && repeat(moves, earlier.moves); }) && sameStreams();
    last = recorded;
    if (shown) return;
    complete = passes.every(({ rests, moves }) => [rests, moves].every((draws) => draws.every(({ pipeline }) => device.ready(pipeline))));
    device.submit({ numbers: numbers.filled, streams: streams.filled, areas: squares.length / AREA, pace, seen, steady, watched, passes });
  };
}
