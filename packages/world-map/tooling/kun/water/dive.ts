import { lowCrown, tongueOf, wallOf, type Crown } from './crown';
import type { Seen } from './numbers';
import type { Sea } from './sea';
import { swellsRound } from './swell';
import { FLAT, wave, type Told, type Traced } from './wave';

// The great crown. It is born round the Kun and opens towards the far side. And where the Kun goes in, a small one
// opens first.
const crown: Crown = {
  middle: [-50, 220], cradled: [16, -10], radius: 720, begins: 0.44, life: [9.66, 10.95, 11.35, 12.55],
  scale: 1, thrown: 100,
};
const first: Crown = {
  middle: [22, -6], radius: 330, begins: 0.34, life: [9.5, 9.98, 10.12, 10.9], scale: 0.5, thrown: 60,
};

// When the crown has broken, the sea shoots up where the Kun went down. Its water comes racing over the sea, sweeps up
// through one trunk and breaks away from it in hooks, the highest one last. It is traced a good deal larger than it is.
const drawn = (spots: readonly Seen[]) => (
  spots.map(([east, up]): Seen => [(east - 300) * 0.56 - 14, (up + 380) * 0.56 + 24]));
type Rising = Omit<Traced, 'north'> & Told<'rolls'> & Readonly<{ late?: number }>;
const rises = ({ outer, inner, late = 0, order, ...told }: Rising) => wave({
  outer: drawn(outer), inner: drawn(inner), north: 40 - order, order,
  life: [11.95 + late, 12.9 + late, 13.2 + 0.8 * late, 14.4 + 0.4 * late], gathers: 20, thrown: 130, drops: 7, ...told,
});

/** The sea of the dive. */
export default {
  waves: [
    // The far side, seen from within: one high wall, out of whose rim tongues of unlike length break away.
    wallOf(crown, { from: 208, to: 84, high: [250, 510], out: 120, twist: 11, order: -700, seed: 60 }),
    wallOf(crown, { from: -32, to: 97, high: [230, 480], out: 110, twist: -11, late: 0.05, order: -690, seed: 61 }),
    tongueOf(crown, {
      outer: [[-30, 440], [-105, 680], [-225, 910], [-430, 1056]],
      inner: [[-330, 440], [-330, 660], [-350, 850], [-420, 950]],
      north: 1010, rolls: 180, late: 0.04, order: -480, seed: 4,
      radius: 84, claw: 108, claws: 15, gathered: 0.8, hue: 0.3, over: 140, merges: [0.42, 0.35],
    }),
    tongueOf(crown, {
      outer: [[-70, 430], [-125, 620], [-112, 850], [-30, 1010]],
      inner: [[110, 440], [60, 620], [40, 790], [52, 930]],
      north: 1010, rolls: 0, late: 0.08, order: -470, seed: 3,
      radius: 72, claw: 96, gathered: 0.85, hue: 0.5, merges: [0.48, 0.4],
    }),
    tongueOf(crown, {
      outer: [[-430, 430], [-480, 690], [-650, 890], [-880, 936]],
      inner: [[-660, 470], [-630, 660], [-700, 780], [-800, 830]],
      north: 860, rolls: 180, order: -460, seed: 1,
      radius: 190, claw: 118, claws: 16, over: 98, gathered: 0.3, drops: 13, merges: [0.35, 0.1],
    }),
    tongueOf(crown, {
      outer: [[200, 430], [180, 610], [220, 790], [318, 872]],
      inner: [[400, 430], [385, 590], [380, 710], [404, 790]],
      north: 960, rolls: 0, late: 0.12, order: -450, seed: 5,
      radius: 46, claws: 13, gathered: 0.7, merges: [0.62, 0.5],
    }),
    tongueOf(crown, {
      outer: [[370, 410], [400, 570], [500, 690], [630, 740]],
      inner: [[570, 400], [550, 520], [580, 610], [650, 676]],
      north: 840, rolls: 0, late: 0.07, order: -430, seed: 6,
      radius: 58, claw: 96, gathered: 0.65, over: 120, merges: [0.52, 0.4],
    }),
    tongueOf(crown, {
      outer: [[590, 330], [640, 420], [700, 470], [785, 500]],
      inner: [[690, 250], [715, 340], [760, 400], [815, 445]],
      north: 600, rolls: -4, late: 0.1, order: -400, seed: 7,
      radius: 40, claw: 84, gathered: 0.8, over: 120, merges: [0.35, 0.2],
    }),
    tongueOf(crown, {
      outer: [[470, 60], [610, 130], [676, 240], [742, 322]],
      inner: [[620, -20], [700, 60], [726, 160], [780, 262]],
      north: 260, rolls: -6, late: 0.12, order: -300, seed: 21,
      radius: 38, claw: 78, gathered: 0.75,
    }),
    tongueOf(crown, {
      outer: [[-450, 370], [-590, 520], [-680, 680], [-790, 742]],
      inner: [[-690, 330], [-740, 460], [-800, 570], [-866, 636]],
      north: 560, rolls: 184, late: 0.06, order: -350, seed: 8,
      radius: 74, claw: 104, claws: 18, foam: 0.56, over: 120, drops: 12, merges: [0.3, 0.05],
    }),
    // Its near side, seen from without. It is lowest before the Kun, and its water runs round before it turns up.
    wallOf(crown, { from: 192, to: 264, high: [240, 320], out: 130, twist: -34, late: 0.02, order: 20, seed: 62 }),
    wallOf(crown, {
      from: 248, to: 318, high: [350, 300], out: 110, twist: -30, late: 0.06, order: 24, seed: 63, claws: 22,
    }),
    wallOf(crown, {
      from: -10, to: -60, high: [380, 310], out: 150, twist: 26, late: 0.04, order: 22, seed: 64, claws: 18,
    }),
    tongueOf(crown, {
      outer: [[60, -40], [-230, 60], [-390, 240], [-540, 352]],
      inner: [[220, -290], [-330, -236], [-600, 40], [-740, 262]],
      north: -160, rolls: 186, late: 0.03, near: true, order: 30, seed: 10,
      radius: 92, claw: 112, claws: 20, foam: 0.7, over: 125, drops: 12,
    }),
    tongueOf(crown, {
      outer: [[-40, 0], [320, -24], [560, 40], [748, 142]],
      inner: [[-120, -280], [310, -236], [540, -80], [690, 40]],
      north: -260, rolls: -8, late: 0.06, near: true, order: 28, seed: 11,
      radius: 60, claw: 96, claws: 15, over: 120,
    }),
    tongueOf(crown, {
      outer: [[520, -110], [390, -40], [210, 14], [26, 10]],
      inner: [[110, -286], [130, -200], [112, -100], [36, -46]],
      north: -560, rolls: 190, late: 0.08, near: true, order: 40, seed: 18,
      radius: 56, gathered: 0.9,
    }),
    // Low swells at its foot.
    wave({
      outer: [[-790, 90], [-660, -110], [-380, -236], [20, -262]],
      inner: [[-830, 0], [-660, -200], [-330, -320], [110, -330]],
      north: -560, rolls: 0, life: [9.9, 11, 11.5, 12.9], near: true, order: 660, seed: 12,
      ...FLAT, light: -0.03, swells: 16, fades: 0.3,
    }),
    wave({
      outer: [[720, 90], [590, -90], [330, -216], [-50, -262]],
      inner: [[770, 10], [600, -170], [310, -300], [-100, -330]],
      north: -560, rolls: 180, life: [9.95, 11.05, 11.55, 12.95], near: true, order: 662, seed: 13,
      ...FLAT, light: -0.03, swells: 16, fades: 0.3,
    }),
    wave({
      outer: [[-560, -190], [-330, -290], [-40, -330], [300, -290]],
      inner: [[-520, -260], [-280, -350], [10, -384], [360, -330]],
      north: -640, rolls: 0, life: [10, 11.1, 11.6, 13], near: true, order: 664, seed: 20,
      ...FLAT, light: -0.03, swells: 16, fades: 0.3,
    }),

    ...lowCrown(first, { high: 190, seed: 200 }),

    // The highest hook of the column takes the longest to rise, and comes out from behind the others when it has its
    // form.
    rises({
      outer: [[600, -350], [500, 240], [452, 800], [400, 1110]],
      inner: [[-440, -330], [10, 80], [170, 660], [186, 980]],
      rolls: 180, life: [12.24, 13.36, 13.44, 14.488], order: 100, seed: 50,
      radius: 112, claw: 140, claws: 15, hue: 0.2, drops: 13, beak: 0.45,
    }),
    rises({
      outer: [[-600, -330], [40, 40], [330, 560], [600, 850]],
      inner: [[330, -340], [450, 190], [540, 500], [650, 700]],
      rolls: 0, late: 0.14, order: 106, seed: 51,
      radius: 86, claw: 122, claws: 13, hue: -0.2, drops: 10,
    }),
    rises({
      outer: [[500, -340], [260, 10], [110, 350], [-46, 540]],
      inner: [[-170, -330], [-60, -10], [-24, 230], [-52, 404]],
      rolls: 180, late: 0.07, order: 112, seed: 52,
      radius: 72, claw: 108, claws: 13, drops: 9,
    }),
    rises({
      outer: [[60, -350], [350, -150], [510, 110], [640, 236]],
      inner: [[760, -330], [630, -120], [596, 20], [644, 112]],
      rolls: 0, order: 118, seed: 53,
      radius: 54, claw: 90, hue: 0.3,
    }),
    // Low waves run together at its foot.
    rises({
      outer: [[260, -350], [-60, -300], [-280, -230], [-420, -170]],
      inner: [[-60, -400], [-330, -370], [-430, -320], [-470, -250]],
      rolls: 180, late: -0.02, order: 130, seed: 55,
      radius: 30, claw: 60, claws: 8, drops: 3,
    }),
    rises({
      outer: [[330, -350], [560, -320], [700, -240], [800, -150]],
      inner: [[520, -410], [700, -380], [800, -320], [850, -230]],
      rolls: 0, late: 0.04, order: 134, seed: 56,
      radius: 30, claw: 60, claws: 8, hue: 0.3, drops: 3,
    }),
    rises({
      outer: [[1120, -270], [760, -430], [390, -440], [180, -336]],
      inner: [[980, -420], [600, -540], [280, -540], [90, -430]],
      rolls: 180, late: 0.02, order: 150, seed: 57,
      over: 120, radius: 34, claw: 62, claws: 8, drops: 2,
    }),
    rises({
      outer: [[-900, -250], [-600, -410], [-340, -450], [-180, -370]],
      inner: [[-820, -390], [-520, -530], [-270, -540], [-120, -450]],
      rolls: 0, late: 0.06, order: 146, seed: 58,
      over: 110, radius: 30, claw: 56, claws: 7, hue: 0.3, drops: 2,
    }),
    rises({
      outer: [[-1010, -170], [-620, -330], [-140, -410], [330, -420]],
      inner: [[-990, -290], [-600, -480], [-120, -580], [340, -590]],
      rolls: 0, late: -0.05, order: 96, seed: 59,
      ...FLAT, light: -0.04, swells: 16, fades: 0.3,
    }),
    rises({
      outer: [[1230, -170], [860, -330], [470, -410], [60, -430]],
      inner: [[1210, -290], [850, -480], [450, -580], [20, -600]],
      rolls: 180, late: -0.05, order: 97, seed: 60,
      ...FLAT, light: -0.04, swells: 16, fades: 0.3,
    }),
  ],
  swells: [
    // Where the crown sinks, swells run on, and later those of the column.
    ...[11.75, 12.3].flatMap((comes, ring) => swellsRound({
      middle: crown.middle, reach: [830 - 90 * ring, 1330 - 190 * ring], pieces: 8,
      life: [comes, comes + 0.6, comes + 0.9, comes + 2.3],
      light: -0.01 - 0.02 * ring, order: -880 + ring * 10, seed: 300 + ring * 60,
    })),
    ...[13.6, 14.15, 14.75].flatMap((comes, ring) => swellsRound({
      middle: [-12, 20], reach: [360 - 40 * ring, 1010 - 170 * ring], pieces: 7,
      life: [comes, comes + 0.6, comes + 0.8, comes + 2],
      light: -0.02 - 0.02 * ring, order: -830 + ring * 10, seed: 700 + ring * 60,
    })),
  ],
  wakes: [
    {
      middle: crown.middle, life: [11.7, 12.6, 14.6], first: [500, 900], last: [620, 1250],
      many: 0.11, order: -845, seed: 92,
    },
    {
      middle: [-12, 20], life: [13.3, 14.4, 16.7], first: [60, 560], last: [220, 950],
      many: 0.12, order: -780, seed: 93,
    },
  ],
  crowns: [crown, first],
  rings: [
    { middle: [0, 0], at: 9.58, strong: 0.9, fast: 560 },
    { middle: [-40, 100], at: 10.2, strong: 0.9, fast: 720 },
    { middle: [-40, 160], at: 11.6, strong: 1, fast: 900 },
    { middle: [-10, 40], at: 12.6, strong: 0.9, fast: 700 },
    { middle: [-10, 40], at: 14, strong: 1, fast: 720 },
  ],
  darks: [
    { middle: [-20, 90], life: [9.48, 10.4, 12.9], reach: [430, 1080], strong: 0.85 },
    { middle: [-20, 40], life: [12, 13.4, 16.6], reach: [600, 980], strong: 0.75 },
  ],
  mists: [
    {
      middle: [-640, 420], wide: [560, 300], drifts: [-30, 16], life: [10, 11, 13.2],
      strong: 0.5, light: 0.5, before: -950,
    },
    {
      middle: [520, 380], wide: [520, 280], drifts: [30, 16], life: [10, 11, 13.2],
      strong: 0.5, light: 0.5, before: -950,
    },
    {
      middle: [-20, 150], wide: [560, 220], drifts: [0, 18], life: [12.1, 13, 15.2],
      strong: 0.55, light: 0.52, before: 90,
    },
  ],
} satisfies Sea;
