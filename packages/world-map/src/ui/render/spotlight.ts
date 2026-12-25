import type { Point } from '@daoyuan/world-map/atlas';
import { depthIn, markOf, precinctOf } from '../art/sites';
import type { Device, Mesh, Pixels, Texture } from './device';
import { squareOf, type Frame } from './look';
import type { Draw } from './recorder';

/** Pixels along a side of the picture that says where the light on a place falls. */
const SIDE = 96;
/** How far the light fades to either side of the line around a place, as a share of the place's size. */
const SOFT = 0.42;
/** Seconds in which the light comes, and in which it goes. */
const [COMES, GOES] = [0.6, 0.9];

/** The light on what a closed line holds: the square it falls in, by its north-west corner and its width, and from 0 to 255 how much of it falls where. The line itself lies halfway. */
export function lightOn(line: readonly Point[]): Readonly<{ west: number; north: number; units: number; pixels: Pixels }> {
  const [xs, ys] = [line.map(([x]) => x), line.map(([, y]) => y)];
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const beyond = Math.sqrt((right - left) * (high - low)) * SOFT;
  const units = Math.max(right - left, high - low) + 2 * beyond;
  const [west, north, step] = [(left + right - units) / 2, (low + high + units) / 2, units / SIDE];
  const depths = Float32Array.from({ length: SIDE * SIDE }, (_, pixel) => depthIn(line, [west + ((pixel % SIDE) + 0.5) * step, north - (Math.floor(pixel / SIDE) + 0.5) * step]));
  // A slim place is lit as fully in its middle as a wide one.
  const soft = Math.min(beyond, Math.max(...depths));
  const data = Uint8Array.from({ length: depths.length * 4 }, (_, index) => Math.round(255 * Math.min(1, Math.max(0, 0.5 + depths[index >> 2] / soft / 2))));
  return { west, north, units, pixels: { width: SIDE, height: SIDE, data } };
}

export type Spotlight = Readonly<{
  /** Lets light fall on the place the reader points at. It comes and goes slowly, so on the way from one place to the next both are lit. */
  paint(draw: Draw, frame: Frame): void;
  /** How far the light on a place has come, from 0 to 1. */
  on(id: string): number;
}>;

export function createSpotlight(device: Device, square: Mesh, textures: Readonly<{ grainMap: Texture; scene: Texture }>, still: boolean): Spotlight {
  const lights = new Map<string, Omit<ReturnType<typeof lightOn>, 'pixels'> & Readonly<{ picture: Texture }>>();
  const lightOf = (id: string, line: readonly Point[]) => {
    let light = lights.get(id);
    if (!light) {
      const { pixels, ...place } = lightOn(line);
      light = { ...place, picture: device.texture(pixels) };
      lights.set(id, light);
    }
    return light;
  };
  const come = new Map<string, number>();

  return {
    paint(draw, { look, clock, seconds, pointed }) {
      if (pointed !== null && !come.has(pointed)) come.set(pointed, 0);
      for (const [id, before] of come) {
        const wanted = id === pointed;
        const now = still ? Number(wanted) : Math.min(1, before + (wanted ? seconds / COMES : -seconds / GOES));
        if (now <= 0 && !wanted) {
          come.delete(id);
          continue;
        }
        come.set(id, now);
        const { line, at: [east, north], unit } = precinctOf(id, clock, look.view.scale);
        const light = lightOf(id, line);
        const [west, top, units] = [east + light.west * unit, north + light.north * unit, light.units * unit];
        const [x, y] = markOf(id, clock) ?? [west + units / 2, top - units / 2];
        draw({
          pipeline: 'spotlight', mesh: square, textures: { ...textures, picture: light.picture },
          numbers: { area: squareOf(look, west, top, units), mark: [(x - west) / units, (top - y) / units], come: now },
        });
      }
    },
    on: (id) => come.get(id) ?? 0,
  };
}
