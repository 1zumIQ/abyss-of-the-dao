import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** The top of the sword heap. Everything of the duel is measured east and up from there, in 亿里. */
export const HEAP: Point = [-1549, 37];

/** The outline of the heap: the point of its largest sword, east and up from its top, by how much it falls to both sides for each 亿里, and so far below that no sky shows between the swords any more. */
export const SLOPES = { crest: [2, 34], falls: 1.05, closed: 24 } as const;

/** The great blade that leans against the cliff west of the sword heap, from where it enters the ground up to its pommel. */
const blade: readonly Point[] = [[-1632, 28], [-1627.5, 27], [-1617, 50], [-1618.5, 54], [-1622, 53.5]];
export const DUEL = { place: 'jianzhong', meantFrom: 40, ...outlineOf(blade) } as const;

/** The ground that the red dusk reaches, and how many pixels wide and high the maps of it are. */
export const DUSK: Extent = [-1740, -75, -1380, 150];
export const DUSK_SIZE = [2560, 1600] as const;

/**
 * The weapons lie on their sheet with the point to the right: so many pixels to an 亿里, so much room before the pommel and beyond the point, in 亿里, and how far their relief can stand out from the middle. Each cell is told by its
 * north-west corner and its size in pixels.
 */
export const ARMS = {
  size: [1280, 1920], fine: 25, rim: .5, high: 1.6,
  cells: {
    great: [0, 0, 900, 360], rusty: [900, 0, 340, 80], grey: [900, 80, 380, 140], brass: [0, 360, 600, 190], olive: [600, 360, 520, 140], brown: [0, 550, 600, 160], dark: [600, 550, 550, 140],
    tassel: [0, 710, 720, 230],
    king: [0, 940, 1180, 280], spear: [0, 1220, 860, 130], halberd: [0, 1350, 710, 220], sword: [710, 1350, 560, 140], axe: [0, 1570, 580, 310], late: [580, 1570, 610, 160], sabre: [580, 1730, 540, 140],
  },
} as const;

/**
 * Painted dust. Four forms stand side by side in every row of the sheet, on the lower edge of it: bursts, jets of sand and pieces of a rolling front. Of the first two the first leans to the left and the second to the right.
 * `rows` is how high each row is, and a form at its usual size has so many pixels to an 亿里.
 */
export const DUST = { size: [1536, 752], rows: [208, 400, 144], fine: 14 } as const;

/** The burning clouds behind the heap: the ground that they hang over, and how many pixels wide and high their picture is. */
export const SKY = { over: [HEAP[0] - 17, HEAP[1] - 8.5, HEAP[0] + 133, HEAP[1] + 111.5], size: [960, 768] } as const satisfies Readonly<{ over: Extent; size: readonly number[] }>;
/** Dry brush strokes, one under the other, each loaded at its left end: full, half dry, swelling, in fine strands, pressed along its upper edge, two side by side, in dashes, and the last breath of paint. */
export const STROKES = { size: [1024, 576], bands: 8 } as const;

/** The ground on which each of the eight swords stands, without it: so many pixels to an 亿里, and where each piece of the ground lies on the sheet, from its north-west corner. */
export const BARE = {
  size: [512, 528], fine: 12,
  grounds: {
    great: [-1630, 27.5, -1618, 53], tassel: [-1612, -31.5, -1600, -7], brown: [-1639.5, -30, -1632, -10], brass: [-1664, -26.5, -1653, -8],
    dark: [-1629, -7.5, -1621, 10.5], grey: [-1632.5, -.5, -1626, 15], olive: [-1617, 6, -1610, 23], rusty: [-1630, -7, -1626, 3.5],
  },
  corners: { great: [0, 0], tassel: [144, 0], brown: [288, 0], brass: [378, 0], dark: [0, 306], grey: [96, 306], olive: [174, 306], rusty: [258, 306] },
} as const satisfies Readonly<{ size: readonly number[]; fine: number; grounds: Readonly<Record<string, Extent>>; corners: Readonly<Record<string, Point>> }>;
