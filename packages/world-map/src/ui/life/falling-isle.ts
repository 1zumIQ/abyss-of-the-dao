import type { Point } from '@daoyuan/world-map/atlas';
import { LIP, STEP } from '../art/falling-isle';
import { chance, sample, smooth, TURN } from '../math';

export const ROUND = 9.6;
const THROUGH = 3.9;
/** The current has it, and it hangs still in the spray. */
const CAUGHT = 6.52;
const DEGREE = TURN / 360;

/** A single unbroken fall. The last key is one turn and one fold below the first.
 * Seconds, east, north, clockwise roll and the angle at which we see the paving. */
const FALL = [
  [0, 0, 0, 0, 23], [1.32, -.16, .39, -1, 24], [1.91, -.11, .2, 1, 23],
  [2.18, .04, .42, -3, 22], [2.44, .46, -.46, 8, 20], [2.91, 1.41, -5.04, 44, 12],
  [3.45, 2.53, -15.24, 110, 26], [THROUGH, ...LIP, 186, 39],
  // Draw the catch relative to the perch, then lay it below the gate so velocity runs through the cut.
  ...[
    [4.25, .41, 4.28, -102, 42], [4.55, .54, -1.93, -35, 31],
    [4.79, .37, -3.51, -1, 18], [5.07, .08, -1.88, 11, 16],
    [5.62, -.29, .89, -4, 26], [CAUGHT, -.21, -.14, 1, 22],
    [7.66, .12, -.66, .8, 23], [ROUND, 0, 0, 0, 23],
  ].map(([t, x, y, roll, pitch]) => [t, x - STEP[0], y - STEP[1], roll + 360, pitch]),
];

function falling(t: number) {
  const [, x, y, roll, pitch] = sample(FALL, t);
  return { x, y, roll: roll * DEGREE, pitch: pitch * DEGREE };
}

/** The chips are held loosely under the stone. They lose their footing one by one and arrive in the mist first. */
const CHIPS = [
  [-3.64, -3.14, 1.68, 1.03], [2.27, -5.24, 1.87, .73], [4.64, -3.08, 1.13, .52],
  [-4.85, -2.14, .72, .84], [-1.32, -4.5, .69, .36], [.68, -3.67, .47, .68],
  [3.58, -4.21, .46, .85], [-3.22, -2.47, .51, .94],
];
export function fallAt(age: number) {
  const time = age % ROUND;
  const island = falling(time);
  const chips = CHIPS.map(([dx, dy, size, lead], i) => {
    const early = time + lead;
    const t = early % ROUND;
    const { x, y, roll } = falling(t);
    const away = smooth((t - 2) / 1.74) * smooth((5.96 - t) / 1.63);
    const wave = Math.sin(t * TURN * 4 / ROUND + i);
    return {
      x: x + dx * (1 + .54 * away) + wave * .14 - (early < ROUND ? 0 : STEP[0]),
      y: y + dy + .32 * wave + away * (chance(i, 8) - .5) * 4 - (early < ROUND ? 0 : STEP[1]),
      angle: i + roll * (i % 2 ? 2 : -3) + wave * .27, size,
    };
  });
  // When the current catches the stone, the silk carries on past it, then blows back.
  const hurry = smooth((time - 2.25) / 1.42) * smooth((5.08 - time) / .56)
    - .33 * smooth((time - 4.76) / .38) * smooth((5.72 - time) / .52);
  const lift = smooth((time - 1.02) / .8) * smooth((2.26 - time) / .19)
    + smooth((time - 4.49) / .28) * smooth((5.87 - time) / .93);
  return { island, chips, hurry, lift, crossing: time - THROUGH, caught: time > CAUGHT };
}

/** Roll about the falling centre. Pitch brings the back of the ledge into view and foreshortens the lamp. */
export function turnAbout(x: number, y: number, angle: number, pitch = 0) {
  const [c, s, high, deep] = [Math.cos(angle), Math.sin(angle), Math.cos(pitch), Math.sin(pitch)];
  return (east: number, up: number, near = 0): Point => {
    const v = up * high - near * deep;
    return [x + c * east + s * v, y + c * v - s * east];
  };
}
