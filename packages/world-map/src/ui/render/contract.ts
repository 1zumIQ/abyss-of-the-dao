import type { Motes } from '../life/living';

/** Numbers that the layers and the shaders share: how many of a thing there may be, and which one stands for what. */

/** What one frame can hold of each: places whose light plays, flashes, and boats that lie still. */
export const [MOST_EFFECTS, MOST_FLASHES, MOST_RESTING] = [16, 4, 12] as const;
/** How the light of a place plays. */
export const EFFECT = { glow: 1, rays: 2 } as const;

/** How far from its edge, as a share of its width, a window of the maps comes in, and how many that lie over it can spare it the ground they hide. */
export const [WINDOW_EDGE, MOST_COVERS] = [0.06, 8] as const;

/**
 * What a piece is to the maps: the bare ground of a wheel, running water and wakes, open water a boat has left,
 * something solid, a boat with its lamps, what lies behind other things, where the maps go on as if they had never stood there, a spirit that is hardly there,
 * and an isle, which stands in the mist with its foot.
 */
export const LAYER = { ground: 0, runs: 1, water: 2, solid: 3, boat: 4, behind: 5, ghost: 6, isle: 7 } as const;
/** How the mesh of a piece gives way: at its free end, held at its hinge, at both wings, or as a whole, as far as the wind swings it. */
export const MANNER = { bends: 0, stretches: 1, wings: 2, swings: 3 } as const;

/** How many rings a dial may have. */
export const DIAL_RINGS = 5;
/** Joints of the coarse line from which a bolt's light spreads. */
export const JOINTS = 9;
/** How far a plume starts from the middle of its panel, as a share of half its width, which leaves room for it to lean with the wind. */
export const PLUME_FOOT = 0.34;
/** How far to either side a jet lights the air, in halves of its width. */
export const JET_SPREAD = 7;

/** How many of its own lengths something that flies draws out behind it. */
export const STREAK = 5;

/** Surfaces of the Kun in painting order. The signs of the fin numbers give their sides. */
export const KUN_PARTS = { FAR_FIN: -1, FAR_BARBEL: 5, LOWER_RAY: 6, UPPER_RAY: 7, FLUKES: 2, TRUNK: 0, CREST: 3, NEAR_FIN: 1, NEAR_BARBEL: 4 } as const;

/** From the far side of the carp to the near one. Both pairs of fins take their paint from the same leaf. */
export const CARP_PARTS = { FAR: -1, TAIL: 2, DORSAL: 3, BELLY: 4, FLANK: 0, FIN: 1, WHISKER: 5, BARBEL: 6 } as const;

/** The pipeline that draws each shape, and the number it knows it by: sparks are drawn out along their way, sheets tumble. */
export const SHAPES = {
  glow: ['spark', 0], snow: ['spark', 1], ember: ['spark', 2], star: ['spark', 3], wisp: ['spark', 4], sand: ['spark', 5],
  petal: ['sheet', 0], leaf: ['sheet', 1], paper: ['sheet', 2],
} as const satisfies Record<Motes['shape'], readonly ['spark' | 'sheet', number]>;

/**
 * Glints take turns: the ground is cut into squares, blocks of so many squares a side, and in every round each square of a
 * block has a glint of its own time, so that two of them never come up close together. A stride without a common divisor
 * with the number of squares sends them to and fro over the block.
 */
export const GLINTS = { square: 30, block: 4, stride: 7, round: 17 };

/** How far the label of a name and its shadow reach beyond it, in CSS pixels; how round its corners are, and how wide the sheen is that passes over it. */
export const NAME_ROOM = 30;
export const LABEL = { corner: 6, sheen: 80 } as const;
