import type { Point } from '@daoyuan/world-map/atlas';
import { FLOATING, VALLEY } from '../art/explosion';
import { RISE, TILT } from '../art/kun';
import { depthIn } from '../art/sites';
import { heightBy, STRETCHES } from '../life/explosion-land';
import { clamp, mix, smooth } from '../math';
import type { Pixels } from './device';

/** Pixels of the relief across the picture of the valley, and the highest that it can tell, in 亿里. */
const [WIDE, HIGHEST] = [352, 160];
/** The least that is told of the shadow on the ground, of 255. Below that something floats there. */
const LEAST = 6;
/** How high the light stands as the blast begins and once the crown has climbed, for which the shadows of the hills are known. */
const LAMPS = [34, 104] as const;
const [west, south, east, north] = VALLEY;
const step = (east - west) / WIDE;
const HIGH = Math.round((north - south) / step);
/** Steps of the ground to the north, from the nearest that can be seen to the farthest. */
const [NEAR, DEEP, ROWS] = [south / TILT - 20, 1.6, Math.ceil((north / TILT - south / TILT + 20) / 1.6)];

/** The ground as it lies. */
function* landOf(): Generator<undefined, Float32Array> {
  const land = new Float32Array(WIDE * ROWS);
  for (const [index, stretch] of STRETCHES.entries()) {
    const { from: [x0, n0], to: [x1, n1], reach } = stretch;
    for (let row = Math.max(0, Math.floor((Math.min(n0, n1) - reach - NEAR) / DEEP)); row < Math.min(ROWS, (Math.max(n0, n1) + reach - NEAR) / DEEP); row++) {
      for (let column = Math.max(0, Math.floor((x0 - reach - west) / step)); column < Math.min(WIDE, (x1 + reach - west) / step); column++) {
        const at = row * WIDE + column;
        land[at] = Math.max(land[at], heightBy(stretch, west + (column + .5) * step, NEAR + row * DEEP));
      }
    }
    if (index % 6 === 5) yield;
  }
  return land;
}

/** Pixels around each over which light and shade go over into each other. The crests were traced as straight stretches, and trees stand over them: no light may end in a line there. */
const SOFT = 5;
function* softened(data: Uint8Array): Generator<undefined, void> {
  for (const [stride, lines, length] of [[WIDE * 4, WIDE, HIGH], [4, HIGH, WIDE]] as const) {
    for (let line = 0; line < lines; line++) {
      const first = stride === 4 ? line * WIDE * 4 : line * 4;
      for (const channel of [1, 2, 3]) {
        const own = Array.from({ length }, (_, index) => data[first + index * stride + channel]);
        let sum = 0;
        for (let index = -SOFT; index <= SOFT; index++) sum += own[clampTo(index, length)];
        for (let index = 0; index < length; index++) {
          data[first + index * stride + channel] = sum / (2 * SOFT + 1);
          sum += own[clampTo(index + SOFT + 1, length)] - own[clampTo(index - SOFT, length)];
        }
      }
      if (line % 24 === 23) yield;
    }
  }
}
const clampTo = (index: number, length: number) => Math.max(0, Math.min(length - 1, index));

/**
 * What the paint shows at each spot of the valley, for the light and the wave that run over it: in red how high that lies over the ground, in green how squarely it faces the blast, where the middle is level ground, and in blue and alpha how
 * far a hill keeps the light from it, while that is still low and once it stands high. A shallow relief, for all that is fine is told by the paint.
 */
export function* relief(): Generator<undefined, Pixels> {
  const land = yield* landOf();
  const at = (x: number, n: number) => {
    const [column, row] = [Math.round((x - west) / step - .5), Math.round((n - NEAR) / DEEP)];
    return column < 0 || row < 0 || column >= WIDE || row >= ROWS ? 0 : land[row * WIDE + column];
  };
  /** How deep a spot lies in the shadow of what stands between it and the light. */
  const shaded = (x: number, n: number, high: number, lamp: number) => {
    let deep = 0;
    for (let part = 1; part <= 22; part++) {
      const share = part / 23;
      deep = Math.max(deep, at(x * (1 - share), n * (1 - share)) - mix(high, lamp, share));
    }
    return smooth(deep / 7);
  };
  const data = new Uint8Array(WIDE * HIGH * 4);
  const tell = (column: number, line: number, high: number, x: number, n: number) => {
    const spot = ((HIGH - 1 - line) * WIDE + column) * 4;
    const slope: Point = [(at(x + 4, n) - at(x - 4, n)) / 8, (at(x, n + 5) - at(x, n - 5)) / 10];
    const to = [-x, -n, 78 - high];
    const [long, steep] = [Math.hypot(...to), Math.hypot(slope[0], slope[1], 1)];
    const level = Math.max(to[2] / long, .2);
    const faces = (-slope[0] * to[0] - slope[1] * to[1] + to[2]) / long / steep;
    data[spot] = 255 * clamp(high / HIGHEST);
    data[spot + 1] = 255 * clamp(faces / level * .5);
    // The least of both says that it is ground at all.
    for (const [index, lamp] of LAMPS.entries()) data[spot + 2 + index] = Math.max(LEAST, 255 * shaded(x, n, high + 1, lamp));
  };
  for (let column = 0; column < WIDE; column++) {
    const x = west + (column + .5) * step;
    // From the nearest ground on: whatever rises above all before it is seen.
    let seen = 0;
    for (let row = 0; row < ROWS && seen < HIGH; row++) {
      const n = NEAR + row * DEEP;
      const high = land[row * WIDE + column];
      const top = Math.min(HIGH, (n * TILT + high * RISE - south) / step);
      for (; seen < top; seen++) tell(column, seen, high, x, n);
    }
    for (; seen < HIGH; seen++) tell(column, seen, 0, x, north / TILT);
    if (column % 12 === 11) yield;
  }
  yield* softened(data);
  // What floats has its light from in front, and the wave runs along behind it.
  for (const line of FLOATING) {
    for (let at = 0; at < WIDE * HIGH; at++) if (depthIn(line, [west + (at % WIDE + .5) * step, north - (Math.floor(at / WIDE) + .5) * step]) > 0) data.set([0, 140, 0, 0], at * 4);
    yield;
  }
  return { width: WIDE, height: HIGH, data };
}
/** The numbers by which the shaders read it. */
export const RELIEF = { wide: east - west, high: north - south, west, north, highest: HIGHEST, least: LEAST / 255, low: LAMPS[0], up: LAMPS[1] } as const;
