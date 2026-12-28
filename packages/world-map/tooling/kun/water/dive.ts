import traced from './crown.json';
import { crownOf } from './crown';
import type { Sea } from './sea';
import { sheet, type Strand, type Told } from './sheet';
import { bundleAlong, fingersOn, sheetsOf, tongueAlong, type Middle } from './tongues';

/** The great crown of the design is born round the Kun and opens towards the far side. What swells is its near side: it has to be there at once, for it covers where the Kun goes in. */
const opens = { middle: [16, -14], from: 0.4 } as const;
const { broad, bundle } = sheetsOf(traced, {
  life: (late = 0, comes = 9.74 + late) => [comes, 10.86 + 0.6 * late, 11.1 + 0.6 * late, 12.35 + late], lags: 0.05, north: 1000, opens, curls: 0.6, grows: 0.34,
});

/** Before that a small one opens where its head goes in. */
const first = crownOf({
  middle: [52, -6], radius: 292, from: 0.24, life: [9.6, 10.04, 10.08, 10.56], high: 215, leans: 32, tongues: 14, higher: [1, 1.8], curls: [40, 130], order: -320, seed: 4000,
});

/** The wall behind it, and the tongues that rise out of that. */
const wallRight = broad('wallRight', { late: -0.03, lace: 0.7, merges: [60, 40], foot: 0.14, foam: 0.35, order: -708, seed: 12 });
const backMiddle = broad('backMiddle', { torn: 0.32, lace: 0.8, sides: [14, 14], merges: [40, 40], foot: 0.2, order: -700, seed: 1 });
const rightTongue = broad('rightTongue', { torn: 0.4, lace: 0.8, merges: [40, 40], foot: 0.2, order: -690, seed: 2 });
const leftWall = broad('leftWall', { torn: 0.42, lace: 0.8, merges: [40, 20], foot: 0.2, order: -685, seed: 3 });
const secondTongue = broad('secondTongue', { late: 0.05, torn: 0.44, lace: 0.6, sides: [10, 0], merges: [0, 70], foot: 0.2, order: -680, seed: 4 });
const bigTongue = broad('bigTongue', { lace: 0.6, sides: [0, 10], merges: [60, 0], foot: 0.2, order: -670, seed: 5 });
const backSweep = broad('backSweep', { late: 0.04, torn: 0.4, lace: 0.8, sides: [10, 0], merges: [0, 80], foot: 0.2, order: -660, seed: 6 });

/** The wall before it, round which the water runs. */
const nearRight = broad('nearRight', { swells: true, torn: 0.4, lace: 0.4, sides: [9, 0], merges: [0, 60], foot: 0.16, foam: 0.3, stands: true, north: 60, near: true, order: 20, seed: 8 });
const nearLeft = broad('nearLeft', { swells: true, torn: 0.34, lace: 0.4, sides: [9, 0], merges: [0, 80], foot: 0.16, foam: 0.4, stands: true, north: 300, near: true, order: 24, seed: 9 });

/** When the crown has broken the sea shoots up where the Kun went down: in a second crown, narrow and tall, which flares and breaks at its top like a flower. Lower ones lie round it and lean farther out. */
const burst = [
  ...crownOf({
    middle: [-10, 40], radius: 170, from: 0.5, life: [12.02, 12.98, 13.1, 14.3], high: 480, leans: 21, tongues: 17, higher: [0.7, 1.75], curls: [50, 160], closed: 0.9, order: 100, seed: 6300,
  }),
  ...crownOf({
    middle: [-10, 40], radius: 235, from: 0.45, life: [12.06, 12.84, 12.96, 13.95], high: 210, leans: 40, tongues: 15, higher: [0.8, 1.9], curls: [50, 150], closed: 0.7, order: 104, seed: 6800,
  }),
];
type Jet = Omit<Told, 'strands' | 'north' | 'life'> & Readonly<{ comes: number; late: number }>;
const jet = (strands: readonly Strand[], { comes, late, ...told }: Jet) => sheet({
  strands, north: 40, life: [comes, 13.05 + late, 13.24 + 0.8 * late, 14.5 + 0.5 * late], lace: 0.3, runs: 170, ...told,
});
/** Its heart is torn off soon, and out of that go three slender jets that part in the air. */
const heart = jet([
  [[-150, 20, 0.42], [-96, 130, 0.5], [-66, 260, 0.56], [-58, 390, 0.6], [-72, 500, 0.64]],
  [[-70, 0, 0.34], [-40, 130, 0.4], [-26, 280, 0.44], [-26, 430, 0.5], [-36, 570, 0.56]],
  [[10, -6, 0.3], [10, 130, 0.34], [8, 285, 0.4], [4, 440, 0.46], [-4, 590, 0.54]],
  [[90, 0, 0.34], [58, 130, 0.4], [42, 280, 0.46], [34, 430, 0.5], [30, 560, 0.56]],
  [[160, 20, 0.42], [108, 130, 0.48], [80, 260, 0.54], [70, 385, 0.58], [78, 490, 0.62]],
], { comes: 12.24, late: 0.02, torn: 0.7, sides: [0, 0], merges: [26, 26], foot: 0.1, curls: 0.55, grows: 0.55, order: 99, seed: 5000 });
const jets = ([
  { late: 0.12, order: 99.4, seed: 5040, middle: [
    [-20, 60, 0.46, 116], [-14, 220, 0.5, 86], [-18, 400, 0.56, 66], [-38, 580, 0.62, 52], [-82, 740, 0.68, 41], [-146, 860, 0.74, 32], [-216, 924, 0.78, 23], [-276, 926, 0.76, 14], [-312, 894, 0.7, 5],
  ] },
  { late: 0.04, order: 99.2, seed: 5060, middle: [
    [22, 60, 0.46, 104], [36, 200, 0.52, 76], [62, 350, 0.58, 56], [104, 490, 0.64, 44], [166, 602, 0.7, 34], [240, 664, 0.76, 25], [304, 662, 0.74, 15], [338, 626, 0.66, 5],
  ] },
  { late: -0.02, order: 99.6, seed: 5080, middle: [
    [-52, 60, 0.44, 88], [-84, 180, 0.5, 62], [-134, 304, 0.58, 46], [-204, 398, 0.66, 35], [-280, 440, 0.72, 24], [-342, 428, 0.7, 14], [-372, 392, 0.62, 5],
  ] },
] as const satisfies readonly Readonly<{ late: number; order: number; seed: number; middle: Middle }>[]).flatMap(({ late, order, seed, middle }) => (
  bundleAlong(middle, 3, seed).map((each, index) => jet(tongueAlong(each), {
    comes: 12.26 + 0.02 * index, late: late + 0.03 * index, torn: 0.5, sides: [4, 0], merges: [0, 16], foot: 0.12, curls: 0.45, grows: 0.3, order: order + 0.01 * index, seed: seed + index,
  }))));

/** The sea of the dive. */
export default {
  sheets: [
    ...first,

    // The far side, seen from within: one wall all round, and out of it tongues, each with the tendrils in which it ends.
    broad('wallLeft', { late: -0.03, lace: 0.7, merges: [40, 60], foot: 0.14, foam: 0.35, order: -710, seed: 11 }), wallRight,
    backMiddle, ...fingersOn(backMiddle, { many: 4, long: [40, 120], wide: [9, 20], bends: [-140, 140], seed: 100 }),
    rightTongue, ...fingersOn(rightTongue, { many: 4, long: [30, 120], wide: [9, 20], bends: [-150, 60], seed: 120 }),
    broad('rightInner', { torn: 0.5, merges: [40, 30], foot: 0.42, light: -0.05, north: 420, order: -684, seed: 7 }),
    leftWall, ...fingersOn(leftWall, { many: 4, long: [30, 120], wide: [9, 20], bends: [-40, 150], seed: 140 }),
    secondTongue, ...fingersOn(secondTongue, { many: 6, along: [0, 0.7], long: [24, 90], wide: [8, 18], bends: [30, 160], seed: 160 }),
    ...bundle('wisp', 1, { on: secondTongue, lace: 0.5, order: -679, seed: 230 }), ...bundle('curl1', 3, { on: secondTongue, lace: 0.5, order: -678.5, seed: 225 }), ...bundle('curl2', 2, { on: secondTongue, lace: 0.5, order: -678, seed: 228 }),
    bigTongue, ...fingersOn(bigTongue, { many: 7, long: [24, 100], wide: [8, 20], bends: [20, 130], seed: 180 }),
    ...bundle('tip1', 3, { on: bigTongue, lace: 0.5, order: -668, seed: 240 }), ...bundle('tip2', 2, { on: bigTongue, lace: 0.5, order: -667, seed: 250 }),
    ...bundle('crest4', 3, { on: backMiddle, lace: 0.5, order: -662, seed: 210 }), ...bundle('crest5', 2, { on: backMiddle, lace: 0.5, order: -662, seed: 220 }),
    backSweep, ...fingersOn(backSweep, { many: 9, long: [30, 130], wide: [9, 22], bends: [-20, 150], seed: 200 }),
    ...bundle('crest1', 3, { on: backSweep, lace: 0.5, order: -658, seed: 260 }), ...bundle('crest2', 2, { on: backSweep, lace: 0.5, order: -657, seed: 270 }), ...bundle('crest3', 2, { on: backSweep, lace: 0.5, order: -656, seed: 280 }),
    ...bundle('right1', 3, { on: rightTongue, lace: 0.5, order: -655, seed: 290 }), ...bundle('right2', 2, { on: rightTongue, lace: 0.5, order: -654, seed: 300 }), ...bundle('right3', 2, { on: rightTongue, lace: 0.5, order: -653, seed: 310 }), ...bundle('right4', 2, { on: wallRight, lace: 0.5, order: -652, seed: 320 }),
    ...bundle('left1', 3, { on: leftWall, lace: 0.5, order: -651, seed: 330 }), ...bundle('left2', 3, { on: leftWall, lace: 0.5, order: -650, seed: 340 }), ...bundle('left3', 2, { on: leftWall, lace: 0.5, order: -649, seed: 350 }),

    // Its near side, seen from without, whose water runs round before it turns up, and the low water round its foot.
    broad('skirt', { late: -0.06, comes: 9.62, opens: { ...opens, from: 0.38 }, swells: true, merges: [0, 170], foot: 0.3, foam: 0.25, lies: true, north: 0, near: true, order: 18, seed: 13 }),
    ...bundle('farRight4', 2, { on: nearRight, lace: 0.5, near: true, order: 19, seed: 370 }),
    nearRight,
    ...bundle('farRight1', 3, { on: nearRight, lace: 0.5, near: true, order: 21, seed: 380 }), ...bundle('farRight2', 3, { on: nearRight, lace: 0.5, near: true, order: 22, seed: 390 }), ...bundle('farRight3', 2, { on: nearRight, lace: 0.5, near: true, order: 23, seed: 400 }),
    nearLeft,
    ...bundle('nearFoot', 2, { on: nearLeft, lace: 0.5, near: true, order: 24.2, seed: 410 }), ...bundle('nearLow', 2, { on: nearLeft, lace: 0.5, near: true, order: 24.4, seed: 420 }), ...bundle('nearMid', 2, { on: nearLeft, lace: 0.5, near: true, order: 24.6, seed: 430 }),
    ...bundle('nearLong', 3, { on: nearLeft, lace: 0.5, near: true, order: 27, seed: 440 }),

    ...burst, heart, ...fingersOn(heart, { many: 6, v: [0.5, 0.84], long: [50, 150], wide: [10, 24], bends: [-90, 90], seed: 5300 }), ...jets,
  ],
  sprays: [
    { off: bigTongue, many: 50, fast: [60, 340], seed: 700 }, { off: backSweep, many: 70, fast: [80, 380], seed: 800 }, { off: secondTongue, many: 50, fast: [60, 340], seed: 900 },
    { off: rightTongue, many: 50, fast: [60, 340], seed: 1000 }, { off: leftWall, many: 40, fast: [60, 320], seed: 1100 }, { off: backMiddle, many: 40, fast: [80, 340], seed: 1200 },
    { off: heart, many: 60, fast: [120, 520], seed: 1300 }, ...jets.map((off, index) => ({ off, many: 22, fast: [60, 360], seed: 1320 + 30 * index } as const)),
    ...burst.filter(({ ring }) => ring).map((off, index) => ({ off, many: 14, fast: [80, 420], seed: 1400 + 20 * index } as const)),
  ],
  pools: [
    // The pit that it leaves, the shoulder of water that is pushed up round that, and the swells that go out from there.
    {
      middle: [60, 385], life: [9.55, 9.85, 14.6, 17], reach: [560, 1350], strong: 0.94, chops: 15,
      swells: { life: [9.6, 10.2, 11.6, 14.2], from: 130, leaves: 10.55, fast: 300, high: 112, apart: 270, ahead: 430, behind: 430 },
      foam: { life: [11.1, 12.15, 15.2], from: 706, to: 0 },
      pit: { life: [9.6, 10.86, 11.3, 12.2], reach: [90, 706], sinks: 430, deepest: [10, 90], runs: 250, lip: 130, opens: [16, -14], closes: [-10, 40] },
    },
    // Where it has closed the sea swells up for the burst, and that sends out swells of its own.
    {
      middle: [-6, 20], life: [11.8, 12.4, 14.9, 17], reach: [680, 1080], strong: 0.88, chops: 15,
      swells: { life: [12.1, 12.8, 14.6, 17], from: 215, leaves: 12.5, fast: 250, high: 105, apart: 230, ahead: 240, behind: 430 },
      mound: { life: [11.85, 12.35, 12.8, 13.7], high: 190, wide: 230 }, foam: { life: [12.9, 13.9, 16.6], from: 470, to: 60 },
    },
  ],
  mists: [
    { middle: [-60, 330], wide: [330, 260], drifts: [-26, 20], life: [12.7, 13.4, 15], strong: 0.4, light: 0.46, order: 98 },
    { middle: [-10, 20], wide: [470, 170], drifts: [0, 34], life: [12.2, 12.95, 14.9], strong: 0.62, light: 0.5, order: 1500 },
  ],
} satisfies Sea;
