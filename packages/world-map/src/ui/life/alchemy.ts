import { ALCHEMY, alchemySpot } from '../art/alchemy';
import { under } from '../art/ground';
import { clamp, mix, smooth } from '../math';

const BURST = 2.1;
const RUN = BURST + 2;
const PUSH = RUN + 2.9;
const SEATED = PUSH + .24;
const INSIDE = SEATED + 1.52;
export const ALCHEMY_TIME = { burst: BURST, run: RUN, push: PUSH, seated: SEATED, inside: INSIDE } as const;

const arch = (t: number) => 4 * t * (1 - t);
const REST = [0, 0, 1, 0] as const;
const STEPS = [8, 9, 15, 8, 15];

/** The same furtive gait on the way to the eaves and back to the door. */
function scurry(x: number, y: number, step: number) {
  return [x, y, 4 * arch(step % 1), STEPS[Math.floor(step) % STEPS.length]];
}

/** Translation in the painting and the angle about the eaves. One end catches on a rafter. The disciple pushes up the low end and the other drops into place. */
export function roofAt(since: number) {
  if (since <= BURST || since >= SEATED + .13) return REST;
  const up = clamp((since - BURST) / .38);
  const catchAt = clamp((since - BURST - .38) / .15);
  const push = smooth((since - PUSH) / (SEATED - PUSH));
  const crooked = smooth(up) * (1 - push);
  const tilt = -.087 * crooked - .011 * arch(catchAt);
  const lift = 22 * arch(up) + 4 * crooked + 4 * arch(catchAt) + 6 * arch(push) + 2.4 * arch(clamp((since - SEATED) / .13));
  return [-16 * crooked, -lift, Math.cos(tilt), Math.sin(tilt)];
}

/** Where the feet fall, how high they are off the stones, and which drawing shows. All distances are on the house painting. */
export function discipleAt(since: number) {
  if (since < RUN || since >= INSIDE) return undefined;
  const t = since - RUN;
  // A rush down two shallow steps, a skid, then a quick look each way.
  if (t < .61) {
    const run = t / .61;
    const step = run * 8;
    return [795 - 198 * run, 640 + 65 * smooth(run * 1.32), 8 * arch(step % 1), Math.floor(step) % 4];
  }
  if (t < .84) return [573 + 24 * ((.84 - t) / .23) ** 2, 705, 0, 4];
  if (t < 1.96) {
    const left = smooth((t - .84) / .13) * smooth((1.36 - t) / .11);
    const right = smooth((t - 1.38) / .13);
    return [573 + 4 * (right - left), 705, 0, t < 1.3 ? 5 : t < 1.44 ? 6 : 7];
  }
  // Steal back along the wall, bend the knees, jump and give the tiles a little shove with both hands.
  if (t < 2.52) {
    const way = smooth((t - 1.96) / .56);
    return scurry(573 + 101 * way, 705 - 41 * way, 4 * way);
  }
  const jump = since - PUSH;
  if (jump < -.15) return [674, 664, 0, 9];
  if (jump < .42) {
    const rise = arch((jump + .15) / .57);
    return [674 + 17 * smooth(jump / .24), 664, 39 * rise, jump < .04 ? 10 : jump < .29 ? 11 : 12];
  }
  if (jump < .63) return [691, 664, 0, 13];
  if (jump < 1.06) return [691, 664, 0, 14];
  // One last glance over the shoulder, then slip back through the same doorway.
  const home = smooth((jump - 1.06) / (INSIDE - PUSH - 1.06));
  return scurry(691 + 108 * home, 664 - 27 * smooth((home - .46) * 2), STEPS.length * home);
}

export const ALCHEMY_COURSE = {
  lasts: () => INSIDE + 1.78,
  shot: {
    enters: 1.36, leaves: 1.32,
    view(since: number, aspect: number) {
      // Leave headroom for the smoke, then ease closer to the flagstones as it clears.
      const near = smooth((since - BURST - .75) / 1.92) * smooth((INSIDE + .43 - since) / 1.18);
      const glance = smooth((since - RUN + .28) / 1.1) * smooth((PUSH - since) / 1.08);
      const x = mix(796, 770, near) - 70 * glance;
      const y = mix(464, 535, near) + 55 * glance + 66 * clamp(1.5 - aspect);
      const w = mix(364, 324, near) - 60 * glance;
      const h = mix(322, 259, near) - 68 * glance;
      return { bounds: under([alchemySpot(x - w, y - h), alchemySpot(x + w, y + h)]), behind: ALCHEMY.place };
    },
  },
} as const;
