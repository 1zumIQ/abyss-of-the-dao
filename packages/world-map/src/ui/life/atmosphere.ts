import { LANDS, type Point } from '@daoyuan/world-map/atlas';
import { GHOSTS_PICTURE } from '../art/ghosts';
import { REFLECTIONS } from '../art/moons';
import { markOf, SITES } from '../art/sites';
import { THREE_SUNS } from '../art/suns';
import { clamp, smooth } from '../math';
import { hushAt } from './duel';
import type { Dial, Hue, Living, Motes, Patch, Ring, Storm, Surge, Swarm, Trail, Vein } from './living';
import { PAINTED_LINES, PAINTED_POSTS, PAINTED_RIVER, PAINTED_SKYLINE, PAINTED_STARS } from './painted-light';
import { FURNACE_WAYS, SWORD_WAYS } from './ways';

type Effect = Readonly<{ kind: 'glow' | 'rays'; at: Point; radius: number; hue: Hue; strength: number }>;

const effect = (kind: Effect['kind'], at: Point, radius: number, hue: Hue, strength: number): Effect => ({ kind, at, radius, hue, strength });

/** Where painted light pulses or stands in rays, as the lore of the place describes it. */
export const EFFECTS: readonly Effect[] = [
  effect('glow', [-10, -235], 118, [1, 0.8, 0.42], 0.6),              // 皇道龙气笼罩整座王城
  effect('glow', [272, -395], 100, [0.62, 0.42, 1], 0.35),            // 阵纹
  effect('glow', [-905, -345], 46, [1, 0.42, 0.22], 0.9),            // 丹霞洞地火涌赤霞
  effect('glow', [8, -1060], 104, [1, 0.5, 0.25], 0.8),              // 万年火灵化成的赤金锁链
  effect('glow', [812, -560], 92, [1, 0.42, 0.72], 0.8),             // 绯红姻缘灵光
  effect('glow', [1095, -768], 126, [1, 0.72, 0.34], 0.6),           // 灵光流转不息
  effect('glow', [0, 1550], 128, [0.5, 0.58, 1], 0.9),               // 周天星辰阵纹
  effect('glow', [0, 1217], 108, [0.72, 0.8, 1], 0.9),               // 绚丽致命的光暴
  effect('glow', [-128, -1525], 60, [0.45, 0.95, 0.74], 1),          // 惨绿磷火
  effect('glow', [-4, -1530], 62, [0.95, 0.2, 0.22], 1),             // 煞气冲天
  effect('glow', [8, -1790], 86, [0.36, 0.86, 0.7], 1),              // 尸火浮动
  effect('glow', [-288, -1955], 96, [0.72, 0.84, 0.95], 0.6),        // 惨白幽光飘荡山谷
  effect('glow', [-36, -2036], 92, [1, 0.42, 0.18], 1),              // 随岩浆脉冲起伏
  effect('rays', [-1932, 62], 210, [1, 0.8, 0.4], 0.7),              // 亿万佛光自发流转
  effect('glow', [1812, 1108], 62, [1, 0.5, 0.24], 0.7),             // 赤金裸露，金煞灼空
  effect('glow', [2720, -715], 150, [0.55, 0.88, 0.86], 0.5),        // 五色霞光
  effect('glow', [5605, 40], 150, [1, 0.78, 0.5], 0.9),              // 霞光万丈
  effect('glow', [0, 3105], 118, [0.7, 0.76, 1], 0.5),               // 月华终年倾洒
  effect('glow', [0, 3286], 116, [0.66, 0.6, 1], 0.7),
  effect('rays', [742, 9640], 300, [1, 0.8, 0.42], 1.1),             // 金道横空
  effect('glow', [4110, 9330], 190, [1, 0.82, 0.42], 0.5),
  effect('glow', [830, 7745], 190, [1, 0.46, 0.14], 0.8),            // 仙火熔岩长流不息
  effect('glow', [800, 10_880], 200, [0.2, 0.74, 0.95], 0.9),        // 幽蓝磷光与弱水河光
  effect('glow', [760, 12_190], 210, [1, 0.72, 0.5], 0.4),
];

const petals = (hue: Hue, second: Hue): Motes => ({ shape: 'petal', hue, second, count: 170, size: 11, speed: [0.5, -0.9], sway: 1, solid: 1 });
const embers = (hue: Hue = [1, 0.56, 0.17], second: Hue = [0.55, 0.07, 0.02]): Motes => ({ shape: 'ember', hue, second, count: 110, size: 5, speed: [0.22, 1.2], sway: 1 });
const lights = (hue: Hue, count = 70): Motes => ({ shape: 'glow', hue, count, size: 8, speed: [0.05, 0.45], sway: 0.9 });
const glints = (hue: Hue): Motes => ({ shape: 'star', hue, count: 90, size: 17, speed: [0, 0], sway: 0.25, spin: 0.03 });
const wisps = (hue: Hue): Motes => ({ shape: 'wisp', hue, count: 11, size: 54, speed: [0.1, 0.05], sway: 1.2 });

/** What drifts through the air of each place. Its hue is also the light of the place from afar. */
export const PLACE_MOTES: Readonly<Record<string, Motes>> = {
  luoyang: lights([1, 0.82, 0.45]), wanbaolou: lights([1, 0.84, 0.5], 40), baihuagu: petals([0.96, 0.8, 0.94], [0.7, 0.42, 0.78]), luoying: petals([1, 0.88, 0.92], [0.96, 0.5, 0.66]), qingqiu: petals([1, 0.86, 0.92], [0.95, 0.5, 0.66]), penglai: petals([1, 0.92, 0.86], [0.92, 0.6, 0.55]),
  qingyinhu: lights([0.62, 0.95, 0.88], 40), xinglingu: embers(), jiankang: lights([1, 0.76, 0.45], 50), wanfa: lights([1, 0.78, 0.4]), qianzhen: lights([0.72, 0.55, 1]), yunfu: lights([1, 0.86, 0.55], 50), lingxu: lights([0.75, 0.65, 1], 30),
  kunlun: lights([0.8, 0.92, 1], 60), shushan: lights([0.86, 0.94, 1], 50), zhaixing: glints([0.7, 0.78, 1]), suiceng: glints([0.82, 0.88, 1]), xingchenta: glints([0.78, 0.74, 1]), jingxiang: lights([1, 0.87, 0.62], 34), tianyuan: glints([0.86, 0.8, 1]), yunsheng: glints([0.72, 0.68, 0.9]),
  xuehai: embers([0.9, 0.16, 0.12], [0.3, 0.02, 0.03]), taiyang: embers(), xuezhao: wisps([0.45, 1, 0.72]), guzhanchang: embers([0.95, 0.22, 0.18], [0.35, 0.03, 0.05]), zangxian: wisps([0.36, 0.9, 0.72]), yinfeng: wisps([0.8, 0.9, 1]),
  huangquan: { shape: 'snow', hue: [0.62, 0.6, 0.58], count: 110, size: 4, speed: [0.12, -0.8], sway: 0.6, solid: 0.85 }, xumi: lights([1, 0.82, 0.4], 100), jianzhong: lights([0.86, 0.93, 1], 60), wanyao: embers([1, 0.66, 0.3], [0.5, 0.16, 0.04]), wuse: lights([0.72, 0.95, 0.86], 80), biyu: lights([0.75, 1, 0.96], 40),
  guanghan: { ...petals([0.93, 0.96, 1], [0.66, 0.76, 0.95]), count: 110, size: 7, speed: [0.2, -0.8] }, heiyuan: lights([0.4, 0.8, 1], 60), jingyue: lights([0.45, 0.85, 1], 40),
  juntian: lights([1, 0.88, 0.55], 90), qinghua: lights([0.75, 1, 0.6], 90), yanji: embers([1, 0.55, 0.16]), taibai: lights([0.88, 0.93, 1], 60), xuanming: wisps([0.25, 0.8, 1]), yaochi: petals([1, 0.88, 0.93], [0.93, 0.6, 0.74]),
};

/** The light of each place, by which it is found from afar. */
export const BEACONS: readonly Readonly<{ id: string; at: Point; hue: Hue }>[] = Object.entries(PLACE_MOTES).flatMap(([id, { hue }]) => {
  const at = markOf(id);
  return at ? [{ id, at, hue }] : [];
});
/** CSS pixels per 亿里 from which a place has a mark instead of its light: the places then stand far enough apart to be clicked. */
const MARKED_FROM = 0.26;
/**
 * How far a view is from there, from -1 to 1 over half a doubling of the zoom. Below 0 every place is a light, which draws together
 * into a point; from 0 on it is a mark, which grows out of that point. The painting and the names both go by this, so no place ever shows both.
 */
export const markedness = (scale: number) => clamp(Math.log2(scale / MARKED_FROM) * 4, -1, 1);

/** A spot so many 亿里 from the middle of a place. */
const off = (id: string, east = 0, north = 0): Point => [SITES[id].view[0] + east, SITES[id].view[1] + north];

/** Petals nearer to the reader than those of the place itself, and a few that pass right by, large and out of focus. */
const drift = (id: string): readonly Swarm[] => [
  { kind: 'motes', at: off(id), radius: SITES[id].view[2] * 1.45, ...PLACE_MOTES[id], count: 64, size: 24, speed: [0.6, -0.9], depth: 0.2 },
  { kind: 'motes', at: off(id), radius: SITES[id].view[2] * 1.9, ...PLACE_MOTES[id], count: 7, size: 40, speed: [0.7, -0.8], soft: 0.35, depth: 0.5 },
];

const [CYAN, ORANGE, VIOLET, GOLD, LAVA, CORPSE]: readonly Hue[] = [[0.45, 0.82, 1], [1, 0.62, 0.24], [0.66, 0.45, 1], [1, 0.8, 0.38], [1, 0.5, 0.22], [0.32, 0.9, 0.74]];
/** An array on whose middle a beam stands that far to either side; its light falls on the near side of the rings as well. */
const dial = (rings: readonly Ring[], turn: number, [east, half]: readonly [east: number, half: number], hue: Hue, seed: number): Dial => {
  const [, north, , up] = rings[rings.length - 1];
  return { kind: 'dial', rings, turn, beam: { east, half, foot: north - up, top: north + up }, hue, strength: 0.8, seed };
};
/** Lights that run along a line of stars the painting shows, and the stars on it, which twinkle one by one. */
const starLine = (points: readonly Point[], speed: number, lights = 2): Trail => ({ kind: 'trail', path: { form: 'curve', points }, hue: [0.62, 0.76, 1], width: 0.34, line: 0.12, lights, speed, tail: 34, stars: 4.6 });
/** Light that runs through painted lines: how wide they are, how far apart its lights and how long their tails, and how fast it goes. */
const vein = (paths: Vein['paths'], hue: Hue, [width, gap, tail, speed]: readonly [width: number, gap: number, tail: number, speed: number], strength = 1): Vein => ({ kind: 'vein', paths, hue, width, gap, tail, speed, strength });
/** Paint around a spot that breathes in its own colour. */
const breath = (at: Point, size: Patch['size'], hue: Hue, strength: number, seed: number): Patch => ({ kind: 'patch', look: 'glow', at, size, hue, strength, seed });
/** A painted beam that streams from its foot, or down to it where the speed is negative. */
const jet = (at: Point, size: Patch['size'], hue: Hue, speed: number, surge?: Surge): Patch => ({ kind: 'patch', look: 'jet', at, size, hue, strength: 1, speed, seed: surge?.source, surge });
/** The light a source throws on what stands around it. */
const cast = (at: Point, size: Patch['size'], hue: Hue, strength: number, surge?: Surge): Patch => ({ kind: 'patch', look: 'cast', at, size, hue, strength, seed: surge?.source, surge });
/** Light that runs out from the heart of a web of painted threads. */
const web = (at: Point, size: Patch['size'], hue: Hue, late: number): Patch => ({ kind: 'patch', look: 'swell', at, size, hue, strength: 2.4, speed: 0.42, seed: 29 + late, surge: { every: 6, source: 29, late } });
/** A painted sign that lights up when its turn has come. */
const sign = (at: Point, size: Patch['size'], hue: Hue, turn: number): Patch => ({ kind: 'patch', look: 'sign', at, size, hue, strength: 1.3, surge: { every: 9, source: 21, late: turn * 0.5, fade: 1.5 } });
/** The talismans of 云符山 from the foot of the mountain up: where the middle of each is, how wide and how high, and whether it is written in gold. */
const TALISMANS: readonly (readonly [east: number, north: number, across: number, up: number, gold?: true])[] = [
  [14.7, 359.5, 4, 24], [-17.2, 397, 4.6, 28], [-31.7, 405, 5, 14], [-37.2, 420, 5, 12], [-14.4, 432.8, 6, 9], [-4.7, 433, 5, 14], [2.8, 433.2, 7, 11, true], [13.3, 434.5, 6, 19, true], [20.9, 434.6, 6, 12], [28.2, 433.4, 5, 13], [49.7, 425.5, 6, 18], [70.7, 423.5, 5, 10],
];
/** Painted fire that stands on a spot. */
const fire = (at: Point, size: Patch['size'], hue: Hue, seed: number): Patch => ({ kind: 'patch', look: 'burn', at, size, hue, strength: 0.6, speed: 1.2, seed });
const ghostFlame = (id: string, east: number, north: number, height: number, hue: Hue, seed: number): Living => ({ kind: 'patch', look: 'flame', at: off(id, east, north), size: [height * 0.6, height], hue, second: [0.8, 1, 0.94], strength: 0.95, seed });
/** Steam or smoke, where the painting shows it rise. */
const plume = (at: Point, width: number, height: number, seed: number, strength = 0.6): Living => ({ kind: 'patch', look: 'plume', at, size: [width, height], hue: [0.96, 0.98, 0.98], second: [0.55, 0.66, 0.7], strength, speed: 0.6, seed });
const arc = (at: Point, hue: Hue, strength = 0.8): Living => ({ kind: 'storm', at, radius: 9, hue, every: 7.5, reach: [18, 42], forks: 5, strength, wild: true });
/** One of the nine golden rings over the summit of 须弥山, where it is painted. */
const ring = ([north, east, radius, squash]: readonly number[], index: number): Living => ({ kind: 'halo', at: [east, north], radius, squash, turn: (index % 2 ? -1 : 1) * (2.4 + index * 0.4), hue: [1, 0.74, 0.28], second: [1, 0.95, 0.74], strength: 0.75 });

/** What lives over each place, drawn in this order. Spots are where the painting shows the thing. */
export const LIVING: Readonly<Record<string, readonly Living[]>> = {
  // 皇道龙气笼罩整座王城: it coils about the palace and climbs its spire.
  luoyang: [
    { ...vein(PAINTED_LINES.luoyang, [1, 0.74, 0.32], [2.6, 78, 32, 21], 2.4), onward: true, halo: 4.2, body: 0.9 },
    { ...vein(PAINTED_LINES.luoyangStrands, [1, 0.76, 0.36], [3, 62, 26, 14], 1.3), halo: 3, body: 0.3 },
    { ...vein(PAINTED_LINES.luoyangSpire, [1, 0.74, 0.32], [1.2, 46, 12, 15], 2), halo: 3, body: 0.8 },
  ],
  // 九层高楼，连接三条极品灵脉: their light runs into the tower and climbs it, storey by storey.
  wanbaolou: [
    { ...vein(PAINTED_LINES.wanbaolou, [1, 0.94, 0.76], [2.4, 40, 16, 13], 2), halo: 3.4, body: 0.6 },
    { ...vein(PAINTED_LINES.wanbaolouTower, [1, 0.8, 0.42], [20, 0, 26, 21], 2), halo: 9, surge: { every: 6, source: 17 } },
  ],
  kunlun: [
    // 瑶池夜映星河
    { kind: 'patch', look: 'twinkle', at: [-966, -302], size: [104, 28], hue: [0.76, 0.86, 1], strength: 1.5, stars: PAINTED_STARS.kunlun },
    // 丹霞洞地火涌赤霞
    cast([-905, -345], [62, 54], [1, 0.42, 0.2], 2.4, { every: 3.6, source: 19, fade: 1 }),
    // Cranes on their round about the upper palace
    { kind: 'birds', at: [-985, -197], radius: 84, squash: 0.36, count: 8, hue: [0.97, 0.98, 1], minutes: 1.1, size: 6.5 },
  ],
  // Swords ride between the peaks: now one alone, now two whose ways cross, and now the air is empty.
  shushan: [{ kind: 'flight', look: 'sword', turns: SWORD_WAYS, every: 1.6, speed: 170, length: 15, hue: [0.12, 0.48, 1], strength: 1 }],
  xinglingu: [
    // Smoke of the furnaces behind the western hall
    plume([-10, -1079], 13, 27, 7, 0.5),
    // 万年火灵化成的赤金锁链
    { ...vein(PAINTED_LINES.xinglingu, [1, 0.5, 0.26], [3.4, 42, 13, 14], 3), halo: 5, body: 0.6 },
    // 弟子驭炉穿行其中，丹火拖曳如流星过谷
    { kind: 'flight', look: 'furnace', turns: FURNACE_WAYS, every: 3.4, speed: 54, length: 8, hue: [1, 0.52, 0.18], strength: 1 },
  ],
  // 绯红姻缘灵光 rises through the great peach tree into its blossoms.
  luoying: [
    { ...vein(PAINTED_LINES.luoying, [1, 0.58, 0.92], [6, 0, 30, 17], 1.6), join: 4, halo: 3.6, body: 0.2, surge: { every: 5.5, source: 18 } },
    { kind: 'patch', look: 'swell', at: [842, -524], size: [190, 110], hue: [1, 0.6, 0.72], strength: 1, speed: 0.34, seed: 8, surge: { every: 5.5, source: 18, late: 2.6 } },
    ...drift('luoying'),
  ],
  baihuagu: drift('baihuagu'),
  qingqiu: drift('qingqiu'),
  yaochi: drift('yaochi'),
  // The strokes of the bell cross the lake.
  qingyinhu: [{ kind: 'patch', look: 'ripples', at: REFLECTIONS[0].at, size: [150, 74], hue: [0.8, 0.96, 0.97], second: [0.01, 0.12, 0.16], strength: 0.34, speed: 0.6 }],
  // 无数玄金齿轮、上古阵盘昼夜咬合运转
  wanfa: [
    // The arrays light up in turn, and never closer than half a second.
    // Light falls into the first array, spreads over its disc, falls on the wheels around it and runs on through the small blue lights of the city.
    cast([1165.6, -780], [92, 66], CYAN, 3, { every: 2.7, source: 1, late: 0.5 }),
    { ...dial([[1165.7, -784.8, 1.9, 0.42], [1165.5, -784.9, 4.5, 0.8], [1165.6, -785.1, 7.3, 1.1]], 5, [1165.7, 1.2], CYAN, 1), strength: 1.6, surge: { every: 2.7, source: 1, late: 0.5 } },
    jet([1165.65, -784.9], [2.3, 17.6], [0.26, 0.68, 1], -15, { every: 2.7, source: 1 }),
    { ...vein(PAINTED_LINES.wanfaRings, CYAN, [0.8, 9, 5, 9], 2), halo: 1.6 },
    { kind: 'patch', look: 'swell', at: [1165.6, -781], size: [400, 240], hue: [0.24, 0.72, 1], strength: 3, speed: 0.3, seed: 5, surge: { every: 2.7, source: 1, late: 0.5, each: 2 } },
    { kind: 'motes', at: [1165.6, -780], radius: 7, shape: 'glow', hue: [0.55, 0.88, 1], count: 160, size: 6, speed: [0.05, 1.3], sway: 0.7 },
    // 赤火符阵: it crackles and throws sparks.
    cast([1206.8, -788], [74, 54], ORANGE, 2.8, { every: 2.7, source: 1, late: 1.05, fade: 0.45 }),
    { ...dial([[1205.9, -792.2, 5.5, 0.95], [1205.8, -792.35, 8.2, 1.52]], 0, [1207.2, 0.6], ORANGE, 2), strength: 1.5, runes: 22, surge: { every: 2.7, source: 1, late: 1.05 } },
    { kind: 'patch', look: 'burn', at: [1207.2, -793], size: [6.5, 11.4], hue: ORANGE, strength: 0.8, speed: 1.9, seed: 2 },
    { ...vein(PAINTED_LINES.wanfaBolt, [1, 0.8, 0.5], [0.8, 0, 9, 34], 2), loose: true, join: 0.7, halo: 2.6, body: 1, surge: { every: 2.7, source: 1, late: 1.05 } },
    { kind: 'motes', at: [1207.3, -788.5], radius: 8, ...embers(), count: 200, size: 5, speed: [0.12, 1.5] },
    // The violet one streams upward, and motes wind about it.
    cast([1004.8, -768], [50, 38], [0.84, 0.52, 1], 0.9, { every: 2.7, source: 1, late: 1.6 }),
    { ...dial([[1004.9, -771.15, 4.7, 0.5], [1005, -771.25, 7, 0.88]], 0, [1004.7, 0.5], [1, 0.66, 0.6], 3), strength: 0.8, runes: 20, surge: { every: 2.7, source: 1, late: 1.6 } },
    { ...jet([1004.65, -771.1], [1.7, 10.6], [0.8, 0.46, 0.98], 7, { every: 2.7, source: 1, late: 1.6 }), strength: 0.6 },
    { kind: 'motes', at: [1004.7, -766], radius: 4.2, shape: 'glow', hue: [0.9, 0.62, 1], count: 110, size: 15, speed: [0, 1.6], sway: 0.3, spin: 1.7 },
    // Its violet sister in the east is a lotus of light. Both open together: light wells up in its heart, runs through the rays and round the petals, and the rings on the floor answer. In between it breathes and sparkles.
    cast([1252.4, -786], [40, 30], [0.62, 0.4, 1], 0.8, { every: 2.7, source: 1, late: 1.6 }),
    { ...dial([[1250.2, -791.1, 5.7, 0.8], [1251.1, -791.25, 6.9, 0.96], [1251.5, -791.6, 8.35, 1.32]], 0, [1252.45, 0.5], [0.74, 0.56, 1], 5), strength: 0.8, runes: 24, surge: { every: 2.7, source: 1, late: 1.6 } },
    breath([1252.4, -784.6], [15, 14], [0.6, 0.38, 1], 0.4, 3),
    { ...vein(PAINTED_LINES.wanfaLotus, [0.78, 0.62, 1], [0.7, 0, 4.5, 8], 2), second: [0.7, 0.46, 1], join: 1.4, halo: 1.2, body: 0.4, surge: { every: 2.7, source: 1, late: 1.6 } },
    { kind: 'patch', look: 'swell', at: [1252.4, -789.6], size: [19, 23], hue: [0.64, 0.44, 1], strength: 1.3, speed: 0.7, seed: 11, surge: { every: 2.7, source: 1, late: 1.6 } },
    { kind: 'motes', at: [1252.4, -783.5], radius: 6.5, shape: 'glow', hue: [0.8, 0.6, 1], count: 100, size: 8, speed: [0.05, 1.2], sway: 0.7 },
    { kind: 'motes', at: [1252.3, -783.8], radius: 6, shape: 'star', hue: [0.9, 0.8, 1], count: 14, size: 11, speed: [0, 0], sway: 0.2 },
    // Light runs out over the great compass, along its spokes and round its rim.
    { ...dial([[1049.9, -835.8, 3.9, 1.28], [1050.1, -836.2, 6.63, 2.35], [1050.4, -836.4, 10.5, 3.63], [1049.8, -837.6, 18.6, 6.6]], 2.4, [1049.7, 0.4], [1, 0.78, 0.42], 4), beam: { east: 1049.7, half: 0.5, foot: -836.1, top: -832.6 }, strength: 2, surge: { every: 4.2, source: 4 } },
  ],
  // 阵盘: the painted rings of every platform turn, light rises in the beams on them, and a ring of light goes from one to the next.
  qianzhen: [
    ...[
      dial([[294.2, -396.7, 4, 1.17], [294.5, -396.8, 6.57, 2], [295.3, -396.9, 10.1, 3.38], [295.5, -397, 17.8, 5.75]], 2.6, [294.6, 1], VIOLET, 1),
      dial([[242, -419.4, 4.16, 1.33], [241.9, -419.5, 7.26, 2.43], [241.9, -419.6, 11.6, 4.18], [242.1, -419.6, 16.3, 5.45]], -2.2, [241.3, 1.2], VIOLET, 2),
      dial([[219.6, -387.2, 4.38, 1.25], [219.3, -387.4, 7.5, 2.25], [220, -387.9, 13.9, 4.2]], 2.4, [220, 0.9], VIOLET, 3),
      dial([[308.8, -362.3, 3.77, 0.8], [308.9, -362.4, 5.56, 1.27], [308.8, -362.4, 8.86, 2.14], [308.4, -362.5, 13, 3.05]], -2.8, [309.1, 0.8], VIOLET, 4),
      dial([[341.6, -381.8, 3.87, 0.94], [341.5, -381.9, 6.23, 1.59], [342, -382, 8.71, 2.33], [341.3, -382.1, 13.2, 3.32]], 2.5, [341.5, 1], VIOLET, 5),
      dial([[295.5, -354.3, 3.92, 0.74], [295.4, -354.5, 6.4, 1.35]], -3, [295.7, 0.7], VIOLET, 6),
      dial([[231.1, -379.3, 4.45, 1.05], [231.5, -379.4, 7.4, 1.68]], 2.8, [231.3, 0.6], VIOLET, 7),
      dial([[350.6, -371.7, 3.8, 0.71], [350.9, -371.9, 6.3, 1.25]], -2.6, [350.7, 0.6], VIOLET, 8),
    ].map((platform, index) => ({ ...platform, strength: 1.2, surge: { every: 7.5, source: 33, late: index * 0.55 } })),
    { kind: 'vein', paths: [
      [[294.4, -396.4], [294.6, -391], [294.8, -386.6]], [[241.5, -419], [241.2, -409], [240.8, -396.5]], [[220, -387], [220.2, -380], [220.4, -372]],
      [[309, -362], [309.2, -358], [309.4, -353]], [[341.5, -381.5], [341.7, -377], [341.9, -372.5]], [[295.6, -354.2], [295.7, -346], [295.9, -336.5]], [[231.3, -379.2], [231.3, -374], [231.3, -367]], [[350.7, -371.6], [350.7, -368]],
      [[231.7, -409], [231.6, -396]],
    ], hue: VIOLET, width: 2.4, gap: 9, tail: 5.5, speed: 5, strength: 1.5 },
  ],
  // The palace is lit from within.
  jiankang: [breath([268, -772], [44, 34], [1, 0.52, 0.26], 0.7, 1)],
  // Where beasts are tamed: light runs from post to post round either ring, and spreads over its carved floor. The gate in the rock breathes.
  lingxu: [
    { ...dial([[1487.8, -740, 5.3, 1.65], [1487.6, -740.1, 7.3, 2.25], [1487.4, -740.2, 9.9, 2.85], [1487.1, -740.4, 12.5, 3.85]], 0, [1486.9, 0.6], VIOLET, 5), strength: 1.3, surge: { every: 4.3, source: 27 } },
    { ...dial([[1410.1, -769, 4.8, 1.35], [1409.9, -769.1, 6.8, 2], [1409.8, -769, 9.1, 2.55], [1409.7, -768.8, 10.9, 3.1]], 0, [1409.8, 0.6], VIOLET, 6), strength: 1.3, surge: { every: 4.7, source: 28 } },
    { kind: 'patch', look: 'twinkle', at: [1487, -737], size: [46, 18], hue: [0.62, 0.42, 1], strength: 3.4, stars: PAINTED_POSTS.east, chase: 0.27 },
    { kind: 'patch', look: 'twinkle', at: [1410, -766], size: [42, 16], hue: [0.62, 0.42, 1], strength: 3.4, stars: PAINTED_POSTS.west, chase: 0.24 },
    cast([1573, -766], [60, 60], [0.58, 0.36, 1], 2.4, { every: 4.6, source: 20, fade: 1.2 }),
  ],
  yunfu: [
    // One talisman wakes after the other, up the mountain.
    ...TALISMANS.map(([east, north, across, up, gold], index) => sign([east, north], [across, up], gold ? [1, 0.72, 0.24] : [0.22, 0.56, 1], index)),
    // 峰顶汇聚浓郁天雷灵气: the orb gathers it until it leaves as a bolt.
    { kind: 'storm', at: [10.4, 463], radius: 6, hue: [0.55, 0.7, 1], every: 9, reach: [50, 92], forks: 8, strength: 0.42, source: 26 },
    { kind: 'motes', shape: 'paper', at: off('yunfu', 8, 72), radius: 74, hue: [0.96, 0.86, 0.58], second: [0.72, 0.13, 0.08], count: 26, size: 18, speed: [0, 0], sway: 1, spin: 0.2, solid: 1 },
  ],
  zhaixing: [
    // 外环周天星辰阵纹
    { kind: 'patch', look: 'twinkle', at: off('zhaixing', 0, 20), size: [280, 170], hue: [0.72, 0.82, 1], strength: 0.8 },
    starLine([[-87.5, 1593.1], [-101.3, 1596.1], [-119.7, 1597], [-133.4, 1601], [-140.3, 1609.2], [-135.9, 1617], [-129.8, 1621.8], [-117, 1627.2], [-106.3, 1630.5], [-96.8, 1633.6], [-85.4, 1636.5], [-75, 1638.6], [-57.9, 1641.5], [-38.6, 1645.2], [-21.8, 1647.8], [-8.8, 1649.5], [22.7, 1652], [39.3, 1652.9], [61.5, 1654.6], [70.9, 1655.4]], 24, 3),
    starLine([[-49.6, 1652.6], [-39.1, 1655.5], [-25.4, 1657.8], [-4.4, 1662.3], [25.8, 1663.7], [44.4, 1662.6], [55.3, 1661], [71.7, 1657.5], [86.7, 1652.3], [95.8, 1646.2], [97.1, 1643.3], [93.1, 1638.7], [84.4, 1634.7], [72, 1630.8], [56, 1627.3]], 21, 3),
    starLine([[3, 1647.9], [-8.8, 1649.5], [-19.6, 1651.3], [-25.2, 1653.1], [-27.4, 1655.4], [-25.4, 1657.8], [-10.9, 1658.8], [20.3, 1658], [39.3, 1652.9], [48.9, 1649.3], [57.7, 1644.3], [63.2, 1636.7], [59.5, 1630.5], [55.3, 1627.6]], 18),
    starLine([[60.2, 1642.8], [80.3, 1640.6], [93.1, 1638.7], [113.5, 1634.7], [125.6, 1631.3], [134.1, 1628.2], [138.5, 1625.2], [139.8, 1621.6], [137.3, 1617.2], [129, 1611.1], [124.2, 1608.7], [118.9, 1606.1]], 20),
    starLine([[107.2, 1611.6], [120.4, 1609.6], [134.4, 1607.5], [151.4, 1602.7], [158.4, 1599.2], [165.8, 1590.8], [160.3, 1583], [146.6, 1575.6], [130.7, 1565], [120, 1561.2], [111.5, 1559.7], [93.9, 1558.5], [83.3, 1558.9]], 20),
    starLine([[-98.5, 1569.2], [-77.3, 1569.7], [-52.8, 1568], [-41.3, 1569.6], [-33.9, 1571.1], [-19.3, 1575], [6.6, 1581.3], [24.4, 1588.1], [48.1, 1598.2]], 22),
    starLine([[-73.6, 1546.1], [-54.5, 1540.6], [-38.8, 1540.3], [-22.3, 1541.9], [-4.5, 1543.8], [17.6, 1546.9], [36.4, 1549.8], [52, 1552.4], [67.2, 1556.4]], 19),
  ],
  suiceng: [
    { kind: 'patch', look: 'twinkle', at: [6, 1232], size: [74, 52], hue: [0.8, 0.86, 1], strength: 0.9 },
    arc([-50, 1259], [1, 0.93, 0.82], 0.4), arc([44, 1256], [0.42, 0.66, 1]), arc([79, 1244], [0.42, 0.66, 1]), arc([-82, 1222], [0.36, 1, 0.5]), arc([46, 1218], [1, 0.3, 0.34]), arc([-20, 1186], [1, 0.8, 0.34]),
  ],
  // 雷霆终年肆虐
  yunsheng: [
    { kind: 'storm', at: off('yunsheng', 86, 78), radius: 60, hue: [0.76, 0.6, 1], every: 6, reach: [34, 76], forks: 7, strength: 1 },
    cast([5700, 226], [110, 44], LAVA, 1.4, { every: 2.4, source: 22 }),
  ],
  // 惨绿磷火
  xuezhao: [[4, 4.5], [9, 8], [15.6, 6]].map(([east, height], seed) => ghostFlame('xuezhao', east, -30, height, [0.3, 0.95, 0.66], seed)),
  guzhanchang: [
    // 煞气冲天
    { kind: 'patch', look: 'column', at: off('guzhanchang', 29, -34), size: [24, 90], hue: [1, 0.14, 0.14], second: [0.05, 0.015, 0.025], strength: 0.8 },
    { kind: 'storm', at: off('guzhanchang', 20, 58), radius: 36, hue: [1, 0.36, 0.36], every: 14, reach: [30, 60], forks: 5, strength: 0.8 },
  ],
  // 尸火浮动
  zangxian: [
    // The fires in the bowls flare up and light the square, some of them float up the stairs, and the eyes over the door take their light.
    ...([[-20, -1781, 11, 11], [18.5, -1782, 11, 11], [8.7, -1792.5, 11, 12], [-40.3, -1788.8, 5, 7], [-4.9, -1786, 4.5, 6], [31.6, -1792.6, 5.5, 8], [48.8, -1791.2, 5, 7]] as const).map(([east, north, width, height], seed) => ({ ...fire([east, north], [width, height], CORPSE, seed), strength: 1.3, speed: 1.5 })),
    cast([0, -1782], [130, 62], CORPSE, 1.7, { every: 3.4, source: 23, fade: 1 }),
    { kind: 'procession', look: 'flame', way: [[8.7, -1784], [11.5, -1777], [16, -1766], [20, -1757], [20.5, -1748]], count: 3, speed: 2.6, size: [9, 4.5], hue: CORPSE, second: [0.8, 1, 0.94], strength: 1.1 },
    ...[16.9, 23.8].map((east) => cast([east, -1734.6], [7.5, 5.5], CORPSE, 3.4, { every: 3.4, source: 23, late: 1.1, fade: 1.3 })),
  ],
  yinfeng: [{ kind: 'motes', at: off('yinfeng', 0, -20), radius: 70, ...wisps([0.7, 0.84, 1]), count: 9, size: 68 }],
  xingchenta: [
    // Light climbs its storeys, of which there are said to be ninety-nine.
    { ...vein(PAINTED_LINES.xingchenta, [0.42, 0.6, 1], [40, 0, 50, 34], 2), halo: 16, surge: { every: 6.5, source: 24 } },
    { kind: 'patch', look: 'twinkle', at: off('xingchenta', 0, 16), size: [180, 170], hue: [0.8, 0.8, 1], strength: 0.9 },
    { kind: 'trail', path: { form: 'helix', at: [5, 3229], radius: [27, 17], height: 122, turns: 4, squash: 0.3 }, hue: [0.6, 0.58, 1], width: 0.36, line: 0.12, lights: 5, speed: 18, tail: 38, stars: 4 },
  ],
  xumi: [
    // 亿万佛光自发流转: it wells up under the nine golden rings and runs down the mountain, now strong and now faint, and only gold answers.
    ...([[2.6, 0.2, 0], [1.2, 0.27, 4.2]] as const).map(([strength, speed, late]): Patch => ({ kind: 'patch', look: 'swell', at: [-1927, 60], size: [430, 760], hue: [1, 0.7, 0.08], strength, speed, seed: 25 + late, surge: { every: 9.2, source: 25, late } })),
    // 九重金轮
    ...[[48.1, -1926.6, 38.6, 0.101], [57.5, -1926.9, 33.2, 0.115], [67, -1926.9, 28.3, 0.122], [75.8, -1927.3, 23.6, 0.133], [84.1, -1927.4, 19, 0.137], [91.5, -1927.3, 15, 0.154], [98.1, -1927.5, 10.5, 0.168], [103.5, -1927.6, 6.4, 0.19], [107.7, -1927.5, 4.2, 0.18]].map(ring),
    // 雷霆锁链缠玄黑石塔
    { kind: 'storm', at: off('xumi', -49, -140), radius: 12, hue: [0.72, 0.62, 1], every: 8, reach: [34, 70], forks: 4, strength: 0.8 },
  ],
  // 偶现雷霆
  tianyuan: [
    { ...vein(PAINTED_LINES.tianyuan, [1, 0.84, 0.68], [64, 640, 300, 170], 2.2), second: [1, 0.76, 0.52], loose: true, join: 60, halo: 40, body: 0.12 },
    { kind: 'storm', at: off('tianyuan'), radius: 380, hue: [0.7, 0.66, 1], every: 12, reach: [160, 420], forks: 9, strength: 1 },
  ],
  // The dragon of light circles the palace: a wave runs through it from head to tail, its mane shimmers and the crystal wall answers.
  heiyuan: [
    { ...vein(PAINTED_LINES.heiyuan, [0.62, 0.86, 1], [14, 0, 78, 46], 2.6), second: [0.14, 0.5, 1], onward: true, loose: true, halo: 7.5, body: 0.25, surge: { every: 10, source: 11 } },
    { ...vein(PAINTED_LINES.heiyuanMane, [0.62, 0.86, 1], [9, 0, 60, 30], 2), second: [0.14, 0.5, 1], loose: true, halo: 6, surge: { every: 10, source: 11 } },
    { ...vein(PAINTED_LINES.heiyuanWall, [0.6, 0.88, 1], [4.4, 0, 34, 24], 2), second: [0.2, 0.62, 1], onward: true, halo: 6, body: 0.4, surge: { every: 10, source: 11 } },
  ],
  // Light climbs the stairs and the tower of glass, and spreads over its rings of walls.
  jingyue: [
    { ...vein(PAINTED_LINES.jingyue, [0.34, 0.7, 1], [10, 0, 24, 17], 2.4), halo: 8, body: 0.4, surge: { every: 5.5, source: 13 } },
    { kind: 'patch', look: 'swell', at: [5.4, 2850], size: [190, 110], hue: [0.5, 0.86, 1], strength: 1.8, speed: 0.45, seed: 3, surge: { every: 5.5, source: 13, late: 2.6 } },
  ],
  // 冰玉桂树常年飘落凝霜冰花: light climbs trunk and branches, the blossoms light up in turn, and frost flowers fall from the crown.
  guanghan: [
    { ...vein(PAINTED_LINES.guanghan, [0.6, 0.84, 1], [11, 0, 44, 27], 2.4), join: 9, halo: 7, surge: { every: 7, source: 12 } },
    { kind: 'patch', look: 'swell', at: [24, 3156], size: [240, 106], hue: [0.62, 0.86, 1], strength: 1.8, speed: 0.34, seed: 4, surge: { every: 7, source: 12, late: 1.8 } },
    { kind: 'motes', at: [6, 3150], radius: 84, ...petals([0.95, 0.98, 1], [0.7, 0.82, 1]), count: 120, size: 11, speed: [0.25, -1.1] },
  ],
  // 五色灵瘴: gold runs down the great tree, and from the heart of every pavilion light runs out along the threads it is woven of.
  wuse: [
    vein(PAINTED_LINES.wuse, GOLD, [3, 24, 14, 8]),
    breath([2690, -643], [70, 26], GOLD, 0.6, 1),
    web([2646, -716], [112, 92], [1, 0.46, 0.44], 0), web([2817, -677], [112, 96], [0.62, 0.86, 1], 1.8), web([2768, -601], [100, 60], [0.62, 1, 0.88], 0.9), web([2858, -728], [80, 50], [0.86, 0.92, 1], 2.7),
  ],
  // 主峰矿脉赤金裸露: it glows in its seams, and again and again a wave of light runs through the whole peak.
  wanyao: [
    { ...vein(PAINTED_LINES.wanyao, [1, 0.74, 0.32], [7, 44, 20, 11], 2), halo: 6, body: 0.2 },
    { kind: 'patch', look: 'swell', at: [1806, 1112], size: [150, 130], hue: [1, 0.56, 0.24], strength: 1.6, speed: 0.4, seed: 6, surge: { every: 5, source: 14 } },
  ],
  // 霞光万丈
  penglai: [{ ...vein(PAINTED_LINES.penglai, [1, 0.84, 0.6], [15, 62, 30, 17], 1.4), halo: 8 }],
  // The pillars draw light out of the sea of blood, two and two, one pair after the other: it climbs in their red banners, seams and windows.
  xuehai: [
    ...PAINTED_LINES.xuehai.map(([[east, foot], , [, top]], index): Patch => ({ kind: 'patch', look: 'swell', at: [east, foot], size: [22, (top - foot) * 2.4], hue: [1, 0.17, 0.14], strength: 3.4, speed: 0.55, seed: index, surge: { every: 6.5, source: 42, late: Math.floor(index / 2) * 0.55 } })),
    ...PAINTED_LINES.xuehai.map(([[east, foot], , [, top]], index) => cast([east, foot * 0.55 + top * 0.45], [28, (top - foot) * 1.6], [1, 0.3, 0.24], 1.7, { every: 6.5, source: 42, late: (Math.floor(index / 2) + 1) * 0.55, fade: 0.8 })),
    breath([28, -1926], [12, 16], [1, 0.36, 0.2], 1, 1),
  ],
  // 随岩浆脉冲起伏: fire falls from the palace into the crater, and its lake answers in rings.
  taiyang: [
    cast([-47.3, -2064], [96, 60], [1, 0.62, 0.3], 1, { every: 3.2, source: 15, late: 1.1 }),
    jet([-47.3, -2073.5], [1.5, 30], [1, 0.72, 0.36], -20, { every: 3.2, source: 15 }),
    { kind: 'patch', look: 'swell', at: [-47.3, -2074.5], size: [58, 17], hue: [1, 0.68, 0.36], strength: 1.6, speed: 0.9, seed: 2, surge: { every: 3.2, source: 15, late: 1.1 } },
    breath([-47.3, -2012], [9, 11], [1, 0.72, 0.3], 1.2, 2),
  ],
  huangquan: [
    // 怨魂漂浮嚎叫
    { kind: 'procession', look: 'soul', way: PAINTED_RIVER, count: 5, speed: 5, size: [11, 25], hue: [0.8, 0.92, 0.82], strength: 1.2 },
    vein(PAINTED_LINES.huangquan, [1, 0.4, 0.3], [2, 40, 18, 5]),
  ],
  // Sword light wakes in the mound and passes from blade to blade. It rests while the swords fight.
  jianzhong: [
    { ...vein(PAINTED_LINES.swordsEast, [0.7, 0.9, 1], [3.4, 104, 15, 30], 3), onward: true, halo: 3.4, body: 0.7, hushed: ({ duel }) => hushAt(duel ?? 0) },
    { ...vein(PAINTED_LINES.swordsWest, [0.7, 0.9, 1], [3.4, 117, 15, 27], 3), onward: true, halo: 3.4, body: 0.7, hushed: ({ duel }) => hushAt(duel ?? 0) },
  ],
  // 大地是映星虚空: its stars twinkle, light runs through its galaxy, and now and then one falls.
  jingxiang: [
    { ...vein(PAINTED_LINES.galaxy, [0.72, 0.8, 1], [20, 104, 48, 17], 2.6), second: [0.3, 0.5, 1], halo: 7 },
    { kind: 'patch', look: 'twinkle', at: [-1552, -184], size: [170, 66], hue: [0.8, 0.88, 1], strength: 1.8, stars: PAINTED_STARS.jingxiang },
  ],
  // The great columns of steam are painted and rise by themselves; the thinnest gets some of its own.
  biyu: [plume(off('biyu', 17, 57), 26, 30, 4)],
  // 金道横空: waves of light travel along all the golden roads to the palace.
  juntian: [
    // Great lights travel to the palace from every side, far through the clouds.
    { ...vein(PAINTED_LINES.juntian, [1, 0.86, 0.46], [17, 310, 110, 58], 1.5), halo: 20 },
    { ...vein(PAINTED_LINES.juntianStair, [1, 0.82, 0.36], [3, 74, 34, 30], 2.6), halo: 3 },
    { kind: 'patch', look: 'swell', at: [742, 9712], size: [330, 110], hue: [1, 0.86, 0.5], strength: 1.4, speed: 0.4, seed: 7, surge: { every: 4.6, source: 16 } },
    { kind: 'birds', at: [743, 9696], radius: 142, squash: 0.17, count: 9, hue: [1, 0.99, 0.95], minutes: -1.7, size: 8 },
  ],
  // 建木: light flows through its golden veins, from the bough into the trunk and down to the roots.
  qinghua: [{ ...vein(PAINTED_LINES.qinghua, [1, 0.8, 0.36], [6, 86, 38, 30], 2), join: 7, halo: 5, body: 0.4 }],
  // 仙火熔岩长流不息
  yanji: [
    // Three suns hang over the burning land.
    ...THREE_SUNS.map(([east, north, radius], seed): Patch => ({ kind: 'patch', look: 'sun', at: [east, north], size: [radius * 3.2, radius * 3.2], hue: [1, 0.55, 0.14], strength: 0.5, seed })),
    { ...vein(PAINTED_LINES.yanji, LAVA, [4, 58, 24, 15], 2), halo: 4.5, body: 0.3 },
    { kind: 'fire', skyline: PAINTED_SKYLINE, height: 50, hue: [1, 0.52, 0.2], strength: 1, seed: 1 },
    breath([770, 7716], [150, 60], [1, 0.62, 0.24], 0.8, 2),
    { kind: 'motes', at: [830, 7808], radius: 44, ...embers(), count: 150, size: 6, speed: [0.3, 1.5] },
  ],
  // A light climbs the blade, and the knot in it answers.
  taibai: [{ ...vein(PAINTED_LINES.taibai, [0.42, 0.68, 1], [8, 92, 30, 25], 1.9), halo: 9, body: 0.45 }, vein(PAINTED_LINES.taibaiKnot, [0.42, 0.68, 1], [2.4, 92, 30, 25], 2.6)],
  // 幽蓝磷光, each flame where it is painted, a few of them hanging in the air
  xuanming: ([
    [696.7, 10_950.4, 9, 19], [742, 10_957, 8, 14], [787.6, 11_005.3, 9, 16], [663.9, 10_882, 7, 15], [671.4, 10_876.5, 9, 21], [683.7, 10_844, 10, 19], [688.1, 10_854, 6, 16], [692.8, 10_839, 7, 14],
    [715.3, 10_822, 12, 20], [708.4, 10_836, 6, 14], [753.1, 10_876.5, 6, 15], [766.9, 10_858.3, 6, 14], [757.1, 10_845.2, 6, 14], [764.9, 10_833.6, 7, 15], [736, 10_819, 6, 15], [807.3, 10_865.5, 9, 20],
    [928.4, 10_931.6, 5, 11], [873.9, 10_948.2, 5, 9],
  ] as const).map(([east, north, width, height], seed) => fire([east, north], [width, height], CYAN, seed)),
};

/** Beyond the east eave of 万宝楼. It borrows a distant strike's instant, so it has no turn of its own in `LIVING`. */
export const THUNDER: Storm = {
  kind: 'storm', at: [16, 64], radius: 1.8, hue: [.52, .76, 1], every: 19, reach: [17, 23], forks: 5, strength: .87,
};

/** Layers in painting order. The stars and motes take their seeds from their positions in this list. */
export const LAYERS: readonly Living[] = [
  ...Object.values(LIVING).flat(),
  ...Object.entries(PLACE_MOTES).map(([id, motes]): Swarm => ({ kind: 'motes', at: off(id), radius: SITES[id].view[2], ...motes })),
  // On the near side of the drifting souls of 黄泉冥河引, at the foot of the white lilies on the west bank.
  {
    kind: 'ghosts', height: 7.6, picture: GHOSTS_PICTURE,
    way: [[-306, -2135.8], [-311, -2138], [-318, -2139.7], [-325, -2141.4], [-331, -2143.6], [-337, -2145.7],
      [-343, -2148.8], [-349, -2152.3], [-352.5, -2155.7], [-358, -2158.2], [-361, -2159]],
  },
  THUNDER,
];

/** What the lore says fills the air of each land, and the immortal realm above them all. */
const WEATHER: Readonly<Record<string, Motes>> = {
  beiming: { shape: 'snow', hue: [0.95, 0.97, 1], count: 260, size: 6, speed: [-46, -62], sway: 16, solid: 0.9 },
  nanli: { shape: 'ember', hue: [1, 0.5, 0.2], second: [0.5, 0.06, 0.02], count: 130, size: 4.5, speed: [14, 34], sway: 20 },
  ximo: { shape: 'sand', hue: [0.95, 0.76, 0.46], count: 190, size: 2.6, speed: [130, -10], sway: 26, solid: 0.55 },
  qingmu: { shape: 'leaf', hue: [0.62, 0.74, 0.32], second: [0.36, 0.5, 0.16], count: 34, size: 11, speed: [15, -14], sway: 26, solid: 0.9 },
  zhongzhou: { shape: 'glow', hue: [1, 0.9, 0.64], count: 60, size: 6, speed: [7, 9], sway: 18 },
};
const HEAVEN: Motes = { shape: 'glow', hue: [1, 0.93, 0.76], count: 80, size: 6.5, speed: [10, 12], sway: 22 };
const HEAVEN_FROM = 6400;
/** 亿里 over which the weather of a land thins out inside its borders. */
const BORDER = 260;

/** The weather over a spot, each kind with how much of it there is; at sea there is none. */
export function weatherAt(east: number, north: number): readonly Readonly<{ motes: Motes; amount: number }>[] {
  return [
    ...LANDS.flatMap(({ id, extent }) => {
      if (!extent) return [];
      const [westmost, southmost, eastmost, northmost] = extent;
      return [{ motes: WEATHER[id], amount: smooth(Math.min(east - westmost, eastmost - east, north - southmost, northmost - north) / BORDER) }];
    }),
    { motes: HEAVEN, amount: smooth((north - HEAVEN_FROM) / BORDER) },
  ].filter(({ amount }) => amount > 0);
}
