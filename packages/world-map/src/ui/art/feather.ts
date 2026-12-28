import type { Point } from '@daoyuan/world-map/atlas';
import { outlineOf, studied, under } from './ground';

/** The first bend past the stairs. Pixels of the close painting, measured from the resting feather. */
const [width, height, scale] = [1536, 1024, 56];
const centre = [822, 422] as const;
const east = 815.5 + (centre[0] - width / 2) / scale;
const north = 10_781 + (height / 2 - centre[1]) / scale;
export const onBend = studied([east, north], [0, 0], scale);

const finger = (joints: readonly [Point, Point, Point, Point], angles: readonly [number, number, number], radius: number, start: number) => (
  { joints, angles, radius, start }
);
const hand = {
  left: 16, top: 231, width: 224, height: 160, columns: 8, rows: 8, density: .75,
  // Knuckles to fingertips, far to near. The little finger folds first, the index finger last.
  fingers: [
    finger([[137, 346], [102, 335], [78, 317], [61, 304]], [93, 169, 247], 8.8, .31),
    finger([[132, 355], [91, 343], [66, 324], [47, 316]], [78, 177, 261], 9.7, .18),
    finger([[132, 362], [96, 354], [72, 337], [53, 331]], [68, 173, 257], 9.5, .09),
    finger([[145, 370], [115, 364], [98, 352], [83, 346]], [57, 170, 239], 7.9, 0),
  ],
} as const;
const sage = { left: -180, top: -84, width: 1536, height: 1024, size: .25 };
const wide = hand.width * hand.columns * hand.density;

export const FEATHER = {
  place: 'xuanming', meantFrom: 10,
  // The two ends of the quill describe a shallow ellipse as the current turns it.
  ...outlineOf(Array.from({ length: 16 }, (_, i) => onBend(118 * Math.cos(i * Math.PI / 8), 82 * Math.sin(i * Math.PI / 8)))),
  width, height, centre, scale,
  bend: under([onBend(-centre[0], -centre[1]), onBend(width - centre[0], height - centre[1])]),
  eddy: under([onBend(-182, -125), onBend(182, 125)]),
  /** A single sheet. Below the seated figure, the changing hand in pixels of the original portrait. */
  sage, hand, sheet: { wide, high: wide * sage.height / sage.width, cell: [hand.width * hand.density, hand.height * hand.density],
    /** Its pixels to an 亿里. */
    fine: wide * scale / (sage.width * sage.size) },
  abyss: [720, 2160],
} as const;
