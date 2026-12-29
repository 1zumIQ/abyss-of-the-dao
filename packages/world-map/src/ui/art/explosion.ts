import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { outlineOf } from './ground';

/** Where 苏灿灿 stands, in the gap between two pines on the ridge west of the pavilion, and the meadow beyond the river on which her spell comes down. */
const feet: Point = [564, 536.4];
const impact: Point = [775, 680];

export const EXPLOSION = {
  meantFrom: 20, feet, impact,
  /** The ridge painted finer, with a ledge for her to stand on, and that once more as fine as one sees it from closest by, with how many pixels of each an 亿里 has. */
  ridge: [520, 509, 616, 573], ledge: [feet[0] - 11.6, 527.4, feet[0] + 12.4, 551.4], fine: { ridge: 20, ledge: 104 },
  /**
   * The crater that it leaves in the bend of the river: how far its rim is from the middle, on the ground, how deep its floor lies under the meadow and which share of the way out to the rim that takes,
   * and on which piece of the map a small picture tells where it still glows.
   */
  crater: 72, depth: 26, floor: .4, cooling: { ground: [impact[0] - 80, impact[1] - 45, impact[0] + 80, impact[1] + 45], size: [640, 360] },
  /** The girl and the glint at her feet. */
  ...outlineOf([[-4.4, -1.6], [4.4, -1.6], [4.4, 5.4], [-4.4, 5.4]].map(([x, y]): Point => [feet[0] + x, feet[1] + y])),
} as const;

/** The picture of the valley around the blast on which all of the following was traced, in 亿里 from there. */
export const VALLEY: Extent = [-372, -192, 332, 244];
/** A crest as it is painted: spots along it, to the right and up the picture, each with how high it stands over the ground there. */
type Crest = readonly (readonly [x: number, y: number, high: number])[];
/** The crests around the river bend. By them the light falls on the slopes that face it, the hills throw their shadows, and the wave is out of sight behind a ridge until it comes through the pass. */
export const CRESTS: readonly Crest[] = [
  [[-360, 6, 8], [-330, 18, 22], [-318, 14, 18], [-300, 12, 14], [-262, 20, 18], [-240, 16, 12], [-222, 26, 22], [-200, 32, 26], [-175, 33, 26], [-160, 28, 18], [-138, 17, 7]],
  [[-352, 29, 6], [-320, 38, 10], [-295, 46, 14], [-275, 50, 16], [-257, 60, 22], [-240, 56, 16], [-226, 51, 6]],
  [[-192, -19, 5], [-172, -8, 14], [-160, -3, 18], [-142, -6, 14], [-125, -14, 10], [-112, -17, 10], [-93, -26, 3]],
  [[-292, -57, 7], [-268, -46, 16], [-250, -38, 24], [-235, -34, 26], [-215, -38, 22], [-198, -43, 14], [-180, -50, 5]],
  [[-242, -72, 8], [-222, -54, 20], [-205, -56, 18], [-185, -62, 14], [-162, -70, 5]],
  [[-202, -93, 3], [-180, -84, 10], [-160, -79, 14], [-138, -74, 18], [-122, -79, 12], [-98, -93, 3]],
  [[-372, -86, 28], [-350, -78, 34], [-335, -84, 30], [-320, -98, 22], [-300, -106, 18], [-283, -106, 16], [-262, -101, 16], [-245, -104, 10], [-218, -113, 3]],
  [[-300, -162, 6], [-262, -150, 14], [-240, -142, 20], [-222, -136, 26], [-200, -134, 28], [-172, -133, 32], [-155, -135, 30], [-135, -142, 18], [-112, -140, 14], [-95, -138, 14], [-75, -142, 14], [-56, -152, 5]],
  [[-112, 98, 5], [-85, 116, 14], [-60, 124, 18], [-35, 122, 12], [-12, 110, 12], [3, 101, 4]],
  [[-48, 67, 6], [-20, 84, 22], [5, 96, 34], [22, 97, 34], [45, 90, 30], [65, 82, 28], [100, 86, 36], [115, 82, 34], [140, 78, 32], [165, 80, 38], [185, 78, 36], [204, 62, 18]],
  [[178, 38, 12], [200, 48, 20], [225, 62, 24], [240, 66, 26], [258, 75, 34], [280, 70, 30], [332, 66, 28]],
  [[-54, 168, 24], [-20, 200, 58], [10, 226, 88], [60, 240, 104], [120, 252, 122], [200, 262, 140], [332, 270, 150]],
  [[96, 122, 16], [118, 146, 38], [145, 180, 62]],
  [[136, 95, 10], [170, 102, 18], [195, 104, 20], [215, 130, 45], [235, 142, 58], [260, 160, 70], [332, 168, 80]],
  [[-372, 188, 40], [-330, 210, 58], [-300, 212, 58], [-250, 225, 66], [-200, 230, 66], [-150, 226, 58], [-100, 226, 50], [-62, 214, 44]],
  [[128, -72, 4], [165, -66, 14], [185, -70, 16], [215, -94, 10], [244, -120, 4]],
  [[212, -142, 8], [240, -118, 20], [270, -112, 22], [332, -108, 20]],
  [[208, -30, 6], [235, -22, 16], [262, -14, 20], [332, -8, 20]],
];
/** The rocks that float over the far bank, by their outlines. */
export const FLOATING: readonly (readonly Point[])[] = [
  [[116, -14], [122, 2], [130, 12], [141, 23], [152, 14], [163, 6], [160, -8], [152, -20], [143, -40], [134, -26], [124, -18]],
  [[163, -26], [170, -18], [179, -12], [184, -20], [180, -30], [173, -40], [168, -32]],
  [[127, -119], [134, -113], [146, -117], [154, -126], [148, -138], [141, -142], [135, -132]],
];
