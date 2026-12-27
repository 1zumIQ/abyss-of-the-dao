import type { Outline } from '../art/ground';
import { depthIn, markOf, PAINTED, precinctOf } from '../art/sites';
import { clamp } from '../math';
import { atOnce, type Device, type Mesh, type Pixels, type Texture } from './device';
import { rectangleOf, type Frame } from './look';
import type { Draw } from './recorder';

/** Pixels along a side of the picture that says where the light on a place falls. */
const SIDE = 96;
/** How far the light fades to either side of the line around a place, as a share of the place's size. */
const SOFT = 0.42;
/** Rows of that picture that are worked out in one step. */
const ROWS_A_STEP = 8;
/** Seconds in which the light comes, and in which it goes. */
const [COMES, GOES] = [0.6, 0.9];

/** The light on what a closed line holds: the square it falls in, by its north-west corner and its width, and from 0 to 255 how much of it falls where. The line itself lies halfway. It is worked out step by step. */
export function* lightOn({ line, bounds }: Outline): Generator<undefined, Readonly<{ west: number; north: number; units: number; pixels: Pixels }>, undefined> {
  const [left, low, right, high] = bounds;
  const beyond = Math.sqrt((right - left) * (high - low)) * SOFT;
  const units = Math.max(right - left, high - low) + 2 * beyond;
  const [west, north, step] = [(left + right - units) / 2, (low + high + units) / 2, units / SIDE];
  const depths = new Float32Array(SIDE * SIDE);
  let deepest = -Infinity;
  for (const pixel of depths.keys()) {
    if (pixel > 0 && pixel % (SIDE * ROWS_A_STEP) === 0) yield;
    depths[pixel] = depthIn(line, [west + ((pixel % SIDE) + 0.5) * step, north - (Math.floor(pixel / SIDE) + 0.5) * step]);
    deepest = Math.max(deepest, depths[pixel]);
  }
  // A slim place is lit as fully in its middle as a wide one.
  const soft = Math.min(beyond, deepest);
  const data = Uint8Array.from(depths, (depth) => Math.round(255 * clamp(0.5 + depth / soft / 2)));
  return { west, north, units, pixels: { width: SIDE, height: SIDE, data } };
}

type Light = ReturnType<typeof lightOn> extends Generator<undefined, infer Made> ? Made : never;

export type Spotlight = Readonly<{
  /** Works the lights of all places out, step by step, the one that a reader waits for first. A light falls once it is worked out. */
  prepare(): Generator<undefined, void, undefined>;
  /** Lets light fall on the place the reader points at. It comes and goes slowly, so on the way from one place to the next both are lit. */
  paint(draw: Draw, frame: Pick<Frame, 'look' | 'clock' | 'seconds' | 'pointed'>): void;
  /** How far the light on a place has come, from 0 to 1. */
  on(id: string): number;
}>;

export function createSpotlight(device: Device, square: Mesh, textures: Readonly<{ grainMap: Texture; scene: Texture }>, still: boolean): Spotlight {
  const lights = new Map<string, Omit<Light, 'pixels'> & Readonly<{ picture: Texture }>>();
  const come = new Map<string, number>();

  return {
    *prepare() {
      for (let left = PAINTED; left.length > 0; left = left.filter((id) => !lights.has(id))) {
        const id = left.find((each) => come.has(each)) ?? left[0];
        const { pixels, ...place } = yield* lightOn(precinctOf(id, 0, 1));
        lights.set(id, { ...place, picture: atOnce(device.texture(pixels, 'grey')) });
        yield;
      }
    },
    paint(draw, { look, clock, seconds, pointed }) {
      if (pointed !== null && !come.has(pointed)) come.set(pointed, 0);
      for (const [id, before] of come) {
        const light = lights.get(id);
        if (!light) {
          if (id !== pointed) come.delete(id);
          continue;
        }
        const wanted = id === pointed;
        const now = still ? Number(wanted) : Math.min(1, before + (wanted ? seconds / COMES : -seconds / GOES));
        if (now <= 0 && !wanted) {
          come.delete(id);
          continue;
        }
        come.set(id, now);
        const { at: [east, north], unit } = precinctOf(id, clock, look.view.scale);
        const [west, top, units] = [east + light.west * unit, north + light.north * unit, light.units * unit];
        const [x, y] = markOf(id, clock) ?? [west + units / 2, top - units / 2];
        draw({
          pipeline: 'spotlight', mesh: square, textures: { ...textures, picture: light.picture },
          numbers: { area: rectangleOf(look, west, top, units), mark: [(x - west) / units, (top - y) / units], come: now },
        });
      }
    },
    on: (id) => come.get(id) ?? 0,
  };
}
