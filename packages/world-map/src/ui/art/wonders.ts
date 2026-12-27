import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** An edge of bone along which fire stands, joint by joint and never turning back in the east or the west, each with how high the flames are there, in 亿里. */
export type Ridge = readonly (readonly [east: number, north: number, high: number])[];

/** A hidden scene in the painting. It has no mark of its own and waking it chooses nothing. */
type Wonder = Readonly<{
  /** The closed line around it. */
  line: readonly Point[];
  /** A place whose painting can wake the wonder. Its name and mark still select it. */
  place?: string;
  body: Extent;
}>;

type Ruin = Wonder & Readonly<{
  /** The ground that shows the fire in its eyes, and the ground on which this shines. */
  fire: Extent; glow: Extent;
  /** The depth of the eye that is seen, from where its light spreads. */
  eye: Point;
  /** The line of its body as it once was, from the skull to the end of the tail, along which fire runs through it. */
  spine: readonly Point[];
  ridges: readonly Ridge[];
}>;

/** The ruins span rows [top, bottom). Below the painting lie the walk cycles.
 * The same window opens under an eave in both paintings, even after the lower storeys are buried. */
export const CITY_SHEET = { width: 1536, height: 1024, top: 320, bottom: 832, windowX: 1189.5, windowY: 472 } as const;
const BASIN: Extent = [-3360, -959.5, -2235, -209.5];
export function citySpot(x: number, y: number): Point {
  const [west, south, east, north] = BASIN;
  return [west + x * (east - west) / CITY_SHEET.width, north + y * (south - north) / CITY_SHEET.height];
}

export const WONDERS = {
  // The nine dragon veins meet beneath 神都洛阳 (lore 77). Only the city and the first crests outside its gates answer.
  veins: {
    place: 'luoyang',
    body: [-512, -634, 512, 134],
    ...outlineOf([
      [-198, -281], [-158, -258], [-125, -239], [-154, -206], [-174, -176], [-100, -179], [-77, -165],
      [-71, -116], [-31, -142], [6, -140], [91, -106], [107, -126], [74, -163], [139, -164], [183, -189],
      [179, -220], [121, -239], [181, -298], [179, -319], [142, -311], [117, -362], [76, -324], [50, -386], [16, -372],
      [-6, -332], [-80, -358], [-131, -367], [-113, -324], [-87, -298], [-167, -305],
    ]),
  },
  // Follow the exposed masonry and the roads between it, leaving the neighbouring shrines and the dunes above the buried palace alone.
  city: {
    body: BASIN,
    line: [
      [307, 767], [352, 715], [375, 644], [442, 596], [369, 571], [371, 491], [443, 484], [479, 536], [582, 550],
      [662, 478], [713, 481], [742, 551], [1018, 471], [1116, 487], [1179, 383], [1220, 390], [1260, 514],
      [1241, 560], [1165, 651], [984, 702], [784, 782], [570, 746], [388, 784],
    ].map(([x, y]) => citySpot(x, y)),
  },
  // A dragon that fell in the war of gods and demons, coiled about the great volcano of 南离火洲. The land has nearly taken it back, and the last of its fire is in the skull.
  dragon: {
    line: [
      [-1070, -2890], [-1010, -2800], [-860, -2725], [-640, -2715], [-420, -2720], [-260, -2735], [-90, -2800], [0, -2905], [20, -3010], [140, -3085], [300, -3150], [430, -3180], [520, -3070], [600, -3045],
      [690, -3130], [800, -3270], [880, -3350], [960, -3440], [1080, -3560], [1100, -3640], [1010, -3700], [860, -3690], [720, -3700], [560, -3650], [420, -3580], [300, -3560], [170, -3480], [20, -3420],
      [-160, -3330], [-300, -3200], [-310, -3080], [-240, -2960], [-400, -2900], [-620, -2860], [-820, -2860], [-900, -2960], [-1010, -3000],
    ],
    fire: [745.2, -3517.12, 945.2, -3367.12], glow: [762.11, -3574.77, 996.29, -3397.03], body: [-1130, -3785, 1130, -2655],
    eye: [838, -3496],
    spine: [
      [732, -3440], [576, -3351], [404, -3302], [229, -3263], [70, -3178], [-89, -3095], [-127, -3050], [-114, -2995], [-66, -2959], [-63, -2905], [-108, -2866], [-216, -2817], [-392, -2778],
      [-571, -2761], [-751, -2765], [-927, -2798], [-1031, -2858], [-1086, -2962], [-1062, -3077], [-994, -3175], [-979, -3233], [-1045, -3324],
    ],
    ridges: [
      // The neck, from the skull back.
      [[808, -3396, 54], [770, -3387, 60], [735, -3386, 62], [703, -3370, 64], [672, -3363, 62], [642, -3348, 62], [610, -3346, 60], [596, -3334, 60], [570, -3327, 58], [545, -3328, 56], [505, -3322, 56], [478, -3308, 56], [440, -3302, 54], [405, -3297, 52], [375, -3293, 50], [330, -3286, 44]],
      // What is left of the shoulders and of the spine behind them.
      [[330, -3248, 46], [300, -3262, 46], [262, -3262, 46], [232, -3273, 38]],
      [[168, -3249, 28], [120, -3247, 32], [78, -3267, 28], [30, -3284, 22]],
      [[195, -3191, 40], [160, -3194, 46], [122, -3190, 52], [102, -3168, 56], [90, -3154, 58], [79, -3145, 60], [66, -3152, 56], [48, -3161, 50], [29, -3161, 42]],
      // Over the ribs, and along each of them.
      [[38, -3136, 46], [18, -3120, 54], [-4, -3112, 60], [-16, -3090, 66], [-30, -3080, 70], [-46, -3070, 74], [-62, -3075, 72], [-78, -3081, 70], [-96, -3075, 68], [-118, -3061, 64], [-150, -3045, 54]],
      [[-58, -3121, 34], [-75, -3136, 36], [-90, -3161, 34], [-104, -3191, 30], [-110, -3218, 22]],
      [[-84, -3101, 34], [-105, -3119, 36], [-125, -3141, 36], [-142, -3166, 32], [-153, -3194, 24]],
      [[-116, -3103, 32], [-140, -3115, 34], [-160, -3133, 34], [-177, -3155, 30], [-185, -3178, 22]],
      [[-158, -3045, 32], [-185, -3063, 36], [-210, -3085, 34], [-228, -3111, 30], [-237, -3134, 22]],
      [[-170, -3041, 34], [-200, -3044, 38], [-225, -3055, 38], [-250, -3074, 34], [-268, -3097, 30], [-279, -3120, 22]],
      [[-184, -3012, 30], [-208, -3020, 34], [-234, -3037, 32], [-252, -3056, 26]],
      // The hips.
      [[-48, -2966, 36], [-78, -2951, 44], [-112, -2949, 48], [-150, -2963, 42]],
      [[-112, -2977, 40], [-150, -2979, 44], [-185, -2991, 38], [-214, -3005, 30]],
      [[-74, -2925, 48], [-104, -2917, 56], [-122, -2901, 60], [-136, -2886, 62], [-156, -2874, 64], [-184, -2866, 66], [-214, -2858, 64], [-244, -2849, 62], [-276, -2839, 58], [-304, -2824, 54], [-342, -2822, 44]],
      [[-338, -2805, 44], [-360, -2795, 50], [-384, -2791, 50], [-408, -2781, 50], [-430, -2786, 46], [-446, -2789, 40]],
      // The tail, bone by bone, and the piece of its end that lies apart.
      [[-451, -2789, 40], [-470, -2783, 44], [-488, -2776, 46], [-510, -2776, 46], [-528, -2771, 46], [-537, -2779, 38]],
      [[-543, -2774, 34], [-560, -2772, 38], [-581, -2775, 32]],
      [[-589, -2763, 36], [-606, -2761, 42], [-622, -2747, 44], [-642, -2747, 42], [-662, -2757, 34]],
      [[-699, -2745, 36], [-724, -2745, 42], [-752, -2747, 36]],
      [[-744, -2765, 28], [-760, -2761, 34], [-781, -2765, 28]],
      [[-811, -2765, 34], [-832, -2768, 40], [-861, -2772, 34]],
      [[-863, -2789, 30], [-876, -2777, 36], [-889, -2793, 28]],
      [[-889, -2781, 32], [-904, -2784, 38], [-917, -2789, 36], [-930, -2796, 34], [-946, -2801, 34], [-961, -2805, 34], [-983, -2815, 26]],
      [[-980, -2825, 24], [-993, -2827, 28], [-1004, -2835, 22]],
      [[-1002, -2847, 24], [-1014, -2849, 28], [-1028, -2861, 20]],
      [[-1021, -2885, 18], [-1032, -2875, 24], [-1040, -2887, 16]],
      [[-1061, -2920, 24], [-1047, -2912, 28], [-1034, -2904, 30], [-1012, -2911, 30], [-990, -2922, 28], [-966, -2949, 24], [-942, -2978, 18]],
      // The antler, the snout, and the jaw that fell off.
      [[845, -3370, 32], [827, -3332, 34], [807, -3302, 34], [778, -3286, 34], [752, -3268, 32], [724, -3248, 30], [704, -3234, 26]],
      [[702, -3222, 26], [694, -3197, 24], [684, -3169, 22], [674, -3145, 18]],
      [[690, -3240, 24], [664, -3230, 22], [650, -3220, 16]],
      [[946, -3509, 26], [972, -3529, 28], [1000, -3548, 26], [1034, -3563, 20]],
      [[505, -3535, 24], [583, -3557, 26], [640, -3585, 24], [690, -3604, 22], [742, -3619, 20], [800, -3633, 14]],
    ],
  },
  // The Kun lies just off the north-eastern headland of 北冥雪原. The water between the flukes and the fine barbels stays open.
  kun: {
    body: [1531.2, 3163.2, 3988.8, 4776],
    line: [
      [1885, 4020], [1855, 3945], [1880, 3875], [2000, 3770], [2220, 3720], [2435, 3735], [2515, 3655], [2870, 3500], [3060, 3460], [3055, 3520], [2945, 3665], [2970, 3750],
      [2825, 3845], [2790, 3920], [3060, 3920], [3220, 3985], [3365, 4165], [3590, 4295], [3700, 4465], [3690, 4510], [3570, 4450], [3390, 4420], [3310, 4345],
      [3180, 4485], [2980, 4500], [2930, 4475], [3090, 4290], [3210, 4215], [3150, 4150], [2965, 4215], [2955, 4310], [2815, 4450], [2640, 4430], [2605, 4525], [2220, 4330], [2135, 4230], [1965, 4135],
    ],
  },
} as const satisfies Readonly<Record<string, Wonder | Ruin>>;
export type WonderId = keyof typeof WONDERS;
export const WONDER_IDS = Object.keys(WONDERS) as readonly WonderId[];

/** The two crops in the glimmer sheet, from the top down. Each covers one mountain pass. */
export const VEIN_PASSES = [
  [-293, -326, -37, -230],
  [16, -249, 272, -153],
] as const satisfies readonly Extent[];

/**
 * A fire that was worked out in three dimensions and is played from a sheet, frame after frame from the north-west on: how many pixels a frame has and the cell under the frames that says how it
 * moves, how many frames stand in a row and in how many rows, how many of them show how the fire catches, and how many then go round. One that goes on where it ends shows so many pixels `beyond` each side again.
 */
export type Film = Readonly<{ frame: readonly [across: number, down: number]; flow: readonly [across: number, down: number]; columns: number; rows: number; catches: number; round: number; beyond: number }>;
/** The fire in the eyes, whose last cell says where of it shows, and the one that runs along edges of bone and comes round again. */
export const FILMS = {
  eyes: { frame: [400, 300], flow: [50, 40], columns: 8, rows: 8, catches: 21, round: 42, beyond: 0 },
  bones: { frame: [512, 160], flow: [128, 40], columns: 5, rows: 8, catches: 8, round: 32, beyond: 6 },
} as const satisfies Readonly<Record<string, Film>>;
/** The rows of pixels under the frames, and those of the whole sheet, which has as many that it can be halved three times and still be packed. */
export function sheetOf({ frame: [across, down], flow, columns, rows }: Film) {
  const [width, frames] = [columns * across, rows * down];
  const most = Math.floor(width / flow[0]);
  return { width, frames, most, height: Math.ceil((frames + Math.ceil((columns * rows) / most) * flow[1]) / 32) * 32 };
}

/**
 * The sea round the Kun, drawn offline by `tooling/kun` and filmed as the map sees it: the ground on which a film lies, how many seconds after the press it begins, and how many frames it has.
 * What a frame holds is told where it is painted, in `render/shaders/film.ts`.
 */
export const WATERS = {
  breach: { area: [960, 3187.7, 3760, 5212.3], begins: 1.2, frames: 192 },
  dive: { area: [-3820, 2922.7, -1020, 4947.3], begins: 9.5, frames: 225 },
} as const satisfies Readonly<Record<string, Readonly<{ area: Extent; begins: number; frames: number }>>>;
export const FRAMES_A_SECOND = 30;
/** The farthest that a frame can tell the water to move until the next one, in 亿里. */
export const WATER_REACH = 80;
/** How far within what is before the Kun, or how far from it, a frame can tell a spot to be, in 亿里. */
export const WATER_EDGE = 6;
/** The plain dark sea on which the water of the films is painted: red, green and blue, of 255. */
export const WATER_GROUND = [8, 22, 41] as const;
