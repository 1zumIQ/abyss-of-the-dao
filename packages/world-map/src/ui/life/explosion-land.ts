import { CRESTS, EXPLOSION } from '../art/explosion';
import { RISE, TILT } from '../art/kun';
import { clamp, mix, smooth } from '../math';

/** A stretch of a crest between two of its spots, on the ground as that lies: where both are to the right and to the north of the blast, how high the crest is there, and how far its slopes reach. */
export type Stretch = Readonly<{ from: readonly [x: number, north: number, high: number]; to: readonly [x: number, north: number, high: number]; reach: number }>;
const lies = ([x, y, high]: readonly [number, number, number]) => [x, (y - high * RISE) / TILT, high] as const;
export const STRETCHES: readonly Stretch[] = CRESTS.flatMap((crest) => crest.slice(1).map((spot, index) => ({ from: lies(crest[index]), to: lies(spot), reach: 1.35 * Math.max(crest[index][2], spot[2]) + 12 })));

/** How high the ground is at a spot because of one of them: it falls off to both sides about as steeply as it is high. */
export function heightBy({ from: [x0, n0, h0], to: [x1, n1, h1] }: Stretch, x: number, north: number): number {
  const [dx, dn] = [x1 - x0, n1 - n0];
  const share = clamp(((x - x0) * dx + (north - n0) * dn) / (dx * dx + dn * dn));
  const high = mix(h0, h1, share);
  const away = Math.hypot(x - x0 - share * dx, north - n0 - share * dn) / (1.35 * high + 12);
  return away < 1 ? high * (1 - away) ** 1.25 : 0;
}
export const heightAt = (x: number, north: number) => STRETCHES.reduce((most, stretch) => Math.max(most, heightBy(stretch, x, north)), 0);

/** How deep the floor of the crater lies under the meadow. */
const DEEP = 26;
/** How high the ground is so far from the blast, and so many seconds after that has torn it open. */
export const bowlAt = (far: number, t: number) => -DEEP * smooth((1 - far / EXPLOSION.crater) / .6) * smooth(t / .5);
