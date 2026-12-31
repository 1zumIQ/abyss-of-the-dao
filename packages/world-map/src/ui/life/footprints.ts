import type { Point } from '@daoyuan/world-map/atlas';
import { smooth } from '../math';
import type { Motes } from './living';

/** The projecting lip above the lone ice shard on the west coast of 北冥. */
export const CLIFF: Point = [-1720, 2625];

/** East and north of the lip, tilt in radians and seconds from the first heel strike. */
const slope = [
  // Down the wind-scoured slope. Two shorter steps turn along the lip.
  [149, 27, .42, 0], [132, 16, .24, .54], [116, 17, .39, 1.02], [99, 4, .18, 1.59],
  [82, 8, .27, 2.08], [65, -4, .06, 2.61], [49, -1, .18, 3.15], [32, -12, -.11, 3.72],
  [17, -4, -.25, 4.24], [4, -6, -.41, 4.93],
] as const;
const sky = [
  // A missed beat, then up past the shard and out over the sea.
  [-12, 10, -.36, 6.06], [-28, 12, -.48, 6.66], [-45, 27, -.29, 7.18], [-62, 25, -.31, 7.75],
  [-80, 37, -.14, 8.28], [-99, 34, -.19, 8.79], [-117, 46, -.16, 9.32], [-135, 47, -.41, 9.83],
  [-150, 64, -.39, 10.38], [-166, 68, -.57, 10.96],
] as const;
export const STEPS = [...slope, ...sky];
const [overEdge, , , firstInAir] = sky[0];

export const FLURRY: Motes = { shape: 'snow', hue: [.91, .96, 1], speed: [-305, -108], count: 260, size: 6.5, sway: 25, solid: .92 };
const DWELL = 1.8;
/** Seconds of the gust after which it has filled the last print, the farthest out to sea (`render/shaders/footprints.ts`). */
const FILLED = 3.5;

/** Wait for a steady view on the snow. Once the first step lands the reader can follow it out to sea. */
export function createWalk() {
  let elapsed = 0;
  let revealed = 0;
  return (east: number, north: number, scale: number, seconds: number, moving: boolean) => {
    const x = east - CLIFF[0];
    const y = north - CLIFF[1];
    // The little inlet cuts into the north side of the ledge.
    const onSnow = x >= 0 && x <= 165 && y >= -60 && y <= Math.min(80, .62 * x);
    const amount = smooth((scale - 1.12) / .58) * smooth((320 - Math.abs(x)) / 140) * smooth((165 - Math.abs(y)) / 85);
    const since = elapsed + seconds - DWELL;
    const wind = since - 12;
    const remaining = 4 - wind;
    if (!amount || remaining <= 0 || (elapsed < DWELL && (moving || !onSnow || amount < .5))) {
      elapsed = 0;
      revealed = 0;
      return;
    }
    elapsed += seconds;
    // Once seen, the prints stay in sight while a narrow view returns to frame the whole trail.
    if (since >= firstInAir && (x <= overEdge || revealed > 0)) revealed += seconds;
    const gust = smooth(wind / .95) * smooth(remaining / 1.35);
    const beyond = smooth(revealed / .45);
    return { since, amount, beyond, wind, gust: gust * amount, followed: beyond === 1 && wind > FILLED };
  };
}
