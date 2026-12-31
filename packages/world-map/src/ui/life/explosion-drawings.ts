import type { Point } from '@daoyuan/world-map/atlas';
import { CELS } from '../art/explosion-cels';

/** The sword in a drawing: the spot by which she holds it, which way it points, in radians from the right upwards, whether it stands in the ground, and whether it is behind her. */
type Held = Readonly<{ at: Point; turn: number; planted: boolean; behind: boolean }>;
/**
 * One of her drawings: where it lies on its sheet and where in there the middle between her feet is, in pixels of the sheet, and from that middle in 亿里 where things are held on her: the knot of her hair and which way that leaves it, her
 * belt at the hip and how far her back leans to the right, the sword, and the hands that hold it.
 */
export type Cel = Readonly<{ quiet: boolean; box: readonly [left: number, top: number, wide: number, high: number]; foot: Point; knot: Point; hair: number; belt: Point; leans: number; sword?: Held; hands: readonly Point[] }>;

const ROW = 20;
let cels: readonly Cel[] | undefined;

function unpacked(): readonly Cel[] {
  const numbers = new Int16Array(Uint8Array.from(atob(CELS.packed.join('')), (byte) => byte.charCodeAt(0)).buffer);
  return Array.from({ length: numbers.length / ROW }, (_, index) => {
    const row = numbers.subarray(index * ROW, (index + 1) * ROW);
    const [knotX, knotY, hair, beltX, beltY, leans, x, y, turn, nearX, nearY, farX, farY] = Array.from(row.subarray(6, 19), (value) => value / CELS.steps);
    const flags = row[19];
    const hands: Point[] = [[nearX, nearY], [farX, farY]];
    return {
      quiet: index < CELS.quiet, box: [row[0], row[1], row[2], row[3]], foot: [row[4] / 8, row[5] / 8], knot: [knotX, knotY], hair, belt: [beltX, beltY], leans,
      ...((flags & 16) > 0 && { sword: { at: [x, y], turn, planted: (flags & 8) > 0, behind: (flags & 4) > 0 } }), hands: hands.filter((_hand, which) => flags & (which + 1)),
    };
  });
}
export const celOf = (index: number): Cel => (cels ??= unpacked())[index];

/** Where the drawings of each sheet begin. */
export const { wait: WAITS, heave: HEAVES, hoist: HOISTS, rear: REARS, lunge: LUNGES, stride: STRIDES, strike: STRIKES, brace: BRACES, proud: PROUD, limp: LIMP, rises: RISES, raises: RAISES } = CELS.sheets;
