import type { Point } from '@daoyuan/world-map/atlas';
import { CARP_LENGTH, REFLECTIONS } from '../art/moons';
import { chance, clamp, mix, smooth } from '../math';

/** The number on the last still surface, and which one the reader brushed. Nothing is kept beyond this map. */
export type Lake = Readonly<{ count: number; struck: number }>;
export const FIRST_MOON: Lake = { count: 1, struck: 0 };
export const ninth = ({ count }: Lake) => count + 1 === REFLECTIONS.length;

/** Seconds from the stroke. The ninth reflection has a moment to lie still with the others before the carp rises. */
export const MOON_TIME = { calm: 1.55, leap: 2.8, dive: 5, end: 7.2 } as const;
export const MOONS_COURSE = { lasts: () => MOON_TIME.end } as const;

/** The new moon takes shape in the last rings. It already counts for a tap, but cannot start another stroke yet. */
export const moonrise = (since = -1) => smooth((since / MOON_TIME.calm - .58) / .42);

/** The shoulder follows a parabola across the wakes. The back arches at the crest and the tail snaps over last. */
export const [TAKEOFF, LANDING, WATERLINE] = [-495, -437, -703];
export const CARP_JOINTS = 13;
const SHOULDER = 4;
const FLIGHT = MOON_TIME.dive - MOON_TIME.leap;
const ARC = 123;
const FIRST_BITE = MOON_TIME.leap + .47;
const BETWEEN = .181;

/** How far a reflection has come to the mouth. The first moon never leaves the lake. */
export const drawnIn = (bite: number, since: number) => bite ? clamp(1 + (since - FIRST_BITE - (bite - 1) * BETWEEN) / .61) : 0;

export function carpAt(since: number, spine: Float32Array) {
  const u = (since - MOON_TIME.leap) / FLIGHT;
  const at: Point = [mix(TAKEOFF, LANDING, u), WATERLINE + ARC * u * (1 - u)];
  const turn = Math.exp(-15 * (u - .54) ** 2);
  const heading = Math.atan2(ARC * (1 - 2 * u), LANDING - TAKEOFF) + .34 * turn;
  const step = 1 / (CARP_JOINTS - 1);
  // Project successive links of constant length. The first joint is also the destination of the moons.
  let [x, y] = [0, 0];
  for (let i = 0; i < CARP_JOINTS; i++) {
    const s = i * step;
    const tail = smooth((s - .37) / .63);
    const pitch = heading + (s - .32) * (.31 + 1.09 * turn) + tail * .36 * Math.sin(u * 15 - s * 4);
    const yaw = .17 * Math.sin(7 * u - s * 3) + .46 * tail * Math.sin(18 * u - s * 6);
    const offset = i * 4;
    if (i) {
      const angle = (pitch + spine[offset - 2]) / 2;
      const reach = step * Math.cos((yaw + spine[offset - 1]) / 2);
      x -= reach * Math.cos(angle);
      y -= reach * Math.sin(angle);
    }
    spine.set([x, y, pitch, yaw], offset);
  }
  const [ox, oy] = [spine[4 * SHOULDER], spine[4 * SHOULDER + 1]];
  for (let i = 0; i < spine.length; i += 4) {
    spine[i] -= ox;
    spine[i + 1] -= oy;
  }
  const mouth: Point = [at[0] + spine[0] * CARP_LENGTH, at[1] + spine[1] * CARP_LENGTH];
  const feeding = smooth((u - .08) / .13) * smooth((.91 - u) / .12);
  const gulp = feeding * (.55 + .45 * Math.cos(2 * Math.PI * (since - FIRST_BITE) / BETWEEN));
  return { at, mouth, u, feeding, gulp };
}

/** Water leaves the scales in little runs. Work out each release once, with the velocity of the joint that sheds it. */
export function shedding() {
  const [spine, next] = [new Float32Array(CARP_JOINTS * 4), new Float32Array(CARP_JOINTS * 4)];
  const beads: number[] = [];
  const step = .01;
  for (let i = 0; i < 37; i++) {
    const when = MOON_TIME.leap + .04 + i * .042;
    const { at } = carpAt(when, spine);
    const { at: after } = carpAt(when + step, next);
    for (let j = 0; j < 5; j++) {
      const k = 4 * Math.floor(mix(3, CARP_JOINTS, chance(i, j, 1)));
      const spot = (axis: 0 | 1) => at[axis] + CARP_LENGTH * spine[k + axis];
      const speed = (axis: 0 | 1) => .54 * (after[axis] + CARP_LENGTH * next[k + axis] - spot(axis)) / step;
      if (spot(1) > WATERLINE) beads.push(spot(0), spot(1), speed(0) + 19 * chance(i, j, 2) - 12, speed(1) - 12 * chance(i, j, 3), when, chance(i, j, 4));
    }
  }
  return Float32Array.from(beads);
}
