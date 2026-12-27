import type { Extent, Point } from '@daoyuan/world-map/atlas';

/**
 * What sleeps under 东极青木域: a beast of earth and rock, roughly a deer. The top of its head is the ground, with the forest on it, and a little lake lies where its eye is. The first time that it rises the
 * coast breaks under its foot, and the land never closes over it again: from then on it lies there as a range of bare rock, its chin in the sea. Everything is laid down here as it was painted, in 亿里.
 */

/** How the land over it lies: as nobody ever disturbed it, or as the beast has left it. */
export type Land = 'untouched' | 'changed';

/** The ground that each of its films shows, that the lands it moves over cover, and that where it stands. */
export const FILMED: Extent = [3300, 1022.22, 5966.67, 3300];
export const LANDS: Extent = [3400, 660, 5800, 3294.375];
export const STANDS_ON: Extent = [3480, 1290.31, 5580, 3270];

/** What was filmed of it, and for how many seconds: how it rises out of the untouched ground, how it lies down, and how it rises from where it has slept since. */
export const SCENES = { rise: 10.4, lie: 8, wake: 8 } as const;
export type Scene = keyof typeof SCENES;
/** Frames a second. */
export const FRAMES = 30;

/**
 * Water under a brow, seen from above at a slant: its middle, half its axes, and how far it leans to the south towards the east, in radians. `shore` says how much farther out than that the shore is at every
 * angle, as cosines and sines of one to six times it.
 */
export type Eye = Readonly<{ at: Point; half: Point; leans: number; shore: readonly number[] }>;
/** The lake that is its eye: in the forest over it, in the rock where it sleeps, and high above the land while it stands. */
export const EYES = {
  untouched: { at: [4843.2, 1101.3], half: [81.7, 32.4], leans: 0.033, shore: [-0.004, 0.008, -0.001, -0.004, -0.047, 0.168, 0.039, 0.027, -0.002, -0.004, -0.03, 0.029] },
  changed: { at: [5232.6, 1819], half: [100.8, 20.6], leans: 0.125, shore: [0, 0, -0.001, -0.002, -0.076, 0.021, 0.011, -0.015, -0.02, -0.013, 0.012, -0.021] },
  standing: { at: [5064.7, 2470.6], half: [99.7, 17.7], leans: 0.022, shore: [-0.003, 0.001, -0.001, -0.003, 0.063, 0.047, 0.026, -0.003, -0.013, 0.021, -0.009, 0.018] },
} as const satisfies Readonly<Record<Land | 'standing', Eye>>;

/** Where the crowns on its head are while it stands, from which pollen is shaken off. */
export const CROWNS: readonly Point[] = [
  [4259, 3105], [4444, 3068], [4654, 3073], [4538, 2950], [4777, 2973], [4267, 2908], [4437, 2795], [4870, 3150], [4994, 3150], [5079, 3053], [4870, 2942], [5334, 3004], [5411, 2903], [5427, 2795], [4840, 2720], [4960, 2690],
];
/** The valleys that lead away from it, along which the pollen is carried: north-west and north, to the eastern coast, and south past the great tree. */
export const VALLEYS: readonly (readonly [Point, Point, Point, Point])[] = [
  [[4240, 2180], [3900, 1950], [3480, 1880], [2900, 2050]], [[4300, 1700], [3800, 1300], [3300, 900], [2620, 560]], [[4500, 1240], [4300, 900], [4420, 320], [4330, -560]],
  [[4900, 1250], [4880, 700], [5080, 60], [4820, -900]], [[5200, 1500], [5350, 1150], [5650, 860], [6150, 620]], [[5000, 2100], [5350, 2250], [5800, 2350], [6500, 2500]],
];
/** Where birds roost: a spot of the forest, and how far around it they sit. */
export type Roost = readonly [at: Point, around: Point];
export const ROOSTS: Readonly<Record<Land, readonly Roost[]>> = {
  untouched: [[[4420, 1050], [180, 60]], [[4990, 1290], [150, 50]], [[4180, 1230], [150, 70]], [[5130, 1080], [120, 60]]],
  changed: [[[5030, 2085], [150, 45]], [[4420, 1050], [180, 60]], [[4865, 2550], [70, 30]], [[3700, 1620], [160, 60]]],
};

/** The land over it that rises with its breath: its middle and half its axes. */
export const BREATHES: Readonly<Record<Land, readonly [east: number, north: number, across: number, up: number]>> = { untouched: [4720, 1420, 880, 560], changed: [4560, 1900, 860, 430] };

/** A height that goes through its keys: seconds and 亿里. */
export type Keys = readonly (readonly [time: number, value: number])[];
/**
 * Where the ground moves with the beast: the way of its middle eastwards, how far north that is, how far it reaches to the east and the north, and how high it goes. It swells before the beast breaks
 * through for the first time, gives way once under the weight that lies down on it, and goes along a little as that gets up. The films were made over a ground that moves exactly so,
 * and no number here is rounded, for in the first of them the smallest difference sends the clods another way.
 */
export type Swell = Readonly<{ east: Keys; north: number; reach: Point; high: Keys }>;
const stays = (east: number): Keys => [[0, east], [99, east]];
export const SWELLS: Readonly<Record<Scene, readonly Swell[]>> = {
  rise: [
    { east: stays(4794.53125), north: 1686.5625, reach: [503.90625, 175.78125], high: [[0, 0], [0.3, 0], [1.15, 30.46875], [1.7, 46.875], [2.2, 60.9375], [2.6, 60.9375], [3.3, 39.84375], [4.4, 11.71875], [5.6, 0]] },
    { east: [[0, 4454.6875], [2.4, 4454.6875], [5, 3599.21875], [99, 3599.21875]], north: 1775.625, reach: [222.65625, 98.4375], high: [[0, 0], [2.3, 0], [3, 30.46875], [4.4, 28.125], [5.3, 0]] },
    { east: stays(5228.125), north: 1548.28125, reach: [175.78125, 98.4375], high: [[0, 0], [3, 0], [3.7, 25.78125], [4.2, 28.125], [4.72, 0]] },
  ],
  lie: [{ east: stays(4583.59375), north: 1636.171875, reach: [468.75, 128.90625], high: [[0, 0], [2.9, 0], [3.42, -10.546875], [3.68, 5.859375], [3.98, -2.34375], [4.35, 0]] }],
  wake: [{ east: stays(4583.59375), north: 1636.171875, reach: [468.75, 128.90625], high: [[0, 0], [0.7, 0], [1.28, 7.03125], [1.95, 0], [2.45, -4.6875], [2.85, 2.34375], [3.35, 14.0625], [3.72, 15.234375], [4.08, -3.515625], [4.35, 0]] }],
};
/** The most of them that one scene has. */
export const MOST_SWELLS = 3;
