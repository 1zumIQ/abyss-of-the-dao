import type { Point } from '@daoyuan/world-map/atlas';
import { clamp, mix, sample, smooth, TURN } from '../math';

/** The notch in the sunlit ridge south of the buried city. East and north from here, in 亿里. */
export const PASS: Point = [-2340, -1220];
const VALLEY = [
  [-180, -35], [-132, -23], [-111, -10], [-88, 7.3], [-79, 9], [-52, 10.3], [-27, 6.2],
  [2, 2.8], [31, .6], [53, .82], [70, -4.8], [87, -16], [105, -34], [150, -49],
];
const sandAt = (east: number) => sample(VALLEY, east)[1];

/** The stroke drives the boat, then the wind checks it while he reaches forward again. */
const [BEAT, STRIDE, PUSH] = [2.46, 22, .56];
const advance = (phase: number) => STRIDE * (.51 * phase + .49 * smooth(phase / PUSH));

/** A blade planted on the near side stays in the same patch of sand through the drive.
 * On the recovery his hands slide down the shaft. When startled he lifts it clear and lays it along the gunwale. */
function oar(x: number, phase: number, pull: number, stow: number, on: (u: number, v: number) => Point) {
  const swing = smooth((phase - PUSH) / (1 - PUSH));
  const lift = Math.sin(Math.PI * swing);
  const bite = smooth(phase / .09) * smooth((PUSH - phase) / .09) * (1 - pull);
  const east = x + advance(phase) - 7.9 - STRIDE * swing;
  const surface = sandAt(east) - 2.5;
  const north = surface - 1.5 * bite + 6.4 * lift;
  const reach = 21.7 - 6.3 * lift;
  const hand = x + 2.8 + 2.8 * Math.cos(phase * TURN);
  const angle = Math.asin((hand - east) / reach);
  // Turn first, then lower the hands. Otherwise the tip digs in again as it swings through vertical.
  const [u, v] = on(10.8, 6.6);
  const [bow, rail] = on(-11.8, 5.2);
  const tilt = mix(angle, Math.atan2(u - bow, v - rail), stow);
  const lower = stow * stow;
  const rise = mix(north + reach * Math.cos(angle), on(hand - x, 18.6)[1], pull) + 1.8 * Math.sin(Math.PI * stow);
  const high: Point = [mix(hand, u, stow), mix(rise, v, lower)];
  const grip = mix(mix(reach, 15.6, pull), 22.6, lower * stow);
  const at = (along: number, across = 0): Point => [
    high[0] + (along - grip) * Math.sin(tilt) + across * Math.cos(tilt),
    high[1] + (along - grip) * Math.cos(tilt) - across * Math.sin(tilt),
  ];
  return { at, high, low: at(grip - 5.8), bite, east, surface };
}

/** The two ends of a crossing are behind rock. An approach interrupts any stroke, including the return. */
export function skiffAt(time: number, noticed?: number) {
  const age = noticed === undefined ? 0 : time - noticed;
  const pull = smooth((age - .12) / .56);
  const stow = smooth((age - .51) / 1.02);
  const sink = smooth((age - 1.39) / 4.35);
  const close = smooth((age - 3.4) / 5.8);
  const speed = Math.exp(-age / .38);
  const strokes = ((noticed ?? time) + .38 * (1 - speed)) / BEAT % 12;
  const phase = strokes % 1;
  const x = 103 - STRIDE * Math.floor(strokes) - advance(phase);
  const y = sandAt(x);
  const slope = clamp((sandAt(x + 18) - sandAt(x - 18)) / 36, -.17, .2);
  const sand = (u: number, v = 0): Point => [x + u, y + u * slope + v];
  const wake = (u: number) => mix(y + u * slope, sandAt(x + u), smooth((u - 6) / 28));
  const drive = Math.sin(phase * TURN - .92) * (1 - pull);
  const pitch = slope + .027 * drive + .09 * Math.sin(Math.PI * sink);
  const heave = .24 * drive - .72 - 18 * sink;
  const on = (u: number, v: number): Point => [x + u, y + u * pitch + heave + v];
  const lean = mix(2.5 + 1.95 * drive, 3.7, stow);
  const hip = 11.1 - .94 * drive - 2.9 * stow;
  const shoulder = on(8.8 - lean, hip + 4.9 - .42 * lean);
  return { time, x, y, slope, sand, wake, speed, drive, hip, shoulder, stow, sink, close, on, oar: oar(x, phase, pull, stow, on) };
}
