import type { Point } from '@daoyuan/world-map/atlas';
import { mix, sample, smooth, TURN } from '../math';

/** The black point under the pair of lilies, across the water from the red scarf. */
export const LANDING: Point = [-315, -2168];
export const TRAVELLERS = [
  { dress: 'straw', feet: [1.48, -.52], size: 1.02, seat: -3.36 },
  { dress: 'silk', feet: [5.16, -1.62], size: .96, seat: .11 },
  { dress: 'child', feet: [8.52, -2.68], size: .76, seat: 3.52 },
] as const;

/** Docking is timed from the first sight of the bank. Everything after it waits for the tap. */
const DOCK = 4.13;
const [QUEUE, SEATED, CAST_OFF] = [3.48, 7.38, 8.47];
/** Seconds, centre of the waterline, rise towards the stern, apparent length and depth in the fog. */
const BERTH = [-9.55, -3.61, .093, 1, 0];
const ARRIVAL = [
  [0, -24.4, 5.9, -.21, .74, 1], [1.3, -21.2, 4.2, -.17, .82, .35],
  [2.7, -14.6, -.24, -.037, .95, 0], [DOCK, -9.36, -3.43, .106, 1, 0], [4.78, ...BERTH],
];
/** Seconds after it casts off. */
export const CLEARED = 10.4;
const CROSSING = [
  [0, ...BERTH], [1.56, -11.4, -5.65, .22, 1, 0], [3.28, -17.1, -9.7, .275, .96, .14],
  [5.25, -25.6, -13.84, .19, .86, .74], [6.9, -31.8, -16.1, .12, .79, 1],
];

function skiff(time: number, since: number) {
  const away = Math.max(0, since - CAST_OFF);
  const [, east, north, slope, size, mist] = away ? sample(CROSSING, away) : sample(ARRIVAL, time);
  // The last passenger weighs almost nothing. The painter keeps the waterline where it was.
  const load = Math.max(0, since - SEATED);
  const dip = .38 * smooth(load / .32) + .18 * Math.sin(8.8 * load) * Math.exp(-2 * load);
  const pitch = slope + .012 * Math.sin(time * 2.31) - .025 * Math.sin(load * 7) * Math.exp(-1.8 * load);
  const x = east + .095 * Math.sin(time * 1.8);
  const y = north + .076 * Math.sin(time * 2.77);
  const on = (along: number, up: number): Point => [x + along * size, y + (along * pitch + up - dip) * size];
  const swing = Math.sin(time * 2.31 - .8) * .12 + .26 * Math.sin(load * 5) * Math.exp(-load);
  const lamp = on(-7.46 + swing, 4.25 + swing * swing * .5);
  const moored = since < 0 && time >= DOCK;
  /** The fog that has taken it lifts again from the bank. */
  const gone = away > CLEARED;
  return { on, x, y, size, pitch, lamp, mist, away, load, moored, gone };
}

/** Three places in line on the water, one step over the stern, three places in the boat.
 * The shadows all follow the same bend. The first goes furthest along the deck. */
const LINE = [[0, 7.72, -10.58], [1, 4.06, -9.54], [2, .4, -8.5]] as const;
function passenger(path: readonly (readonly number[])[], scale: number, since: number, i: number) {
  const { feet, size } = TRAVELLERS[i];
  const age = since - .16 - .71 * i;
  const rise = smooth((age - .19) / 1.25);
  const pull = smooth((age - .08) / 1.31);
  const [wait, qx, qy] = LINE[2 - i];
  const go = since - QUEUE - .12 * i;
  const progress = 4 * smooth(go / (SEATED - QUEUE - .12 * i));
  const course = wait + progress;
  const [, u, v] = sample(path, course);
  const walking = smooth(progress / .32) * smooth((4 - progress) / .31);
  const stride = progress * TURN * 1.46 + i * 2.3;
  const step = walking * Math.sin(stride);
  const hop = .13 * walking * Math.sin(stride) ** 2;
  const board = smooth((course - 2.91) / .42);
  const seated = smooth((progress - 3.64) / .36);
  const x = progress ? u : mix(feet[0], qx, pull);
  const y = progress ? v + hop : mix(feet[1], qy, pull);
  return { x, y, age, rise, pull, step, board, seated, size: size * mix(1, .89 * scale, board) };
}

/** A press belongs to this visit only. Once the lantern is gone the travellers have no reflections. */
export function ferryAt(time: number, tap = Infinity) {
  const since = tap <= time ? tap : -1;
  const boat = skiff(time, since);
  const path = [
    ...LINE, [2.53, ...boat.on(8.27, -1.55)], [3.12, ...boat.on(6.23, 1.45)],
    ...TRAVELLERS.map(({ seat }, i) => [6 - i, ...boat.on(seat, .62)]).reverse(),
  ];
  const shadows = TRAVELLERS.map((_, i) => passenger(path, boat.size, since, i));
  return { time, since, boat, shadows };
}
