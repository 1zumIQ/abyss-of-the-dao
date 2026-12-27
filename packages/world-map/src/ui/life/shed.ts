import type { Extent } from '@daoyuan/world-map/atlas';
import { bank, IN_WATER, ON_STONE, pool, SHED } from '../art/shed';
import { clamp, mix, sample, smooth } from '../math';

const BITE = 2.68;
const CLEAR = 4.98;
const DEEP = 6.05;
const SURFACE = 9.48;
const SUNK = 13.47;
const END = 14.68;
const LEAVES = 1.55;
const NEAR = bank(656, 450);
const FAR = pool(739, 433);

/** A moment on the lip of the spring, then the island and the whole lower pool. Keep both ends of the skin in view on a phone. */
export const SHED_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1.16, leaves: LEAVES,
    view(since: number, aspect: number) {
      const wide = smooth((aspect - .63) / .95);
      const up = smooth((since - CLEAR + .55) / 2.68);
      const around = smooth((since - SURFACE + .78) / 2.89);
      const x = mix(NEAR[0], FAR[0], up);
      const y = mix(NEAR[1], FAR[1], up);
      const w = mix(mix(14, 26, wide), mix(36, 54, wide) + mix(17, 42, wide) * around, up);
      const h = mix(16.8, 33 + 21 * around, up);
      const bounds: Extent = [x - w, y - h, x + w, y + h];
      return { bounds, behind: SHED.place };
    },
  },
} as const;

/** Seconds, distance to the scrap, height of the lip, angle of the snout and opening of the jaw. */
const REACH = [
  [0, -320, 0, -.22, 0], [.55, -292, 8, -.38, 0], [.98, -212, 42, -.22, 0],
  [1.33, -179, 55, -.08, 0], [1.54, -173, 52, .09, 0], [1.92, -101, 66, .04, 0],
  [2.17, -86, 58, .16, 0], [2.35, -67, 54, .3, .12], [2.56, -14, 14, .32, .32],
  [BITE, 0, 0, .22, .06], [2.8, 0, 2, .2, .065], [3.08, -26, 48, -.09, .065],
  [3.4, -106, 32, .02, .065], [3.55, -119, 27, .14, .065], [3.9, -211, 51, -.03, .065],
  [4.24, -308, 12, -.18, .065], [CLEAR, -790, 0, -.15, .065],
];

/** The scrap comes back in its resting pose as the camera leaves the water. */
export function snakeAt(since: number) {
  const light = since < CLEAR ? 1 : smooth((since - END + LEAVES) / (LEAVES - .15));
  if (!light) return undefined;
  const t = since < CLEAR ? Math.max(0, since) : 0;
  const [, reach, lift, pitch, gape] = sample(REACH, t);
  const [, x, y] = sample(ON_STONE, Math.max(ON_STONE[0][0], reach));
  const tongue = smooth((t - 1.46) / .09) * smooth((1.85 - t) / .12);
  return { x, y: y - lift, lift, pitch, gape, tongue, light, tug: t >= BITE ? -reach : 0, pinch: smooth((t - BITE + .09) / .09) };
}
export type Snake = NonNullable<ReturnType<typeof snakeAt>>;

/** A wet end drags on the stones, then flicks over the lip. The other end rises with the mouth. */
export function scrapAt(s: number, { tug, lift, pinch }: Snake) {
  const slack = 56 * smooth(tug / 110) * smooth((256 - tug) / 170);
  const along = s * ON_STONE[ON_STONE.length - 1][0] - tug + s * s * slack;
  const [, x, y, width] = sample(ON_STONE, Math.max(ON_STONE[0][0], along));
  const held = pinch * Math.exp(-s * 9);
  const flick = s ** 3 * smooth((tug - 95) / 62) * smooth((255 - tug) / 72);
  const height = held * lift + flick * 31;
  return { x, y: y - height, width: width * (1 - held * .84), height };
}

/** Light reaches the high folds first. The ends are still below the surface as the first fold breaks it. */
export function castAt(s: number, since: number) {
  const [, x, y, u, v] = sample(IN_WATER, s * IN_WATER[IN_WATER.length - 1][0]);
  const late = .12 + .79 * s ** 3 + .18 * Math.cos(17 * s) + .17 * Math.sin(27 * s);
  const rise = smooth((since - DEEP - late) / (SURFACE - DEEP));
  const high = rise * smooth((SUNK - since - late * .57) / 1.85);
  const drift = since - SURFACE;
  const dx = drift * 5 + 7 * Math.sin(s * 12 + drift * .82);
  const dy = (1 - high) * 134 + 4 * Math.sin(s * 21 - drift * 1.53);
  const turn = .15 * (1 - high) + .085 * Math.sin(s * 32 + drift);
  return { x: mix(x, u, turn) + dx, y: mix(y, v, turn) + dy, u: u + dx, v: v + dy, high };
}

/** The little wrinkle dies at the lip. Hold the pool still until the cast breaks through. */
export function springAt(since: number) {
  const drop = 3.66;
  const quiet = drop + 1.65;
  if (since < drop) return undefined;
  if (since < quiet) return { bounds: SHED.shallows, age: (since - drop) / (quiet - drop), calm: 0 };
  const age = Math.max(0, since - SURFACE) / 3.35;
  return age < 1 ? { bounds: SHED.water, age, calm: smooth((since - quiet) / 1.23) } : undefined;
}

export const afloat = (since: number) => since > DEEP && since < SUNK;
export const grassAt = (t: number) => Math.sin(14 * t) * (clamp(1 - Math.abs(t - .93) * 2) + clamp(1 - Math.abs(t - 4.25) * 1.3));
