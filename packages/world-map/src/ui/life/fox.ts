import type { Extent } from '@daoyuan/world-map/atlas';
import { FOX, foxSpot } from '../art/fox';
import { overlap, under } from '../art/ground';
import { arch, clamp, mix, smooth } from '../math';
import type { Press } from './interaction';

/** The cub can wait for another tap while the terrace is still in sight. */
export const foxIn = (ground: Extent, scale: number) => overlap(ground, FOX.body) ? smooth((scale - 1.7) / 1.5) : 0;

/** One shot, with two places where the cub waits for the next tap. */
const [TAIL, SHOES, STAND] = [1.28, 3.56, 6.12];
const [TWINS, SHOD] = [2.72, 5.24];
const RUN = STAND + 4.46;
const DIVE = RUN + .62;
const BACK = DIVE + 1.26;
const END = BACK + 1.67;

const [x, y] = FOX.feet;
const [edgeX, edgeY] = [968, 592];
const seated = (pose: number) => [x, y, 0, pose];

/** Where the feet meet the stones, lift above them, and drawing. The tips of the tails are the last to go under the bough. */
function hide(t: number) {
  if (t < DIVE) {
    const u = (t - RUN) / (DIVE - RUN);
    const step = u * 7;
    return [mix(x, edgeX, u), mix(y, edgeY, u), 12 * arch((step / 3) % 1), 31 + Math.floor(step)];
  }
  if (t < BACK) {
    const u = clamp((t - DIVE) / .48);
    return [edgeX + 118 * (1 - (1 - u) ** 2), edgeY + 228 * u, 59 * arch(u), u < .46 ? 38 : 39];
  }
  // A single tail comes back from the flowers, on four feet again.
  const u = clamp((t - BACK) / .84);
  if (u === 1) return seated(t < BACK + 1.16 ? 43 : 0);
  const step = u * 2;
  const way = smooth(u);
  return [mix(1002, x, way), mix(738, y, way), 39 * arch(step % 1), 40 + Math.floor((step % 1) * 3)];
}

/** The last moment of each drawing, relative to the leap. Hold the looks longer than the gestures. */
const WISHES = [
  { at: TAIL, height: 44, size: .82, until: TWINS, rest: 7, poses: [
    [-.9, 1], [-.72, 57], [-.46, 2], [-.34, 58], [-.19, 3], [-.12, 59], [0, 4],
    // A small second brush appears in the air. Look over one shoulder, then at the paws.
    [.15, 60], [.28, 5], [.38, 61], [.48, 5], [.61, 62], [.98, 6], [1.16, 11], [1.32, 63],
  ] },
  { at: SHOES, height: 44, size: 1, until: SHOD, rest: 16, poses: [
    [-.73, 7], [-.6, 63], [-.35, 8], [-.19, 9], [0, 10], [.28, 12],
    // One shoe stays put. Lifting the other nearly upends the fox.
    [.39, 13], [.55, 64], [.66, 65], [.82, 14], [.94, 66], [1.02, 65], [1.12, 13], [1.39, 15], [1.53, 64],
  ] },
  { at: STAND, height: 67, size: 1.35, until: END, rest: 55, poses: [
    [-.74, 16], [-.6, 64], [-.37, 17], [-.28, 67], [-.19, 18], [0, 19], [.21, 20],
    // Land, straighten up, admire two new hands and open the sleeves.
    [.28, 44], [.4, 21], [.52, 45], [.71, 22], [.85, 46], [.96, 47], [1.29, 23],
    // One ear, the other, both. Find the trailing tips and turn to catch one.
    [1.46, 48], [1.68, 24], [1.81, 49], [1.94, 50], [2.23, 25], [2.37, 51], [2.57, 26], [2.7, 52], [3.06, 27],
    // Catch sight of the reader, hide behind both sleeves and make for the flowers.
    [3.22, 53], [3.56, 28], [3.73, 54], [4.07, 29], [4.32, 30],
  ] },
] as const;
const nextFoxStop = (stop: number) => WISHES.find(({ until }) => stop < until)?.until ?? END;
const wishAt = (t: number) => WISHES.find(({ until }) => t <= until) ?? WISHES[2];

export function foxAt(t: number, clock: number, pointed: boolean) {
  if (t < 0) {
    const pause = clock % 7.4;
    return seated(pointed ? 1 : pause < .19 ? 2 : pause < .72 ? 3 : pause < 1.05 ? 1 : 0);
  }
  if (t >= RUN) return hide(t);
  const { at, height, poses, rest } = wishAt(t);
  if (t === TWINS && !pointed && clock % 5.7 < .86) return seated(6);
  if (t === SHOD && !pointed && clock % 4.9 < 1.1) return seated(15);
  const age = t - at;
  const drawing = poses.find(([until]) => age < until)?.[1] ?? rest;
  const leap = arch(clamp((age + .19) / .47));
  const wobble = at === SHOES ? smooth((age - .48) / .23) * smooth((1.06 - age) / .21) : 0;
  return [x + 7 * leap - 12 * wobble, y, height * leap, drawing];
}

/** The three wishes lift successively higher. The last shower comes from the branches. */
export function petalsAt(t: number) {
  if (t > RUN) return [1028, 588, t - DIVE - .09, 0];
  const { at, size } = wishAt(t);
  return [x, y, t - at, size];
}

export const FOX_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1.04, leaves: 1.48,
    view(t: number, aspect: number) {
      const rise = smooth((t - STAND + .86) / 1.13);
      const follow = smooth((t - RUN + .32) / 1.12) * smooth((END - t) / 1.56);
      const east = x - 15 + follow * 102;
      const down = y - 72 - 34 * rise + 87 * follow;
      const width = mix(245, 428, smooth((aspect - .58) / .94)) + 24 * rise;
      const height = 260 + 30 * rise;
      return { bounds: under([foxSpot(east - width, down - height), foxSpot(east + width, down + height)]), behind: FOX.place };
    },
  },
} as const;

/** A quick second tap lets the next attempt follow the first without cutting it short. */
export function createAttempts() {
  let stop = 0;
  return {
    taps: 'duringShot' as const,
    course: { ...FOX_COURSE, pauseAt: () => stop, visible: (ground: Extent, scale: number) => foxIn(ground, scale) > 0 },
    press({ since }: Pick<Press, 'since'>) {
      stop = nextFoxStop(since === undefined ? 0 : stop);
      return true;
    },
  };
}
