import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { mix, sample, smooth } from '../math';

/** The sand between the pavilion and the black outcrop. East, near and far crests from the star, and how readily the sand gives way. */
export const STAR: Point = [-1555, -237];
const crests = [
  [-42, -12, -12, 0], [-34, -11.5, 1.4, .14], [-27, -9.8, 4.7, .46], [-22, -7.2, 6.4, .68],
  [-16, -5.9, 8.2, .79], [-10, -5.2, 8.6, .68], [-4, -6.3, 9.1, .84], [2, -7.1, 9.9, .94],
  [7, -6.8, 10.3, 1], [12, -5.9, 9.3, .82], [16, -4.8, 7.2, .56], [21, -3.1, 8.7, .48],
  [26, -2, 9.6, .59], [30, -.4, 10.1, .51], [37, 3.6, 10.6, .15], [42, 11, 11, 0],
];
const HALF = -crests[0][0];
export const RIDGE: Extent = [STAR[0] - HALF, STAR[1] - 16, STAR[0] + HALF, STAR[1] + 16];
const STEP = 2;
export const BANKS = (RIDGE[2] - RIDGE[0]) / STEP + 1;
/** Width in 亿里 by which the ridge can be read. */
export const RIDGE_READS = 18;

type Hand = Readonly<{ at: Point; tip: Point; clock: number; held: boolean }>;

/** A cross section every two 亿里. A passing hand pushes the two banks apart. They settle independently, last over the star. */
export function createDunes(discover: () => void) {
  const banks = Array.from({ length: BANKS }, (_, i) => {
    const [x, low, high, loose] = sample(crests, i * STEP - HALF);
    const rest = x * .27;
    return { x, low, high, loose, south: rest, north: rest, since: 0, left: -Infinity, wind: 0 };
  });
  const profile = new Float32Array(BANKS * 4);
  let hand: Hand | undefined;
  let awake = false;
  /** Whether the sand has been open far enough to see what lies under it. */
  let bared = false;

  function part(x: number, y: number, strength: number, wind: number, clock: number) {
    const here = banks[Math.round((x + HALF) / STEP)];
    if (!here || y < here.low || y > here.high) return;
    for (const bank of banks) {
      const dx = bank.x - x;
      const across = dx / (7 + strength * 8);
      if (Math.abs(across) >= 1) continue;
      // Loose grains run farther along the pale diagonal strokes than across them.
      const pressure = (1 - across * across) ** 2;
      const centre = mix(bank.x * .27, y + dx * .28, pressure);
      const reach = (2.1 + 5.2 * strength) * pressure;
      const south = Math.max(bank.low, centre - reach * .88);
      const north = Math.min(bank.high, centre + reach * 1.15);
      if (north <= south) continue;
      if (clock - bank.left > .35) {
        bank.since = clock;
        bank.south = south;
        bank.north = north;
      } else {
        bank.south = Math.min(bank.south, south);
        bank.north = Math.max(bank.north, north);
      }
      bank.left = clock;
      bank.wind = wind;
      awake = true;
    }
  }

  return {
    leave() { hand = undefined; },
    move(at: Point, ground: Point, scale: number, held: boolean, clock: number) {
      const from = hand;
      if (!from || from.held !== held) {
        hand = { at, tip: ground, clock, held };
        return;
      }
      const [dx, dy] = [at[0] - from.at[0], at[1] - from.at[1]];
      const length = Math.hypot(dx, dy);
      if (length < 6) return;
      // A pan keeps one spot under the finger. Trace its stroke in the view where it began, then let the map carry the furrow.
      const tip: Point = held ? [from.tip[0] + dx / scale, from.tip[1] - dy / scale] : ground;
      hand = { at, tip, clock, held };
      const speed = length / Math.max(clock - from.clock, 1 / 120);
      const strength = smooth((speed - (held ? 140 : 260)) / (held ? 360 : 580));
      if (!strength || clock - from.clock > .18) return;
      const [x, y] = from.tip;
      const [u, v] = tip;
      if (Math.max(x, u) < RIDGE[0] || Math.min(x, u) > RIDGE[2] || Math.max(y, v) < RIDGE[1] || Math.min(y, v) > RIDGE[3]) return;
      // Sweep the whole segment, even when both pointer events fell outside the ridge.
      const steps = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / STEP));
      const wind = (dx - dy * .3) / length;
      for (let i = 0; i <= steps; i++) part(mix(x, u, i / steps) - STAR[0], mix(y, v, i / steps) - STAR[1], strength, wind, clock);
    },
    /** South and north edges, the travel of the grains (out to 1, back to 2) and the stroke along the slope. */
    at(clock: number, seconds: number) {
      if (!awake) return undefined;
      awake = false;
      const follow = 1 - Math.exp(-seconds * 13);
      const linger = hand ? smooth(1.22 - Math.hypot(hand.tip[0] - STAR[0], hand.tip[1] - STAR[1]) / 29) : 0;
      for (const [i, bank] of banks.entries()) {
        const { x, south, north, loose } = bank;
        const centre = (south + north) * .5;
        if (hand) {
          const distance = Math.hypot(hand.tip[0] - STAR[0] - x, hand.tip[1] - STAR[1] - centre);
          bank.left += seconds * linger * smooth(1 - distance / 21);
        }
        const age = clock - bank.left;
        const glint = smooth(1 - Math.abs(x) / 18) * smooth(Math.min(-south, north) / 2);
        const back = smooth((age - .3 - .29 * loose - glint * .4) / (1.12 + .25 * loose + glint * .61));
        const gap = smooth((clock - bank.since + .05) / .21) * (1 - back);
        const close = mix(centre, x * .27, (1 - loose) ** 2) * (1 - glint * back);
        const reach = (north - south) * .5 * loose * gap;
        const at = i * 4;
        // A second stroke can turn the flow while the first is still closing.
        const before = (profile[at + 1] - profile[at]) * .5;
        const width = mix(before, reach, follow);
        const mid = before < .05 ? close : mix(profile[at] + before, close, follow);
        profile[at] = mid - width;
        profile[at + 1] = mid + width;
        profile[at + 2] = Math.min(1, (clock - bank.since) / .74) + back;
        profile[at + 3] = bank.wind;
        if (back < 1 || width > .01) awake = true;
        bared ||= width > 1.5;
      }
      if (!awake && bared) {
        bared = false;
        discover();
      }
      return awake ? profile : undefined;
    },
  };
}
