import type { Point } from '@daoyuan/world-map/atlas';
import { clamp, mix, sample, smooth, TURN } from '../math';

/** East, down and apparent height along the two bends, in the tracing of the pass. */
const TRACK = [
  [330, 495, .85], [490, 487, .9], [573, 479, .96], [660, 492, 1], [735, 486, 1], [831, 493, 1],
  [967, 506, 1], [1060, 496, .99], [1160, 466, .96], [1220, 447, .85], [1320, 455, .73],
];
const MIDDLE = 895;
const PACE = 26;
const HALF = 22;
const TURNOVER = 1.34;
export type Exchange = Readonly<{ at: number; travel: number }>;

/** The shadow walks down the near side of the road. Both lines turn in the instant they lie flat. */
function line(along: number, shade: number) {
  const centre = MIDDLE + along * PACE;
  const down = 53 * smooth(-along / 3) - 7 * smooth(along / 3);
  const way = shade > .5 ? -1 : 1;
  const fold = Math.sin(shade * Math.PI);
  const sweep = -.32 * shade + .57 * fold;
  const height = mix(1, .77, shade) * (1 - fold * fold);
  const ground = (x: number) => {
    const [, road, depth] = sample(TRACK, clamp(x, TRACK[0][0], TRACK[TRACK.length - 1][0]));
    return { y: road + down * smooth((x - 501) / 149), depth };
  };
  const place = (ahead: number, size: number) => {
    const x = centre + ahead * way;
    const { y, depth } = ground(x);
    const slope = (ground(x + 19).y - ground(x - 19).y) / 38;
    const scale = size * depth;
    const at = (dx: number, up: number): Point => [
      x + scale * (way * dx + sweep * up),
      y + scale * (slope * way * dx * (1 - .65 * smooth(up / 37)) - height * up),
    ];
    return { x, at, scale, walked: way * (x - MIDDLE) };
  };
  const middle: Point = [centre, ground(centre).y];
  return { shade, way, middle, leader: place(145, 1.1), train: [place(61, .97), place(-42, .93), place(-145, .9)] };
}

export type Walker = ReturnType<typeof line>['leader'];

/** Travel counts signed seconds from the crossing. Hold both positions through the tap, then
 * walk on from the other side. Leaving the pass starts a fresh crossing without the last tap. */
export function caravanAt(age: number, clock: number, exchange?: Exchange) {
  let since = Infinity;
  let elapsed = age;
  if (exchange && exchange.at >= clock - age) {
    since = clock - exchange.at;
    elapsed = since < TURNOVER ? exchange.travel : since - TURNOVER - exchange.travel;
  }
  const travel = (elapsed + HALF) % (2 * HALF) - HALF;
  const changing = since < TURNOVER;
  const turn = changing ? smooth((since - .12) / (TURNOVER - .24)) : 0;
  const lift = (age + 2.6) % 5.2;
  const signal = Math.max(smooth((lift - .7) / .57) * smooth((2.76 - lift) / .8), smooth(since / .32) * smooth((1.9 - since) / .6));
  return { age, travel, changing, signal, turn, body: line(travel, turn), shadow: line(-travel, 1 - turn) };
}

/** The near fore and hind legs swing almost together. In stance the hoof stays on its print. */
export function foot(step: number, stride: number) {
  const phase = step - Math.floor(step);
  const swing = clamp((phase - .6) / .4);
  return { reach: stride * (.3 - phase + smooth(swing)), high: Math.sin(swing * TURN / 2) };
}
