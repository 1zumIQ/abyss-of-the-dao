import { TILT } from '@daoyuan/world-map/ui/tooling';
import { crownOf } from './crown';
import traced from './leap.json';
import type { Sea } from './sea';
import { sheet } from './sheet';
import { fingersOn, sheetsOf, tongueAlong } from './tongues';

/** The great waves of the design rise together. */
const { broad, bundle } = sheetsOf(traced, {
  life: (late = 0, comes = 1.95 + late) => [comes, 3.1 + 0.7 * late, 3.45 + 0.7 * late, 4.85 + late], lags: 0.1, north: -200,
});

/** The crown that is thrown up round its head. */
const first = crownOf({
  middle: [-82, -24], radius: 292, from: 0.72, life: [1.5, 2, 2.06, 2.8], high: 225, leans: 30, tongues: 13, higher: [1.05, 1.9], curls: [40, 130], order: -300, seed: 2000,
});

/** Behind it, to the left. */
const mound = broad('mound', { late: -0.12, comes: 1.95, sides: [20, 0], merges: [0, 110], foot: 0.12, foam: 0.6, order: -260, seed: 5 });
const leftHook = broad('leftHook', { sides: [10, 0], merges: [0, 50], order: -230, seed: 6 });
/** The veils that rise along its flank to the far fin, each before the last. */
const outerVeil = broad('outerVeil', { sides: [0, 14], merges: [60, 0], foam: 0.35, light: 0.04, hue: 0.3, near: true, order: 2, seed: 2 });
const thirdVeil = broad('thirdVeil', { torn: 0.5, lace: 0.5, sides: [10, 0], merges: [0, 60], foam: 0.35, light: 0.05, hue: 0.3, near: true, order: 4, seed: 3 });
const secondVeil = broad('secondVeil', { sides: [10, 0], merges: [0, 60], foam: 0.35, light: 0.04, hue: 0.3, near: true, order: 5, seed: 7 });
const firstVeil = broad('firstVeil', { torn: 0.24, sides: [10, 0], merges: [0, 70], foam: 0.45, light: 0.03, north: 20, near: true, order: 6, seed: 8 });
/** Before it: the great hook, a small one to the left, and the wave in front of all. */
const hook = broad('hook', { torn: 0.28, sides: [12, 0], merges: [0, 60], foot: 0.12, foam: 0.6, near: true, order: 20, seed: 4 });
const smallHook = broad('smallHook', { sides: [10, 0], merges: [0, 40], foot: 0.12, foam: 0.6, lies: true, north: -270, near: true, order: 28, seed: 10 });
const frontCrest = broad('frontCrest', {
  comes: 2.15, opens: { middle: [-120, -240], from: 0.3 }, swells: true, lace: 0.4, sides: [7, 20], foot: 0.25, foam: 0.7, lies: true, north: -520, near: true, order: 44, seed: 13,
});

/** Where its far fluke leaves the sea that foams along all its length. */
const lifted = sheet({
  strands: [
    [[30, -150, 0.5], [180, -170, 0.58], [330, -188, 0.64], [480, -214, 0.62], [610, -262, 0.6], [700, -320, 0.5]],
    [[20, -206, 0.36], [180, -226, 0.4], [330, -244, 0.46], [480, -270, 0.42], [610, -308, 0.44], [690, -348, 0.4]],
    [[30, -262, 0.2], [190, -282, 0.22], [340, -298, 0.2], [480, -322, 0.2], [600, -348, 0.22], [670, -374, 0.22]],
  ],
  north: -640, life: [2.74, 3.46, 3.66, 4.45], opens: { middle: [120, -190], from: 0.5 }, swells: true, torn: 0.5, lace: 0.5, sides: [8, 0], merges: [0, 60], foot: 0.2, foam: 0.6, lies: true, near: true, order: 12, seed: 19,
});

/** The last crown, out of which its flukes come, and the thin veils of water that they pull up with them. */
const last = crownOf({
  middle: [-70, -150], radius: 172, from: 0.5, life: [3.86, 4.42, 4.46, 5.12], high: 88, leans: 38, tongues: 10, higher: [0.8, 2.7], curls: [60, 160], order: 200, seed: 3000,
});
const pulled = ([
  [[150, -90, 0.4, 90], [196, -10, 0.46, 74], [228, 90, 0.52, 50], [240, 190, 0.6, 30], [238, 280, 0.66, 14]],
  [[330, -70, 0.4, 80], [368, -10, 0.46, 62], [392, 60, 0.52, 42], [402, 140, 0.6, 24], [400, 205, 0.66, 10]],
  [[-130, -120, 0.42, 84], [-152, -50, 0.48, 66], [-184, 30, 0.54, 44], [-222, 100, 0.6, 26], [-262, 150, 0.66, 10]],
  [[20, -110, 0.4, 70], [44, -30, 0.46, 56], [54, 60, 0.52, 36], [48, 150, 0.6, 16]],
] as const).map((middle, index) => sheet({
  strands: tongueAlong(middle), north: middle[0][1] / TILT - 20, life: [3.95 + 0.06 * index, 4.5 + 0.04 * index, 4.54 + 0.04 * index, 5.02],
  torn: 1.25, lace: 0.9, sides: [4, 0], merges: [0, 30], foot: 0.2, foam: 0.6, curls: 0.4, grows: 0.3, near: true, order: 210 + index, seed: 3100 + 7 * index,
}));

/** The sea of the leap. */
export default {
  sheets: [
    ...first,

    broad('moundFace', { merges: [40, 40], foot: 0.2, foam: 0.1, order: -270, seed: 16 }), mound,
    ...bundle('leftHigh', 4, { on: leftHook, order: -240, seed: 31 }), ...bundle('leftLow', 3, { on: leftHook, order: -238, seed: 132 }), ...bundle('leftFar', 3, { on: leftHook, order: -236, seed: 233 }),
    leftHook, ...fingersOn(leftHook, { many: 7, along: [0, 0.8], long: [30, 90], wide: [10, 22], bends: [40, 130], seed: 500 }), ...bundle('leftFoam', 4, { comes: 2.3, foam: 1, order: -225, seed: 334 }),

    // The bowl of water before it, which spreads from under the first crown.
    broad('bowl', { life: [1.5, 2.79, 3.6, 4.95], opens: { middle: [-82, -50], from: 0.4 }, swells: true, torn: 0.34, lace: 0.7, merges: [40, 150], foot: 0.2, foam: 0.6, light: 0.03, lies: true, near: true, order: 0, seed: 14 }),

    broad('veils', { torn: 0.42, merges: [30, 30], foot: 0.2, foam: 0.2, light: 0.03, near: true, order: 0.5, seed: 15 }),
    ...bundle('rightHigh', 3, { on: outerVeil, near: true, order: 1, seed: 436 }), ...bundle('rightSmall', 2, { on: outerVeil, near: true, order: 1.5, seed: 537 }),
    outerVeil, ...fingersOn(outerVeil, { many: 5, v: [0.6, 0.84], long: [50, 160], wide: [10, 24], bends: [-60, 90], seed: 520 }), ...bundle('fourthVeil', 3, { on: outerVeil, near: true, order: 3, seed: 635 }),
    thirdVeil, ...fingersOn(thirdVeil, { many: 5, v: [0.6, 0.84], long: [60, 180], wide: [10, 24], bends: [-90, 60], seed: 540 }),
    secondVeil, ...fingersOn(secondVeil, { many: 5, v: [0.66, 0.88], long: [50, 130], wide: [10, 26], bends: [-40, 150], seed: 560 }),
    firstVeil,
    // This one covers where the far fin comes out of the sea.
    broad('finVeil', { life: [1.8, 2.24, 2.5, 3.15], sides: [8, 0], merges: [0, 50], foot: 0.22, north: 120, near: true, order: 7, seed: 18 }),
    broad('lowBand', { torn: 0.5, merges: [70, 30], foot: 0.12, brush: 1.7, north: -260, near: true, order: 8, seed: 9 }),
    ...bundle('rightWisp', 2, { on: outerVeil, near: true, order: 8.5, seed: 738 }), ...bundle('rightRag', 4, { on: outerVeil, near: true, order: 9, seed: 839 }),
    ...bundle('rightHook', 5, { comes: 2.2, foam: 0.8, near: true, order: 10, seed: 940 }),
    lifted,

    broad('hookFace', { comes: 2.36, torn: 0.62, merges: [30, 60], foot: 0.2, foam: 0.1, light: -0.03, near: true, order: 5.5, seed: 17 }),
    hook, ...fingersOn(hook, { many: 11, along: [0, 0.85], long: [30, 110], wide: [10, 26], bends: [-150, -50], seed: 580 }),
    ...bundle('leftFoot', 4, { comes: 2.2, north: -320, near: true, order: 24, seed: 1041 }),
    smallHook, ...fingersOn(smallHook, { many: 8, along: [0, 0.8], long: [24, 80], wide: [8, 20], bends: [-150, -40], seed: 600 }),
    broad('leftBase', { opens: { middle: [-90, -90], from: 0.5 }, swells: true, merges: [60, 60], foot: 0.2, foam: 0.2, lies: true, near: true, order: 30, seed: 11 }),
    broad('frontFace', { comes: 2.2, opens: { middle: [-120, -260], from: 0.3 }, swells: true, merges: [30, 60], foot: 0.2, foam: 0.1, lies: true, north: -620, near: true, order: 40, seed: 12 }), frontCrest,

    ...last, ...pulled,
  ],
  sprays: [
    { off: hook, many: 60, fast: [40, 260], along: [0, 0.6], large: 6, seed: 700 }, { off: smallHook, many: 26, fast: [30, 200], along: [0, 0.6], large: 6, seed: 800 },
    { off: thirdVeil, many: 60, fast: [80, 380], seed: 900 }, { off: secondVeil, many: 40, fast: [80, 320], seed: 1000 }, { off: outerVeil, many: 40, fast: [80, 340], seed: 1100 },
    { off: firstVeil, many: 30, fast: [60, 260], large: 6, seed: 1200 }, { off: leftHook, many: 40, fast: [40, 280], seed: 1300 }, { off: frontCrest, many: 40, fast: [30, 200], large: 6, seed: 1400 }, { off: lifted, many: 40, fast: [40, 220], large: 6, seed: 1450 },
    ...pulled.map((off, index) => ({ off, many: 26, fast: [60, 320], large: 7, seed: 1500 + 40 * index } as const)),
  ],
  pools: [
    // The sea far round, and the swells that go out from where it leaps.
    {
      middle: [-90, -240], life: [1.2, 1.9, 5.6, 7.5], reach: [800, 1060], strong: 0.94, chops: 12,
      swells: { life: [1.45, 2.4, 4.2, 6.8], from: 330, leaves: 1.55, fast: 215, high: 100, apart: 245, ahead: 330, behind: 400, calm: 200 },
    },
    // Over its head the sea swells up and seethes before that is out, and then the water runs off it all round.
    {
      middle: [-96, -50], life: [1.2, 1.45, 2.2, 3], reach: [330, 560], strong: 0.9, chops: 9,
      mound: { life: [1.2, 1.55, 1.57, 1.98], high: 135, wide: 330 }, foam: { life: [1.64, 2.1, 3.6], from: 0, to: 0, runs: 700, much: 0.62 },
    },
    { middle: [-60, -80], life: [1.5, 1.9, 3, 3.8], reach: [420, 560], strong: 0.9, chops: 11, mound: { life: [1.5, 1.95, 2.9, 3.7], high: 62, wide: 380 } },
    // Where its flukes have left it the sea sinks, closes again, swells up once more, and comes to rest.
    {
      middle: [-70, -150], life: [3.4, 3.9, 5.6, 7.4], reach: [560, 1000], strong: 0.9, chops: 12,
      swells: { life: [4.5, 5.1, 5.7, 7.4], from: 0, leaves: 4.75, fast: 200, high: 70, apart: 210, ahead: 200, behind: 420 },
      mound: { life: [4.6, 4.95, 5.05, 5.8], high: 95, wide: 190 }, foam: { life: [3.9, 4.8, 7.2], from: 470, to: 0 },
      pit: { life: [3.5, 4.1, 4.25, 4.85], reach: [80, 250], sinks: 200, deepest: [-60, -190], runs: 200, lip: 80 },
    },
  ],
  mists: [],
  // Measured on its leap, where the calm sea cuts it. Its fins come out after two seconds.
  waists: [
    [1.55, -85, 0, 0, 340, 1], [1.6, -85, 48, 119, 340, 0.8], [1.7, -76, 156, 211, 300, 0.65], [1.8, -68, 207, 248, 260, 0.35], [1.9, -65, 241, 268, 160, 0.12], [2.1, -61, 277, 279, 0, 0], [2.3, -50, 283, 258, 0, 0],
    [2.5, -32, 252, 208, 0, 0], [2.8, 0, 155, 129, 0, 0], [3.1, 32, 90, 77, 0, 0], [3.3, 57, 60, 51, 0, 0], [3.5, 67, 15, 12, 0, 0], [3.56, 67, 0, 0, 0, 0],
  ],
} satisfies Sea;
