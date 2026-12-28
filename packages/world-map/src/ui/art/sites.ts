import { isPlace, LOCATIONS, WANDERER, type Point } from '@daoyuan/world-map/atlas';
import { clamp } from '../math';
import { outlineOf, type Outline, type Window } from './ground';
import { PRECINCTS } from './precincts';

export type Site = Readonly<{
  /** What shows the painted place whole. */
  view: Window;
  /** Where it is painted, when that is not its recorded position: height is drawn up the picture, depth down. */
  anchor?: Point;
}>;

/** How the painting shows each place and immortal domain. */
export const SITES: Readonly<Record<string, Site>> = {
  luoyang: { view: [-10, -250, 122] },
  wanbaolou: { view: [0, -2, 88], anchor: [0, -8] },
  kunlun: { view: [-1005, -290, 132] },
  shushan: { view: [-690, -268, 136] },
  baihuagu: { view: [-203, -628, 104] },
  qingyinhu: { view: [-400, -680, 150] },
  xinglingu: { view: [8, -1085, 122] },
  jiankang: { view: [215, -792, 152] },
  wanfa: { view: [1095, -768, 142] },
  qianzhen: { view: [272, -395, 112] },
  lingxu: { view: [1478, -762, 122] },
  luoying: { view: [790, -620, 134] },
  yunfu: { view: [10, 322, 132] },
  zhaixing: { view: [10, 1550, 132] },
  suiceng: { view: [0, 1215, 102], anchor: [0, 1217] },
  qingqiu: { view: [3010, 1035, 150] },
  wanyao: { view: [1830, 1040, 132] },
  wuse: { view: [2720, -722, 162] },
  biyu: { view: [3010, 1345, 112] },
  penglai: { view: [5600, -28, 122] },
  yunsheng: { view: [5615, 158, 180], anchor: [5615, 145] },
  xuehai: { view: [25, -1948, 88] },
  zangxian: { view: [5, -1716, 150] },
  yinfeng: { view: [-290, -1955, 104] },
  taiyang: { view: [-40, -2040, 100] },
  xuezhao: { view: [-122, -1508, 78] },
  guzhanchang: { view: [-30, -1530, 78] },
  huangquan: { view: [-330, -2148, 120], anchor: [-325, -2125] },
  guanghan: { view: [0, 3060, 130] },
  heiyuan: { view: [0, 2945, 90], anchor: [0, 2937] },
  jingyue: { view: [5, 2838, 92], anchor: [5, 2830] },
  xingchenta: { view: [0, 3286, 118], anchor: [0, 3262] },
  xumi: { view: [-1915, -200, 225] },
  jianzhong: { view: [-1575, 22, 132] },
  jingxiang: { view: [-1550, -172, 126], anchor: [-1550, -190] },
  tianyuan: { view: [740, 5920, 620], anchor: [740, 5900] },
  yaochi: { view: [760, 12_200, 210], anchor: [760, 12_160] },
  juntian: { view: [745, 9525, 172], anchor: [745, 9500] },
  qinghua: { view: [4105, 9290, 168], anchor: [4080, 9210] },
  yanji: { view: [830, 7745, 172], anchor: [740, 7740] },
  taibai: { view: [-2850, 9345, 162], anchor: [-2850, 9330] },
  xuanming: { view: [800, 10_880, 168], anchor: [740, 10_860] },
};

/** Where each land's name stands on the painting, clear of its places. */
export const LAND_NAMES: Readonly<Record<string, Point>> = {
  zhongzhou: [0, 780], qingmu: [3900, -1740], nanli: [0, -3990], beiming: [0, 3800], ximo: [-2950, 640],
  juntian: [740, 8980], qinghua: [4500, 8640], yanji: [740, 7290], taibai: [-2850, 8800], xuanming: [740, 10_420], yaochi: [1960, 12_180],
};

/** 天机阁 游移不定: it drifts around the mortal world in half an hour, never twice on the same path. */
export function wandererAt(seconds: number): Point {
  const turn = seconds / 290;
  const reach = 3650 + 620 * Math.sin(turn * 2.3) + 280 * Math.sin(turn * 5.1);
  return [740 + reach * Math.cos(turn), -100 + reach * 0.88 * Math.sin(turn)];
}

/** How many pixels wide and high the picture of 天机阁 is. */
export const WANDERER_SIZE = [1024, 896] as const;
/** How wide 天机阁 is drawn, in CSS pixels, at so many of them per 亿里: wide enough to be found from afar. */
export const wandererWidth = (scale: number) => clamp(560 * scale, 104, 900);
/** The line around it, in shares of that width from where it is. */
const WANDERING = outlineOf([[-0.28, 0.09], [-0.17, 0.18], [-0.07, 0.24], [-0.01, 0.34], [0.07, 0.38], [0.15, 0.33], [0.22, 0.21], [0.27, 0.1], [0.25, 0], [0.13, -0.07], [0.04, -0.11], [-0.07, -0.07], [-0.24, 0]]);

/** A piece of the ground: the closed line around it in units of its own, from where, and how many 亿里 one of them has. */
type Precinct = Outline & Readonly<{ at: Point; unit: number }>;

const FIXED: Readonly<Record<string, Precinct>> = Object.fromEntries(Object.entries(PRECINCTS).map(([id, line]) => [
  id, { ...outlineOf(line), at: [0, 0], unit: 1 } as const,
]));

/** All that can be chosen in the picture. 天机阁 comes first, as it floats before the others. */
export const PAINTED: readonly string[] = [WANDERER, ...Object.keys(FIXED)];

/** What of the picture belongs to a place or an immortal domain, at a moment and at so many CSS pixels per 亿里. */
export function precinctOf(id: string, seconds: number, scale: number): Precinct {
  if (id === WANDERER) return { ...WANDERING, at: wandererAt(seconds), unit: wandererWidth(scale) / scale };
  return FIXED[id];
}

/** How far inside a closed line a spot lies, or how far outside, as a negative number. */
export function depthIn(line: readonly Point[], [x, y]: Point): number {
  let nearest = Infinity;
  let inside = false;
  let previous = line[line.length - 1];
  for (const point of line) {
    const ax = previous[0];
    const ay = previous[1];
    const dx = point[0] - ax;
    const dy = point[1] - ay;
    const along = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    nearest = Math.min(nearest, (ax + along * dx - x) ** 2 + (ay + along * dy - y) ** 2);
    if ((ay > y) !== (point[1] > y) && x < ax + ((y - ay) / dy) * dx) inside = !inside;
    previous = point;
  }
  return Math.sqrt(nearest) * (inside ? 1 : -1);
}

/** Where a location is marked: where it is painted, or else at its recorded position; 天机阁 wherever it is at that moment. */
export function markOf(id: string, seconds = 0): Point | null {
  if (id === WANDERER) return wandererAt(seconds);
  const location = LOCATIONS.get(id);
  return SITES[id]?.anchor ?? (location && isPlace(location) ? location.at : null);
}
