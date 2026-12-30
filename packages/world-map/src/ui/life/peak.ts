import type { Point } from '@daoyuan/world-map/atlas';
import { PEAK } from '../art/peak';
import { clamp, mix, sample, smooth } from '../math';

/** The two pines are distinct only on the fifth level and closer. */
export const visiblePeak = (scale: number, ratio: number) => scale >= 1.5 && scale * ratio >= 2.2;
const PAUSE = .15;

/** In pixels of the original tile, east and down. The rock pivots about its foot, never the camera. */
type Pose = Readonly<{ x: number; y: number; tilt: number; stand: number; stride: number; cloud: number }>;
const REST: Pose = { x: 0, y: 0, tilt: 0, stand: 0, stride: 0, cloud: 0 };
export type Peak = Pose & Readonly<{ amount: number; feet: readonly Point[] }>;

/** Time, ground gained, lift, roll, extension of the legs and stride. The third step is a short one. */
const RETURN = [
  [0, 0, 0, 0, 0, 0], [PAUSE, 0, 0, 0, 0, 0], [.23, -.02, -8, -.041, .1, 0],
  [.38, .2, 29, .055, .62, .58], [.49, .39, 9, -.028, .39, 1],
  [.61, .6, 32, -.05, .66, 1.55], [.72, .79, 7, .028, .4, 2],
  [.83, .93, 22, .042, .52, 2.55], [.95, 1.014, -6, -.02, .14, 3],
  [1.09, 1, 3, .006, 0, 3], [1.24, 1, 0, 0, 0, 3],
];
const HOME = RETURN[RETURN.length - 1][0];

/** A little crouch, all four feet out in the air, then a scramble down into the bank on the left.
 * Time, east, down, roll, extension, stride and how high the cloud rolls up over it. */
const HIDE = [
  [0, 0, 0, 0, 0, 0, 0], [.06, 0, 0, 0, 0, 0, 0], [.133, 2, 16, -.034, 0, 0, 0],
  [.27, 10, -91, -.083, 1, 0, 0], [.42, 13, -65, .027, .94, 0, 0],
  [.6, 12, -62, .012, .93, 0, 0], [.72, 7, -50, .116, .84, .45, 0],
  [.81, -18, -28, .091, .69, 1, .03], [.9, -43, -43, .052, .94, 1.6, .11],
  [.97, -68, -11, .092, .6, 2, .24], [1.06, -103, -25, .16, .86, 2.6, .43],
  [1.16, -136, 47, .21, .25, 3, .68], [1.34, -163, 160, .12, 0, 3, 1],
  [1.58, -152, 173, 0, 0, 3, 1], [1.94, 0, 158, 0, 0, 3, .95],
  [2.22, 0, 99, .045, 0, 3, .7], [2.43, 0, 104, -.023, 0, 3, .61],
  [2.83, 0, -5, -.01, 0, 3, .08], [3.08, 0, 0, 0, 0, 3, 0],
];
const OUT = HIDE[HIDE.length - 1][0];

/** The first pair takes two steps and the other one strides between them. While one pair
 * clears the ground the other stays on the last foothold, however far the body leans. */
function steps(stride: number, progress: number, dx: number, dy: number, lift: number): Point[] {
  const first = .58 * smooth(stride) + .42 * smooth(stride - 2);
  const second = .87 * smooth(stride - 1) + .13 * smooth(stride - 2);
  return [first, second].map((foot, pair) => {
    const up = Math.max(0, Math.sin((stride + pair) * Math.PI));
    return [dx * (foot - progress), dy * (foot - progress) + lift - 39 * up];
  });
}

export function createPeak(discover: () => void) {
  let drags = 0;
  let [x, y] = [0, 0];
  let began = 0;
  let behind = -Infinity;
  /** `seen` as long as nobody has lost sight of it on the way. */
  let startled: Readonly<{ at: number; from: Pose }> & { seen: boolean } | undefined;

  function at(clock: number, held = false, seen = true): Peak | undefined {
    if (startled) {
      startled.seen &&= seen;
      const t = clock - startled.at;
      if (t >= OUT) {
        if (startled.seen) discover();
        startled = undefined;
        return undefined;
      }
      const { from } = startled;
      const [, east, down, tilt, stand, stride, cloud] = sample(HIDE, t);
      const caught = smooth(t / .57);
      const running = smooth(stride * 4) * smooth(3 - stride);
      return {
        x: east + from.x * (1 - caught), y: down + from.y * (1 - caught),
        tilt: tilt + from.tilt * (1 - caught), stand: mix(from.stand, stand, smooth(t / .19)), stride, cloud,
        amount: (from === REST ? smooth(t / .06) : 1) * smooth((OUT - t) / .25),
        feet: steps(stride, (12 - east) / 148, -148 * running, 0, -down * running * .65),
      };
    }
    // A pause with the finger still down belongs to the same drag.
    if (held && drags === 2 && clock - behind < PAUSE) behind = clock;
    const t = clock - behind;
    if (t >= HOME) return undefined;
    const [, progress, up, roll, stand, stride] = sample(RETURN, t);
    // As the pines separate from the saddle, cover the old paint before it can show twice.
    const clear = smooth(Math.max((clock - began) / .08, Math.hypot(x, y) / 16));
    const left = (1 - progress) * clear * clear;
    return {
      x: x * left, y: y * left - up, tilt: x > 0 ? roll : -roll,
      stand, stride, cloud: 0, amount: clear * smooth((HOME - t) / .24), feet: steps(stride, progress, -x, -y, up),
    };
  }

  return {
    /** Count gestures, not pointer samples. A quick reversal takes up the slack on the other side. */
    drag(first: boolean, dx: number, dy: number, scale: number, clock: number) {
      if (startled) return;
      if (first) {
        drags = (drags + 1) % 3;
        if (drags === 2) [x, y, began] = [0, 0, clock];
      }
      if (drags !== 2 || (!first && clock - behind > PAUSE)) return;
      const by = PEAK.pixels * .76 / scale;
      // The taller cliff leaves a little less room on the east.
      x = clamp(x - dx * by, -148, 113);
      y = clamp(y - dy * by, -81, 81);
      behind = clock;
    },
    tap(clock: number) {
      if (startled) return;
      startled = { at: clock, from: at(clock) ?? REST, seen: true };
      behind = -Infinity;
    },
    at,
  };
}
