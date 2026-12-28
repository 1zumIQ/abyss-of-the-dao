import { DESK, deskSpot, onPaper } from '../art/desk';
import { clamp, mix, sample, smooth, TURN } from '../math';
import { alongCurve, samplesOf } from './living';

const { dot, hand } = DESK;
const [x, y] = hand.wrist;
const START = 2.22;
const DRAWN = 6.28;
const LIFT = 6.72;
const AIR = 7.58;
const TOUCH = 8.35;
const PULL = 9.02;
const SHUT = 11.58;
const AGAIN = 14.23;
const END = 16.6;
const CLOSE = 1310;
const breadth = (aspect: number) => smooth((aspect - .58) / .91);
const across = (wide: number) => .76 + .24 * wide;
const DEPTH = .62;

/** How finely the drawings will show at the closest point of the flight. */
export const deskScale = (width: number, height: number) => Math.min(width / across(breadth(width / height)), height / DEPTH) * DESK.scale / CLOSE;

export const DESK_COURSE = {
  lasts: () => END,
  shot: {
    times: [0, START, END - 4.12, END], always: true, paint: DESK.scale,
    // Follow the fingers to the far roller and let them lead the eye back to the inkstone.
    view(since: number, aspect: number) {
      const wide = breadth(aspect);
      const rest = 559 + 115 * wide;
      const [, middle, down, span] = sample([
        [0, 789, 343, 1536], [START, 789, 343, 1536], [DRAWN, 788, 293, CLOSE],
        [TOUCH, 858 - 46 * wide, 302, 1340], [PULL, 858 - 46 * wide, 302, 1340],
        [SHUT, rest, 323, 1430], [AGAIN, rest, 323, 1510],
      ], since);
      const w = span * across(wide) / 2;
      const h = span * DEPTH / 2;
      const [west, south] = deskSpot(middle - w, down + h);
      const [east, north] = deskSpot(middle + w, down - h);
      return { bounds: [west, south, east, north] as const };
    },
  },
} as const;

/** The packer paints the time of arrival from the very curve the brush will follow. */
export const handStroke = (points = hand.contour) => samplesOf({ form: 'curve', points });
let stroke: ReturnType<typeof handStroke> | undefined;

/** A long breath above the water, a short downward stroke, and the colour wicks back into the tip. */
function dip(clock: number) {
  const t = clock % 7;
  const touch = smooth((t - .55) / .62) * smooth((3.02 - t) / .63);
  const wet = smooth((t - 1.14) / 1.21) * smooth((5.53 - t) / 1.48);
  const turn = t * TURN / 7;
  const height = (1 - touch) * (66 - 22 * Math.sin(turn));
  return {
    pen: [dot[0] + (1 - touch) * 29 * Math.sin(turn), dot[1] - height, .42 + .081 * Math.sin(turn + .9), height],
    wet, ring: clamp((t - 1.14) / 2.76),
  };
}

/** Once the fingers let go, the last turn of silk settles under its own weight. */
const LET_GO = .77;
const axis = (pull: number) => 1 - .923 * pull;

/** The cuff and the lip of the well, in the coordinates in which the sleeve is painted. */
export function wristAt(pose: number) {
  const part = (from: number, to: number) => clamp((pose - from) / (to - from));
  const lift = part(hand.flat, hand.lifted);
  const reach = part(hand.lifted, hand.reach);
  const grip = part(hand.reach, hand.grip);
  const pull = part(hand.grip, hand.release) * LET_GO;
  const slip = smooth(part(hand.slip, hand.release));
  const [rod, top] = onPaper(axis(pull), .47);
  const east = mix(x + 77 * lift, Math.max(566, rod - 241), reach) - 59 * slip;
  const down = mix(y - 106 * lift, top - 107 + 37 * grip, reach) + 226 * slip;
  const well = [mix(east, x + .19 * (east - x), lift), y + 38 * lift];
  return { palm: [east, down, pose, lift], well, slip };
}

export function deskAt(clock: number, since: number) {
  const here = dip(clock);
  const begin = smooth((since - .77) / (START - .77));
  const again = smooth((since - AGAIN - .22) / (END - AGAIN - .22));
  const depart = smooth((since - .72) / .94);
  const wet = here.wet * (1 - depart);
  const traced = clamp((since - START) / (DRAWN - START));
  const lift = smooth((since - LIFT) / (AIR - LIFT));
  const reach = smooth((since - AIR) / (TOUCH - AIR));
  const grip = smooth((since - TOUCH) / (PULL - TOUCH - .11));
  const pull = smooth((since - PULL) / (SHUT - PULL));
  const closed = pull * (1 - smooth((since - AGAIN) / (END - AGAIN - .25)));

  // The first movement is a lift clear of the world. On the return stroke the brush comes to rest in the inkstone.
  let pen = here.pen;
  if (begin) {
    stroke ??= handStroke();
    const [u, v] = alongCurve(stroke, traced);
    const away = smooth((since - DRAWN) / 1.36);
    const swing = Math.sin(away * Math.PI);
    const arc = Math.sin(begin * Math.PI) * 129 + swing * 136 + Math.sin(again * Math.PI) * 185;
    const target = [
      mix(x + u, 277, away), mix(y + v, 382, away),
      mix(.32 + .07 * Math.sin(8 * traced) + .054 * Math.sin(21 * traced), .48, away) + .31 * swing, 0,
    ];
    const fresh = dip(0).pen;
    pen = target.map((to, i) => mix(mix(here.pen[i], to, begin), fresh[i], again));
    pen[1] -= arc;
    pen[3] += arc;
  }

  // The knuckles lead on the way up. Only once the pads are over the silk can the axis begin to travel.
  const pose = hand.flat + lift * (hand.lifted - hand.flat) + reach * (hand.reach - hand.lifted)
    + grip * (hand.grip - hand.reach) + clamp(pull / LET_GO) * (hand.release - hand.grip);
  const { palm, well, slip } = wristAt(pose);
  const ink = [traced, smooth((since - DRAWN + .1) / .49), smooth((since - LIFT + .2) / .48), slip];
  const binding = smooth((since - SHUT + .23) / .75) * smooth((AGAIN + .1 - since) / .54);
  return { pen, wet, ring: here.ring, roll: axis(closed), palm, well, ink, binding };
}
