import { chance, clamp, mix, smooth } from '@daoyuan/world-map/ui/tooling';

/**
 * The stone and the pot as plain solid bodies, seen as the map is seen: obliquely from above and without perspective. They turn in space,
 * which no drawing by hand gets right eight times in a row. A painter works over them, so they only need the right shape and light.
 */
type Vector = readonly [x: number, y: number, z: number];
/** How far a spot is from the surface, below 0 inside, what is there, and what grows on that and covers how much of it. */
type Solid = (spot: Vector) => readonly [distance: number, stuff: Stuff, over?: Stuff, share?: number];
type Stuff = 'stone' | 'moss' | 'damp' | 'soil' | 'iron' | 'inside' | 'rust';

const length = (...parts: readonly number[]) => Math.hypot(...parts);
const REACH = 3.05;
/** Noise that goes on without a seam, from -1 to 1. */
function lumps([x, y, z]: Vector, size: number, key: number) {
  const [a, b, c] = [x / size, y / size, z / size];
  const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)];
  const [u, v, w] = [smooth(a - i), smooth(b - j), smooth(c - k)];
  const at = (p: number, q: number, r: number) => chance(key, i + p, j + q, k + r) * 2 - 1;
  const row = (q: number, r: number) => mix(at(0, q, r), at(1, q, r), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** A flat river stone, thicker on one side, worn round but with a few edges left. Up is z. Moss grows on its back, its belly is damp and some of the soil sticks to it. */
const slab: Solid = (spot) => {
  const [x, y, z] = spot;
  const reach = 1 + .055 * Math.sin(3 * Math.atan2(y, x) + .8) + .04 * Math.sin(5 * Math.atan2(y, x) + 2.3);
  const flat = length(x / 2.6 / reach, y / 2.35 / reach);
  const thick = .6 + .1 * x / 2.6;
  // A lens with a flat top: two caps that meet in a rim.
  const body = (flat - 1) * 2.3;
  const high = Math.abs(z - .03 * lumps(spot, .9, 3)) - thick * Math.sqrt(Math.max(0, 1 - Math.min(1, flat) ** 7));
  const distance = Math.max(body, high) * .62 + .035 * lumps(spot, .7, 5) + .014 * lumps(spot, .26, 7);
  const patch = lumps(spot, 1.1, 11) + .5 * lumps(spot, .4, 13) + .3 * lumps(spot, .13, 17);
  if (z < -.2 - .16 * patch) return [distance, 'damp', 'soil', smooth((patch + .45 - .5 * flat ** 3) / .3)];
  return [distance, 'stone', 'moss', smooth((patch + .5 * flat ** 2 - .42) / .5) * smooth((z + .02) / .12)];
};

/** An iron pot with a round bottom and two ears. Its mouth is down at z = 0 and its bottom up. */
const [WIDE, HIGH, WALL] = [1.42, 1.2, .09];
const pot: Solid = (spot) => {
  const [x, y, z] = spot;
  const out = (length(x / WIDE, y / WIDE, z / HIGH) - 1) * HIGH * .9;
  const shell = Math.max(Math.abs(out + WALL / 2) - WALL / 2, -z);
  const lip = length(length(x, y) - WIDE, z - .06) - .1;
  // The ears stand off the rim, each a ring of its own.
  const ear = length(length(Math.abs(x) - WIDE - .06, z - .28) - .2, y) - .07;
  const all = Math.min(shell, lip, ear);
  if (out < -WALL * .7 && all === shell) return [all * .85, 'inside'];
  return [all * .85, 'iron', 'rust', .8 * smooth((lumps(spot, .7, 21) + .4 * lumps(spot, .22, 23) - .36) / .4)];
};
export const SOLIDS = { slab, pot } as const;

/** Colours from the shade over the open face to where the light falls, taken from the bank. */
const TONES: Readonly<Record<Stuff, readonly (readonly [number, number, number])[]>> = {
  stone: [[26, 48, 53], [66, 92, 90], [118, 136, 121], [184, 191, 163]],
  damp: [[17, 33, 37], [42, 62, 62], [76, 93, 85], [112, 124, 107]],
  moss: [[34, 58, 50], [80, 106, 64], [130, 152, 80], [174, 186, 110]],
  soil: [[20, 21, 19], [48, 43, 35], [82, 70, 54], [112, 97, 74]],
  iron: [[13, 17, 21], [36, 43, 48], [74, 83, 86], [134, 142, 138]],
  inside: [[8, 10, 12], [17, 20, 22], [28, 32, 33], [40, 44, 43]],
  rust: [[24, 18, 17], [62, 42, 33], [106, 70, 48], [150, 106, 74]],
};

/** How the body lies: turned about the axis up, then tipped towards us, then rolled in the picture, in radians. */
export type Turned = Readonly<{ spin?: number; tip?: number; roll?: number }>;
/** The bough over the shore takes some of the light away, more of it towards the right. */
const dusk = (x: number, y: number) => .3 * smooth((x + .3 * y + 1.4) / 4.4);
const turned = (angle: number, a: number, b: number): readonly [number, number] => [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)];

/**
 * Draws a body with so many pixels to a map unit. The spot of it that lies in the origin comes to `at`. The map looks down at half a right angle and
 * draws all heights in full, so a circle on the ground is half as high as it is wide. It can be laid down `larger` than it was worked out.
 */
export function drawSolid(brush: OffscreenCanvasRenderingContext2D, solid: Solid, [left, top, wide, high]: readonly [number, number, number, number], at: readonly [number, number], scale: number, { spin = 0, tip = 0, roll = 0 }: Turned = {}, larger = 1) {
  const picture = brush.createImageData(wide, high);
  /** From the picture back into the body. */
  const own = (x: number, y: number, z: number): Vector => {
    // Undo the roll about the line of sight, then the tip about the line across, then the spin.
    [x, z] = turned(-roll, x, z);
    [y, z] = turned(-tip, y, z);
    [x, y] = turned(-spin, x, y);
    return [x, y, z];
  };
  const near = (x: number, y: number, z: number) => solid(own(x, y, z));
  // The line of sight: a spot farther back lies higher in the picture by half of that, and one higher up by all of it.
  const [down, back] = [1 / Math.hypot(1, .5), .5 / Math.hypot(1, .5)];
  for (let v = 0; v < high; v += 1) for (let u = 0; u < wide; u += 1) {
    const [px, py] = [(u + .5 - at[0]) / scale, (at[1] - v - .5) / scale];
    // Nothing of either reaches farther from the origin than this, so most of the picture needs no search.
    const middle = py * back;
    const through = REACH ** 2 - px ** 2 - py ** 2 + middle ** 2;
    if (through <= 0) continue;
    let far = middle - Math.sqrt(through);
    const ends = middle + Math.sqrt(through);
    let hit: ReturnType<Solid> | undefined;
    let nearest = 9;
    const on = (t: number): Vector => [px, t * down, py - t * back];
    for (let step = 0; step < 90 && far < ends; step += 1) {
      const one = near(...on(far));
      nearest = Math.min(nearest, one[0]);
      if (one[0] < .004) { hit = one; break; }
      far += Math.max(.01, one[0]);
    }
    const index = (v * wide + u) * 4;
    const cover = hit ? 1 : clamp(1 - nearest * scale * 1.2);
    if (cover <= 0) continue;
    const [x, y, z] = on(far);
    const e = .03;
    const slope = [near(x + e, y, z)[0] - near(x - e, y, z)[0], near(x, y + e, z)[0] - near(x, y - e, z)[0], near(x, y, z + e)[0] - near(x, y, z - e)[0]];
    const long = length(...slope) || 1;
    const [nx, ny, nz] = slope.map((part) => part / long);
    // Late light from the upper left and before us, and the open sky.
    const sun = clamp(-.5 * nx - .34 * ny + .79 * nz);
    const tone = clamp((.12 + .74 * sun + .16 * (nz * .5 + .5)) * (1 - dusk(x, z)) + .05 * lumps([x, y, z], .16, 31)) * 3;
    const [, stuff, over = stuff, share = 0] = hit ?? near(x, y, z);
    const first = Math.min(2, Math.floor(tone));
    const inked = (of: Stuff, c: number) => mix(TONES[of][first][c], TONES[of][first + 1][c], smooth(tone - first));
    for (let c = 0; c < 3; c += 1) picture.data[index + c] = mix(inked(stuff, c), inked(over, c), share);
    picture.data[index + 3] = 255 * cover;
  }
  const cell = new OffscreenCanvas(wide, high);
  cell.getContext('2d')!.putImageData(picture, 0, 0);
  brush.imageSmoothingQuality = 'high';
  brush.drawImage(cell, left, top, wide * larger, high * larger);
}
