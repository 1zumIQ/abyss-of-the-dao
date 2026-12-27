import { lowCrown, type Crown } from './crown';
import type { Sea } from './sea';
import { swellsRound } from './swell';
import { FLAT, wave } from './wave';

// The Kun breaks through a small crown of its own, which opens before the great ring rises behind it. And its flukes
// tear a last piece of the sea up with them.
const first: Crown = {
  middle: [-112, -16], radius: 262, begins: 0.30, life: [1.26, 1.92, 2.08, 2.85], scale: 0.52, thrown: 90,
};
const last: Crown = {
  middle: [130, -30], radius: 165, begins: 0.55, life: [3.95, 4.5, 4.64, 5.35], scale: 0.42, thrown: 60,
};

/** The sea of the leap. */
export default {
  waves: [
    // The bowl of the ring, behind the Kun and before it. Its water runs round before it turns up into the waves.
    wave({
      outer: [[-880, 30], [-430, 150], [130, 150], [620, 60]],
      inner: [[-860, -120], [-430, -70], [100, -70], [560, -90]],
      north: 200, rolls: 0, life: [1.9, 2.9, 4.2, 5.3], order: -900, seed: 31,
      ...FLAT, light: -0.08, ridge: 0.4, swells: 26, fades: 0.2,
    }),
    wave({
      outer: [[600, 40], [380, -60], [60, -80], [-260, 40]],
      inner: [[640, -160], [380, -270], [20, -280], [-330, -130]],
      north: -330, rolls: 180, life: [1.85, 2.7, 4.2, 5.3], near: true, order: 4, seed: 34,
      ...FLAT, light: -0.06, ridge: 0.6, swells: 26, fades: 0.2,
    }),
    wave({
      outer: [[-900, -40], [-600, -190], [-160, -230], [330, -190]],
      inner: [[-900, -230], [-600, -420], [-120, -480], [480, -400]],
      north: -640, rolls: 0, life: [1.9, 2.8, 4.3, 5.5], near: true, order: 6, seed: 33,
      ...FLAT, light: -0.08, ridge: 0.5, swells: 30, fades: 0.22,
    }),
    wave({
      outer: [[720, -10], [600, -180], [300, -290], [-60, -290]],
      inner: [[840, -120], [680, -330], [300, -460], [-160, -450]],
      north: -800, rolls: 180, life: [2, 2.9, 4.3, 5.5], near: true, order: 8, seed: 32,
      ...FLAT, light: -0.08, ridge: 0.6, swells: 30, fades: 0.3,
    }),
    // Long swells on it, each with its own light back.
    wave({
      outer: [[-900, -130], [-690, -290], [-380, -350], [-60, -330]],
      inner: [[-880, -230], [-640, -400], [-320, -450], [60, -410]],
      north: -900, rolls: 0, life: [2.2, 3.1, 4.5, 5.8], near: true, order: 66, seed: 35,
      ...FLAT, light: -0.02, swells: 18, fades: 0.3,
    }),
    wave({
      outer: [[-160, -290], [160, -340], [440, -280], [700, -150]],
      inner: [[-100, -370], [200, -420], [500, -370], [720, -230]],
      north: -620, rolls: 0, life: [2.3, 3.2, 4.5, 5.8], near: true, order: 64, seed: 36,
      ...FLAT, light: -0.06, swells: 18, fades: 0.45,
    }),
    wave({
      outer: [[-60, -100], [160, -160], [360, -120], [530, 20]],
      inner: [[-10, -210], [200, -270], [450, -220], [600, -60]],
      north: -260, rolls: 0, life: [2.2, 3, 4.1, 5.2], near: true, order: 10, seed: 37,
      ...FLAT, swells: 14, fades: 0.25,
    }),

    // Behind the Kun, to its left: one that rises along its belly, and two before that.
    wave({
      outer: [[70, 110], [-95, 180], [-235, 305], [-338, 425]],
      inner: [[-660, -90], [-590, 80], [-500, 235], [-432, 350]],
      north: 20, rolls: 180, life: [1.95, 3.05, 3.7, 5], order: -260, seed: 5,
      radius: 52, claw: 70, claws: 13, gathered: 0.85, hue: 0.4, light: 0.04, ridge: 0.7, merges: [0.25, 0.3],
    }),
    wave({
      outer: [[-430, -110], [-510, 70], [-548, 215], [-598, 302]],
      inner: [[-890, -60], [-805, 50], [-718, 125], [-665, 212]],
      north: -40, rolls: 180, life: [2.1, 3.1, 3.85, 5.1], order: -200, seed: 6,
      radius: 50, claw: 74, claws: 14, gathered: 0.8, merges: [0.45, 0],
    }),
    wave({
      outer: [[-560, -130], [-680, -50], [-735, 45], [-800, 95]],
      inner: [[-900, -120], [-880, -50], [-850, 0], [-840, 45]],
      north: -120, rolls: 180, life: [2.25, 3.2, 3.95, 5.1], order: -190, seed: 16,
      radius: 28, claw: 44, hue: -0.4, merges: [0.5, 0.1],
    }),
    // To its right: tall ones, each before the last.
    wave({
      outer: [[-90, -40], [95, 40], [105, 320], [222, 612]],
      inner: [[260, -70], [430, 110], [420, 330], [362, 505]],
      north: -60, rolls: 0, life: [1.85, 3, 3.75, 5.1], order: -150, seed: 1,
      radius: 58, claw: 78, claws: 14, gathered: 0.8, hue: 0.5, drops: 10, merges: [0.15, 0.35],
    }),
    wave({
      outer: [[-90, -70], [190, -40], [318, 180], [372, 395]],
      inner: [[150, -190], [470, -90], [505, 110], [440, 325]],
      north: -120, rolls: 0, life: [2, 3.1, 3.85, 5.15], order: -100, seed: 2,
      radius: 54, claw: 74, claws: 14, gathered: 0.75, drops: 8, merges: [0.3, 0.4],
    }),
    wave({
      outer: [[40, -190], [320, -172], [466, 0], [512, 146]],
      inner: [[140, -270], [440, -258], [580, -96], [568, 92]],
      north: -420, rolls: 0, life: [2.15, 3.2, 3.95, 5.2], near: true, order: 9, seed: 3,
      radius: 46, claw: 70, claws: 13, gathered: 0.8, hue: 0, merges: [0.3, 0.25],
    }),

    // Before it: the water that clings to its flank and climbs up it in a tongue.
    wave({
      outer: [[-90, -30], [66, 60], [92, 250], [-24, 480]],
      inner: [[60, -170], [250, 10], [250, 250], [70, 500]],
      north: -150, rolls: 180, life: [2, 3.05, 3.6, 4.7], near: true, order: 3, seed: 41,
      over: 24, radius: 26, foam: 0.86, claw: 52, drops: 0, gathered: 0.3, light: 0.04, merges: [0, 0.5],
    }),
    // One that covers where its far fin comes out of the sea. The sea heaps up at its foot, or it would hang there like
    // a curtain.
    wave({
      outer: [[-40, -80], [100, 50], [205, 138], [306, 204]],
      inner: [[470, -150], [462, -20], [440, 80], [386, 140]],
      north: -150, rolls: 0, life: [1.8, 2.5, 2.65, 3.45], near: true, order: 5, seed: 17,
      radius: 38, claw: 56, claws: 10, hue: -0.2, drops: 4,
    }),
    wave({
      outer: [[650, 0], [530, -140], [270, -184], [-90, -146]],
      inner: [[664, -20], [608, -256], [280, -306], [-104, -164]],
      north: -300, rolls: 180, life: [1.7, 2.2, 3, 4.2], near: true, order: 5.5, seed: 38,
      ...FLAT, light: -0.03, swells: 16, fades: 0.25,
    }),
    // One that leans over its tail.
    wave({
      outer: [[-430, 30], [-250, 185], [-110, 188], [20, 140]],
      inner: [[-470, -150], [-260, -90], [-80, -100], [80, -50]],
      north: -230, rolls: 180, life: [2.25, 3.05, 3.7, 4.9], near: true, order: 12, seed: 15,
      over: 110, radius: 26, claws: 8, claw: 44, hue: 0.3, merges: [0.1, 0.4],
    }),
    // The great hook, and the bands that run into it from the left.
    wave({
      outer: [[-560, -110], [-520, -150], [-470, -140], [-425, -98]],
      inner: [[-660, -190], [-560, -235], [-480, -220], [-400, -140]],
      north: -380, rolls: 180, life: [2.3, 3.1, 3.7, 4.8], near: true, order: 25, seed: 18,
      over: 120, radius: 20, claws: 6, claw: 34, drops: 1,
    }),
    wave({
      outer: [[-900, -70], [-640, -165], [-430, -150], [-315, -20]],
      inner: [[-900, -170], [-660, -262], [-390, -262], [-250, -40]],
      north: -430, rolls: 170, life: [2.2, 3.1, 3.9, 5.2], near: true, order: 30, seed: 12,
      over: 40, radius: 30, foam: 0.9, claws: 5, claw: 40, gathered: 0.8, hue: 0.4,
    }),
    wave({
      outer: [[520, -235], [170, -175], [-30, 0], [-140, 104]],
      inner: [[360, -340], [20, -280], [-165, -110], [-232, 20]],
      north: -420, rolls: 180, life: [2.1, 3.15, 3.9, 5.3], near: true, order: 40, seed: 4,
      radius: 66, claw: 84, claws: 14, gathered: 0.8, drops: 9,
    }),
    // The low ones in front.
    wave({
      outer: [[760, -190], [460, -290], [120, -330], [-140, -230]],
      inner: [[620, -400], [280, -440], [20, -420], [-150, -310]],
      north: -560, rolls: 180, life: [2.3, 3.2, 4.1, 5.6], near: true, order: 60, seed: 19,
      over: 70, radius: 28, foam: 0.88, claws: 5, claw: 38, light: -0.02,
    }),
    wave({
      outer: [[-900, -210], [-700, -300], [-500, -330], [-330, -275]],
      inner: [[-840, -350], [-650, -430], [-460, -430], [-290, -340]],
      north: -680, rolls: 180, life: [2.35, 3.2, 4.2, 5.6], near: true, order: 70, seed: 14,
      over: 40, radius: 20, foam: 0.9, claws: 3, claw: 30,
    }),
    wave({
      outer: [[300, -330], [60, -330], [-130, -300], [-262, -262]],
      inner: [[220, -440], [-20, -450], [-200, -410], [-330, -330]],
      north: -640, rolls: 180, life: [2.3, 3.25, 4.1, 5.5], near: true, order: 80, seed: 10,
      over: 140, radius: 38, claw: 52, hue: 0.4,
    }),

    ...lowCrown(first, { high: 235, seed: 200 }),
    ...lowCrown(last, { high: 165, seed: 240, order: 100 }),
  ],
  swells: [
    // What the small crown leaves behind.
    ...swellsRound({
      middle: [-110, -30], reach: [300, 760], pieces: 8, life: [1.75, 2.2, 2.4, 3.3],
      light: -0.02, order: -890, seed: 280,
    }),
    // And when all has fallen, what runs away over the sea, one ring after the other.
    ...[4, 4.5, 5.05].flatMap((comes, ring) => swellsRound({
      middle: [0, -170], reach: [470 - 60 * ring, 1130 - 170 * ring], pieces: 7,
      life: [comes, comes + 0.7, comes + 1, comes + 2.3],
      light: -0.01 - 0.02 * ring, order: -880 + ring * 10, seed: 300 + ring * 60,
    })),
  ],
  wakes: [
    // Thin lines run out from the ring into the dark sea.
    {
      middle: [-20, -300], life: [2.2, 3.2, 4.9], first: [600, 940], last: [680, 1140],
      many: 0.1, order: -842, seed: 90,
    },
    {
      middle: [0, -190], life: [3.6, 4.9, 7.2], first: [120, 640], last: [300, 1050],
      many: 0.13, order: -840, seed: 91,
    },
  ],
  crowns: [first, last],
  rings: [
    { middle: [-140, 0], at: 1.22, strong: 0.8, fast: 420 },
    { middle: [-120, -20], at: 1.62, strong: 1, fast: 560 },
    { middle: [-40, -160], at: 2.7, strong: 1, fast: 620 },
    { middle: [0, -200], at: 4.3, strong: 1, fast: 640 },
    { middle: [0, -160], at: 5, strong: 0.8, fast: 560 },
  ],
  darks: [
    { middle: [-90, -90], life: [1.22, 2.1, 4.6], reach: [330, 900], strong: 0.85 },
    { middle: [-20, -240], life: [3.4, 4.6, 7], reach: [640, 1050], strong: 0.75 },
  ],
  mists: [
    {
      middle: [-560, 90], wide: [520, 210], drifts: [-34, 14], life: [2.2, 3.1, 5.4],
      strong: 0.55, light: 0.5, before: -950,
    },
    {
      middle: [430, 150], wide: [560, 250], drifts: [34, 16], life: [2.2, 3.1, 5.4],
      strong: 0.6, light: 0.5, before: -950,
    },
    {
      middle: [-660, -30], wide: [420, 150], drifts: [-34, 10], life: [2.5, 3.4, 5.7],
      strong: 0.45, light: 0.56, before: -265,
    },
    {
      middle: [600, 20], wide: [440, 160], drifts: [34, 10], life: [2.5, 3.4, 5.7],
      strong: 0.45, light: 0.56, before: -155,
    },
  ],
} satisfies Sea;
