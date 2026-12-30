import type { Point } from '@daoyuan/world-map/atlas';
import { BRIDGE_WAY, WEDDING_SHEET } from '../art/wedding';
import { clamp, smooth, TURN } from '../math';
import { alongCurve, lengthOf, samplesOf } from './living';

const way = samplesOf({ form: 'curve', points: BRIDGE_WAY });
const length = lengthOf(way);
const road = (distance: number) => alongCurve(way, clamp(distance / length));

/** The last broad flagstone. The leading pair draw in first, the trailing pair take one more short step. */
const HALT = 215;
const [ARRIVE, LEAVE, PACE] = [4.5, 13.6, 32];
const easeIn = (seconds: number) => {
  const t = clamp(seconds);
  return PACE * (t * t / 2 + Math.max(0, seconds - 1));
};

/** The bottom corner folds back a little farther after the first tug, then slips from the fingers. */
const [DROPS, FALLS_IN] = [1.1, .52];
export function curtainAt(since: number) {
  return (.74 * smooth(since / .39) + .26 * smooth((since - .47) / .32)) * (1 - smooth((since - DROPS) / FALLS_IN));
}
/** Whether it was lifted and hangs still again. */
export const curtainFell = (since: number) => Number.isFinite(since) && since > DROPS + FALLS_IN;

export function weddingAt(age: number) {
  // Both ends of the loop fall behind the pavilion and the wall.
  const time = (age + 2.5) % 30 - 2.5;
  const aside = smooth((time - 2.8) / 1.7) * (1 - smooth((time - LEAVE) / 1.7));
  const stride = (offset: number, delay: number) => {
    const when = time - delay;
    const gone = easeIn(when - LEAVE) - easeIn(ARRIVE - when);
    const rest = smooth((when - ARRIVE) / .51) * smooth((LEAVE - when) / .51);
    const distance = HALT + offset + gone;
    const [x, y] = road(distance);
    const step = gone / 27;
    const lift = 1.05 * (1 - Math.cos(2 * TURN * step)) - WEDDING_SHEET.drop * rest;
    return { x, y: y - (offset < 0 ? 8 : 12) * aside, lift, step, rest };
  };

  const front = stride(35, -.09);
  const rear = stride(-35, .09);
  const guide = stride(63, -.25);
  const bow = smooth((time - 6.18) / .8) * (1 - smooth((time - 8.85) / .65));
  // The chair hangs between the two shoulders. It settles another inch after the poles come to rest.
  const height = (front.y + rear.y - front.lift - rear.lift) / 2;
  const chair: Point = [(front.x + rear.x) / 2, height - 3.6 + .38 * Math.sin(TURN * time * .85) + 1.6 * rear.rest];
  // He keeps to the near parapet, baskets and all, until the last of them is behind the rear pair.
  const walked = time * 31;
  const [x, y] = road(544 - walked);
  const near = smooth((396 - x) / 45);
  const elder = { x: x + near * 2, y: y + near * 5, step: walked / 24 };
  return { elder, front, rear, guide, bow, chair };
}
