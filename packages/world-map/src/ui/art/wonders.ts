import type { Extent, Point } from '@daoyuan/world-map/atlas';

/**
 * Something that no lore records. It is painted into its land and lives there as the places do, but it has no name and no mark, and
 * nobody lives in it: a reader finds it and wakes it, and chooses nothing by it.
 */
export type Wonder = Readonly<{
  /** The closed line around it. */
  line: readonly Point[];
  /** The ground that the map of its fire covers. */
  ground: Extent;
  /** The way its soul flies when it wakes, out of the body and back into it, and how long the soul is and how far it reaches to either side of that way, in 亿里. */
  soul: Readonly<{ way: readonly Point[]; length: number; reach: number }>;
}>;

export const WONDERS: Readonly<Record<string, Wonder>> = {
  // A dragon that fell in the war of gods and demons, coiled about the great volcano of 南离火洲. The land has nearly taken it back.
  dragon: {
    line: [
      [-1070, -2890], [-1010, -2800], [-860, -2725], [-640, -2715], [-420, -2720], [-260, -2735], [-90, -2800], [0, -2905], [20, -3010], [140, -3085], [300, -3150], [430, -3180], [520, -3070], [600, -3045],
      [690, -3130], [800, -3270], [880, -3350], [960, -3440], [1080, -3560], [1100, -3640], [1010, -3700], [860, -3690], [720, -3700], [560, -3650], [420, -3580], [300, -3560], [170, -3480], [20, -3420],
      [-160, -3330], [-300, -3200], [-310, -3080], [-240, -2960], [-400, -2900], [-620, -2860], [-820, -2860], [-900, -2960], [-1010, -3000],
    ],
    ground: [-1130, -3785, 1130, -2655],
    soul: {
      way: [
        [60, -3330], [-10, -3240], [-90, -3090], [-90, -2900], [60, -2740], [330, -2650], [660, -2700], [930, -2870], [1080, -3120], [1040, -3420], [800, -3640], [440, -3740], [40, -3760],
        [-380, -3720], [-780, -3600], [-1080, -3380], [-1190, -3080], [-1080, -2780], [-790, -2600], [-440, -2590], [-120, -2720], [60, -2950], [90, -3170], [60, -3330],
      ],
      length: 1500, reach: 150,
    },
  },
};
