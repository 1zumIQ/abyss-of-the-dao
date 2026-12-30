import type { Point } from '@daoyuan/world-map/atlas';
import { HOLLOW, LAMPS, MARKET_WAY, POSES, STEPS } from '../art/market';
import { clamp, smooth, TURN } from '../math';
import { alongCurve, lengthOf, presence, samplesOf } from './living';

/** How far apart the lights on the two stalls stand in the painting. */
const across = LAMPS[3][0] - LAMPS[2][0];
export const marketLight = (scale: number) => presence(across * scale);

/** A hand over the hollow, with room to stop just short of the stalls. */
export function nearMarket([east, north]: Point, scale: number) {
  return marketLight(scale) > 0 && Math.hypot((east - HOLLOW[0]) / 24, (north - HOLLOW[1]) / 17) < 1;
}

/** The wick at the very back is the first they dare to light again. */
const KINDLED = [.52, .98, 1.62, 2.14];
export function lampAt(index: number, quiet: number, clock: number) {
  const lit = smooth((quiet - KINDLED[index]) / .32);
  return lit * (.94 + .042 * Math.sin(clock * 4.7 + 5 * index) + .018 * Math.sin(clock * 9.2 + 2 * index));
}

/** Only after the last lamp is back do footsteps begin. */
export const FIRST_STEP = 3.2;
/** The mouse is down, and later it offers its acorn at the counter. */
const [COMES_DOWN, OFFERS] = [2.65, .8];
export const FIRST_GUEST = FIRST_STEP + COMES_DOWN + OFFERS;
const PORTERS = [
  { leaves: 0, span: 9, pace: 9.5, stride: 4.9, stop: 8.9, pause: .65 },
  { leaves: 2.1, span: 8.1, pace: 9.9, stride: 4.2, stop: 3.4, pause: .55 },
  { leaves: 4.25, span: 9.8, pace: 8.7, stride: 5.2, stop: 6, pause: .8 },
];
const STRIDE = [0, 2, 3, 1];
const way = samplesOf({ form: 'curve', points: MARKET_WAY });
const length = lengthOf(way);
const stairs = samplesOf({ form: 'curve', points: STEPS });

/** One cell of the walk sheet, with its feet on the ground and in the light of the nearest stall. */
function stepAt([x, y]: Point, size: number, step: number, row: number, column: number, shown: number, right = false) {
  const far = smooth((y - 314) / 14);
  const foot: Point = [x, y + size * .022 * Math.sin(step * TURN * 2)];
  const warmth = (.38 + .62 * smooth(1 - Math.abs(x - HOLLOW[0]) / 28)) * (1 - far);
  return { foot, size: size * (1 - .35 * far), shown, row, column, right, warmth };
}

/** The mouse comes down from within, offers an acorn at the counter and bows. */
function mouseAt(age: number) {
  const down = Math.min(1, age / COMES_DOWN);
  if (down < 1) return stepAt(alongCurve(stairs, down), 5.8, down * 5, POSES.mouse, Math.floor(down * 20) % 4, smooth(down / .24));
  const offer = (age - COMES_DOWN) % 5;
  const column = offer < OFFERS ? 0 : offer < 1.22 ? 1 : offer < 3.1 ? 2 : offer < 3.85 ? 3 : 0;
  return stepAt(STEPS[STEPS.length - 1], 5.8, 0, POSES.offer, column, 1);
}

/** Feet follow the stones. At the bottom of the steps they turn their backs and the light catches their loads. */
export function portersAt(quiet: number) {
  const since = quiet - FIRST_STEP;
  if (since < 0) return [];
  const arrived = [mouseAt(since)];
  PORTERS.forEach(({ leaves, span, pace, stride, stop, pause }, row) => {
    const age = (since - leaves) % 16;
    if (age < 0) return;
    const gone = (age - clamp(age - stop, 0, pause)) * pace;
    const along = gone / length;
    if (along >= 1) return;
    const at = alongCurve(way, along);
    const shown = smooth(along / .07) * smooth((1 - along) / .09);
    // They face us for one step as they round the root, and plant both feet to listen.
    if (age >= stop && age < stop + pause) arrived.push(stepAt(at, span, 0, POSES.listen, row, shown));
    else if (along > .095 && along < .12) arrived.push(stepAt(at, span, gone / stride, POSES.bend, row, shown));
    else {
      const step = gone / stride;
      const column = STRIDE[Math.floor(step * STRIDE.length) % STRIDE.length];
      arrived.push(stepAt(at, span, step, row + (along > .855 ? POSES.back : 0), column, shown, along < .095));
    }
  });
  return arrived;
}
