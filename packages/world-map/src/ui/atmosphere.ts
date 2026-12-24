import { LANDS } from '@daoyuan/world-map/atlas';
import { SITES } from './art/sites';
import { smooth, type Disc, type Hue, type Living, type Motes, type Point, type Swarm, type Trail } from './living';
import type { Float } from './movement';

/** The effects the scene shader knows, by the number it takes. */
const EFFECT = { glow: 1, rays: 2 } as const;
type Effect = Readonly<{ kind: number; at: Point; radius: number; hue: Hue; strength: number }>;

const effect = (kind: keyof typeof EFFECT, at: Point, radius: number, hue: Hue, strength: number): Effect => ({ kind: EFFECT[kind], at, radius, hue, strength });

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
  effect('rays', [745, 9560], 330, [1, 0.84, 0.5], 0.5),             // 金道横空
  effect('glow', [4110, 9330], 190, [1, 0.82, 0.42], 0.5),
  effect('glow', [830, 7745], 190, [1, 0.46, 0.14], 0.8),            // 仙火熔岩长流不息
  effect('glow', [800, 10_880], 200, [0.2, 0.74, 0.95], 0.9),        // 幽蓝磷光与弱水河光
  effect('glow', [760, 12_190], 210, [1, 0.72, 0.5], 0.4),
];

const petals = (hue: Hue, second: Hue): Motes => ({ shape: 'petal', hue, second, count: 170, size: 11, speed: [0.5, -0.9], sway: 1, solid: 1 });
const embers = (hue: Hue = [1, 0.56, 0.17], second: Hue = [0.55, 0.07, 0.02]): Motes => ({ shape: 'ember', hue, second, count: 110, size: 5, speed: [0.22, 1.2], sway: 1 });
const lights = (hue: Hue, count = 70): Motes => ({ shape: 'glow', hue, count, size: 8, speed: [0.05, 0.45], sway: 0.9 });
const glints = (hue: Hue): Motes => ({ shape: 'star', hue, count: 90, size: 17, speed: [0, 0], sway: 0.25, spin: 0.03 });
const wisps = (hue: Hue): Motes => ({ shape: 'wisp', hue, count: 11, size: 12, speed: [0.24, 0.18], sway: 1.6 });

/** What drifts through the air of each place. Its hue is also the light of the place from afar. */
export const PLACE_MOTES: Readonly<Record<string, Motes>> = {
  luoyang: lights([1, 0.82, 0.45]), wanbaolou: lights([1, 0.84, 0.5], 40), baihuagu: petals([0.96, 0.8, 0.94], [0.7, 0.42, 0.78]), luoying: petals([1, 0.88, 0.92], [0.96, 0.5, 0.66]), qingqiu: petals([1, 0.86, 0.92], [0.95, 0.5, 0.66]), penglai: petals([1, 0.92, 0.86], [0.92, 0.6, 0.55]),
  qingyinhu: lights([0.62, 0.95, 0.88], 40), xinglingu: embers(), jiankang: lights([1, 0.76, 0.45], 50), wanfa: lights([1, 0.78, 0.4]), qianzhen: lights([0.72, 0.55, 1]), yunfu: lights([1, 0.86, 0.55], 50), lingxu: lights([0.75, 0.65, 1], 30),
  kunlun: lights([0.8, 0.92, 1], 60), shushan: lights([0.86, 0.94, 1], 50), zhaixing: glints([0.7, 0.78, 1]), suiceng: glints([0.82, 0.88, 1]), xingchenta: glints([0.78, 0.74, 1]), jingxiang: glints([0.86, 0.9, 1]), tianyuan: glints([0.86, 0.8, 1]), yunsheng: glints([0.72, 0.68, 0.9]),
  xuehai: embers([0.9, 0.16, 0.12], [0.3, 0.02, 0.03]), taiyang: embers(), xuezhao: wisps([0.45, 1, 0.72]), guzhanchang: embers([0.95, 0.22, 0.18], [0.35, 0.03, 0.05]), zangxian: wisps([0.36, 0.9, 0.72]), yinfeng: wisps([0.8, 0.9, 1]),
  huangquan: { shape: 'snow', hue: [0.62, 0.6, 0.58], count: 110, size: 4, speed: [0.12, -0.8], sway: 0.6, solid: 0.85 }, xumi: lights([1, 0.82, 0.4], 100), jianzhong: lights([0.86, 0.93, 1], 60), wanyao: embers([1, 0.66, 0.3], [0.5, 0.16, 0.04]), wuse: lights([0.72, 0.95, 0.86], 80), biyu: lights([0.75, 1, 0.96], 40),
  guanghan: { ...petals([0.93, 0.96, 1], [0.66, 0.76, 0.95]), count: 110, size: 7, speed: [0.2, -0.8] }, heiyuan: lights([0.4, 0.8, 1], 60), jingyue: lights([0.45, 0.85, 1], 40),
  juntian: lights([1, 0.88, 0.55], 90), qinghua: lights([0.75, 1, 0.6], 90), yanji: embers([1, 0.55, 0.16]), taibai: lights([0.88, 0.93, 1], 60), xuanming: wisps([0.25, 0.8, 1]), yaochi: petals([1, 0.88, 0.93], [0.93, 0.6, 0.74]),
};

/** A spot so many 亿里 from the middle of a place. */
const off = (id: string, east = 0, north = 0): Point => [SITES[id].view[0] + east, SITES[id].view[1] + north];

/** Petals nearer to the reader than those of the place itself, and a few that pass right by, large and out of focus. */
const drift = (id: string): readonly Swarm[] => [
  { kind: 'motes', at: off(id), radius: SITES[id].view[2] * 1.45, ...PLACE_MOTES[id], count: 64, size: 24, speed: [0.6, -0.9], depth: 0.2 },
  { kind: 'motes', at: off(id), radius: SITES[id].view[2] * 1.9, ...PLACE_MOTES[id], count: 7, size: 40, speed: [0.7, -0.8], soft: 0.35, depth: 0.5 },
];

/** An array on a platform of 千阵岭 whose carved rings light up and turn, and the light that stands on it. */
const array = (at: Point, radius: number, squash: number, height: number, seed: number): readonly Living[] => {
  const glyph: Disc = { kind: 'disc', look: 'glyph', at, radius, squash, turn: seed % 2 ? 1.1 : -0.8, hue: [0.66, 0.45, 1], second: [0.62, 0.82, 1], strength: 0.6, seed };
  return [glyph, { kind: 'patch', look: 'beam', at, size: [radius * 0.34, height], hue: [0.6, 0.38, 1], second: [0.9, 0.82, 1], strength: 0.7, seed }];
};
/** Lights that run along a line of stars the painting shows, and the stars on it, which twinkle one by one. */
const starLine = (points: readonly Point[], speed: number, lights = 2): Trail => ({ kind: 'trail', path: { form: 'curve', points }, hue: [0.62, 0.76, 1], width: 0.34, line: 0.12, lights, speed, tail: 34, stars: 4.6 });
const swordLight = (points: readonly Point[], speed: number): Trail => ({ kind: 'trail', path: { form: 'curve', points }, hue: [0.55, 0.86, 1], width: 0.5, line: 0, lights: 2, speed, tail: 52 });
/** Spirit light that runs in the ground into the tower of 万宝楼. */
const vein = (points: readonly Point[], lights: number): Trail => ({ kind: 'trail', path: { form: 'curve', points }, hue: [1, 0.84, 0.5], width: 0.5, line: 0.05, lights, speed: 12, tail: 15 });
/** A furnace that flies through 杏临谷 with its fire behind it. */
const furnace = (points: readonly Point[], speed: number): Trail => ({ kind: 'trail', path: { form: 'curve', points }, hue: [1, 0.5, 0.16], width: 0.55, line: 0, lights: 1, speed, tail: 34 });
const ghostFlame = (id: string, east: number, north: number, height: number, hue: Hue, seed: number): Living => ({ kind: 'patch', look: 'flame', at: off(id, east, north), size: [height * 0.6, height], hue, second: [0.8, 1, 0.94], strength: 0.95, seed });
const steam = (east: number, north: number, width: number, height: number, seed: number): Living => ({ kind: 'patch', look: 'plume', at: off('biyu', east, north), size: [width, height], hue: [0.96, 0.98, 0.98], second: [0.55, 0.66, 0.7], strength: 0.34, speed: 0.6, seed });
const arc = (at: Point, hue: Hue): Living => ({ kind: 'storm', at, radius: 9, hue, every: 2.6, reach: [18, 42], forks: 5, strength: 0.8, wild: true });
/** One of the nine golden rings over the summit of 须弥山, where it is painted. */
const ring = ([north, east, radius, squash]: readonly number[], index: number): Living => ({ kind: 'disc', look: 'halo', at: [east, north], radius, squash, turn: (index % 2 ? -1 : 1) * (2.4 + index * 0.4), hue: [1, 0.74, 0.28], second: [1, 0.95, 0.74], strength: 0.75 });

/** What lives over each place, drawn in this order. Spots are where the painting shows the thing. */
export const LIVING: Readonly<Record<string, readonly Living[]>> = {
  luoyang: [
    // 皇道龙气笼罩整座王城
    { kind: 'trail', path: { form: 'helix', at: [-5.4, -224], radius: [40, 5], height: 64, turns: 3.2, squash: 0.34 }, hue: [1, 0.74, 0.28], width: 0.5, line: 0.1, lights: 4, speed: 20, tail: 58 },
  ],
  wanbaolou: [
    // 连接三条极品灵脉
    vein([[-27.2, -84], [-19.6, -79.8], [-13.2, -76.6], [-6, -72.6], [-0.4, -69.1], [6, -67.2], [10, -65.8]], 3),
    vein([[-28.4, -42], [-22, -40], [-14, -39.4], [-6.5, -39.3], [-3.6, -36]], 1),
    vein([[10, -42.2], [1.2, -40], [-6, -39.3], [-3.6, -36]], 1),
    vein([[18, -20.6], [4.4, -22.4], [-2.8, -23.8], [-6.8, -26]], 1),
  ],
  kunlun: [
    // 瑶池夜映星河
    { kind: 'patch', look: 'twinkle', at: [-966, -302], size: [104, 28], hue: [0.76, 0.86, 1], strength: 0.8 },
    { kind: 'birds', at: off('kunlun', 20, 10), radius: 76, squash: 0.42, count: 8, hue: [0.97, 0.98, 1], minutes: 1.3, size: 6 },
  ],
  shushan: [
    // Swords ride from peak to peak.
    swordLight([off('shushan', -88, 16), off('shushan', -30, 52), off('shushan', 30, 60), off('shushan', 78, 22)], 58),
    swordLight([off('shushan', 92, -6), off('shushan', 40, 34), off('shushan', -20, 26), off('shushan', -72, -20)], 47),
    swordLight([off('shushan', -40, 82), off('shushan', -8, 40), off('shushan', 18, -4), off('shushan', 66, -46)], 66),
  ],
  xinglingu: [
    // 弟子驭炉穿行其中，丹火拖曳如流星过谷
    furnace([[-104, -1062], [-58, -1040], [-6, -1056], [44, -1048], [92, -1024]], 26),
    furnace([[96, -1090], [40, -1112], [-20, -1096], [-66, -1112], [-110, -1104]], 21),
  ],
  luoying: drift('luoying'),
  baihuagu: drift('baihuagu'),
  qingqiu: drift('qingqiu'),
  yaochi: drift('yaochi'),
  // The strokes of the bell cross the lake.
  qingyinhu: [{ kind: 'patch', look: 'ripples', at: [-462, -690], size: [150, 74], hue: [0.8, 0.96, 0.97], second: [0.01, 0.12, 0.16], strength: 0.34, speed: 0.6 }],
  qianzhen: [
    ...array([295.2, -396.9], 18.6, 0.3, 17, 2), ...array([242.4, -419.4], 16.4, 0.35, 25, 5), ...array([220.4, -387.3], 15, 0.29, 15, 3),
    ...array([309.2, -362.5], 12.8, 0.24, 9, 4), ...array([341.8, -381.9], 13.2, 0.29, 10, 7), ...array([295.9, -354.5], 7, 0.2, 18, 9),
  ],
  yunfu: [
    // 峰顶汇聚浓郁天雷灵气
    { kind: 'storm', at: off('yunfu', 8, 112), radius: 34, hue: [0.55, 0.64, 1], every: 9, reach: [50, 92], forks: 8, strength: 1 },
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
    arc([-50, 1259], [1, 0.93, 0.82]), arc([44, 1256], [0.42, 0.66, 1]), arc([79, 1244], [0.42, 0.66, 1]), arc([-82, 1222], [0.36, 1, 0.5]), arc([46, 1218], [1, 0.3, 0.34]), arc([-20, 1186], [1, 0.8, 0.34]),
  ],
  // 雷霆终年肆虐
  yunsheng: [{ kind: 'storm', at: off('yunsheng', 86, 78), radius: 60, hue: [0.76, 0.6, 1], every: 11, reach: [34, 76], forks: 7, strength: 0.9 }],
  // 惨绿磷火
  xuezhao: [[4, 4.5], [9, 8], [15.6, 6]].map(([east, height], seed) => ghostFlame('xuezhao', east, -30, height, [0.3, 0.95, 0.66], seed)),
  guzhanchang: [
    // 煞气冲天
    { kind: 'patch', look: 'column', at: off('guzhanchang', 29, -34), size: [24, 90], hue: [1, 0.14, 0.14], second: [0.05, 0.015, 0.025], strength: 0.8 },
    { kind: 'storm', at: off('guzhanchang', 20, 58), radius: 36, hue: [1, 0.36, 0.36], every: 14, reach: [30, 60], forks: 5, strength: 0.8 },
  ],
  // 尸火浮动
  zangxian: [[-25, -65, 15], [12.5, -65, 15], [3, -76, 14], [51.5, -73, 7], [-45, -73, 6], [26, -78, 6]].map(([east, north, height], seed) => ghostFlame('zangxian', east, north, height, [0.28, 0.9, 0.7], seed)),
  yinfeng: [{ kind: 'motes', at: off('yinfeng', 0, -20), radius: 70, ...wisps([0.7, 0.84, 1]), count: 8, size: 15 }],
  xingchenta: [
    { kind: 'patch', look: 'twinkle', at: off('xingchenta', 0, 16), size: [180, 170], hue: [0.8, 0.8, 1], strength: 0.9 },
    { kind: 'trail', path: { form: 'helix', at: [5, 3229], radius: [27, 17], height: 122, turns: 4, squash: 0.3 }, hue: [0.6, 0.58, 1], width: 0.36, line: 0.12, lights: 5, speed: 18, tail: 38, stars: 4 },
  ],
  xumi: [
    // 九重金轮
    ...[[48.1, -1926.6, 38.6, 0.101], [57.5, -1926.9, 33.2, 0.115], [67, -1926.9, 28.3, 0.122], [75.8, -1927.3, 23.6, 0.133], [84.1, -1927.4, 19, 0.137], [91.5, -1927.3, 15, 0.154], [98.1, -1927.5, 10.5, 0.168], [103.5, -1927.6, 6.4, 0.19], [107.7, -1927.5, 4.2, 0.18]].map(ring),
    // 雷霆锁链缠玄黑石塔
    { kind: 'storm', at: off('xumi', -49, -140), radius: 12, hue: [0.72, 0.62, 1], every: 8, reach: [34, 70], forks: 4, strength: 0.8 },
  ],
  // 偶现雷霆
  tianyuan: [{ kind: 'storm', at: off('tianyuan'), radius: 380, hue: [0.7, 0.66, 1], every: 15, reach: [160, 420], forks: 9, strength: 1 }],
  biyu: [steam(-59, 64, 24, 34, 1), steam(-14, 46, 60, 84, 2), steam(22, 55, 26, 44, 3), steam(70, 62, 28, 48, 4), steam(47, 33, 30, 44, 5)],
  juntian: [{ kind: 'birds', at: off('juntian', 0, 30), radius: 118, squash: 0.4, count: 9, hue: [1, 0.99, 0.95], minutes: -1.7, size: 8 }],
};

/** What floats in the painting: broken land, a palace on its chains, a city in the air, a beast on the wing and boats. Each stands clear of anything built, which would bend with the air around it. */
export const FLOATS: readonly Float[] = [
  // 五行碎层: 尽是破碎扭曲浮空岛
  { at: [-23.5, 1254], half: [30, 12], tilt: 0.33, rise: 1.7, swing: 0.8, period: 11, air: 6 },
  { at: [-22.1, 1274.6], half: [11.5, 6], tilt: 0.45, rise: 1.5, swing: 0.6, period: 8, air: 5 },
  { at: [-82.8, 1251], half: [7, 15], rise: 2, swing: 0.6, period: 9, air: 6 },
  { at: [-54, 1220], half: [27, 18], tilt: -0.25, rise: 1.6, swing: 0.7, period: 13, air: 6 },
  { at: [-18.2, 1210.2], half: [10.5, 6], rise: 1.7, swing: 0.9, period: 7, air: 4.5 },
  { at: [-8.2, 1197.6], half: [21, 11], tilt: 0.25, rise: 1.8, swing: 0.8, period: 10, air: 5 },
  { at: [45.9, 1268.8], half: [16, 8], tilt: -0.7, rise: 2, swing: 0.7, period: 9, air: 6 },
  { at: [26.8, 1267.6], half: [7, 4], tilt: -0.5, rise: 1.6, swing: 0.7, period: 6, air: 4.5 },
  { at: [37.6, 1242.9], half: [26.5, 15], tilt: -0.3, rise: 1.7, swing: 0.7, period: 12, air: 6 },
  { at: [57.1, 1222.3], half: [12.5, 5.5], tilt: 0.7, rise: 1.9, swing: 0.7, period: 8, air: 5 },
  { at: [83.5, 1241.9], half: [4.5, 8], tilt: -0.25, rise: 2.1, swing: 0.6, period: 7, air: 6 },
  { at: [97.6, 1248.6], half: [13, 5], tilt: 1, rise: 1.9, swing: 0.7, period: 8, air: 6 },
  { at: [-1.3, 1284.3], half: [4, 4], rise: 1.8, swing: 0.8, period: 6, air: 5 },
  { at: [15.8, 1206.6], half: [3, 3.6], rise: 1.6, swing: 0.8, period: 5, air: 4 },
  { at: [-72.4, 1205.1], half: [4.6, 4], rise: 1.8, swing: 0.7, period: 6, air: 5 },
  // 星道宗: stone that drifts around the island
  { at: [-107.3, 1575.9], half: [4, 6], tilt: 0.4, rise: 1.7, swing: 0.7, period: 7, air: 5 },
  { at: [-73.4, 1560], half: [3, 5.2], rise: 1.7, swing: 0.7, period: 8, air: 5 },
  { at: [-63.3, 1546], half: [2.6, 4.8], rise: 1.8, swing: 0.6, period: 6, air: 5 },
  { at: [-53.8, 1536.3], half: [2, 3], rise: 1.6, swing: 0.6, period: 7, air: 4 },
  { at: [50.3, 1525.4], half: [3, 4.8], tilt: -0.3, rise: 1.8, swing: 0.6, period: 8, air: 5 },
  // 太阳火殿被三十六根玄阳锁链吊于火山口上空，随岩浆脉冲起伏
  { at: [-47.8, -2014], half: [49, 21], rise: 1.3, swing: 0.4, period: 10, air: 7, below: 60 },
  // 八万里浮空巨型机关仙城
  { at: [1095, -768], half: [84, 58], rise: 0.9, period: 17, air: 26 },
  { at: [1224, -858], half: [20, 20], rise: 1.7, swing: 0.5, period: 9, air: 10 },
  // 星体级残破大陆悬浮于罡风层
  { at: [5612, 176], half: [116, 88], rise: 1.1, period: 21, air: 44 },
  { at: [5532, 87], half: [17, 15], rise: 1.6, swing: 0.6, period: 11, air: 7 },
  { at: [5522.7, 223.8], half: [4, 7], rise: 1.7, swing: 0.6, period: 7, air: 6 },
  { at: [5590.2, 236.3], half: [3.4, 4.2], rise: 1.6, swing: 0.6, period: 6, air: 5 },
  { at: [5595.6, 220.7], half: [2.8, 4.8], rise: 1.8, swing: 0.6, period: 8, air: 5 },
  { at: [5634.2, 185.3], half: [3.6, 7.4], rise: 1.7, swing: 0.6, period: 7, air: 6 },
  { at: [5644.2, 187.1], half: [2.7, 4.2], rise: 1.6, swing: 0.6, period: 6, air: 4 },
  { at: [5582.1, 99.2], half: [2.4, 6.2], rise: 1.8, swing: 0.6, period: 8, air: 5 },
  { at: [5647.1, 72.8], half: [4.2, 5], rise: 1.9, swing: 0.7, period: 7, air: 6 },
  // 仙岛 in the air beside other sects
  { at: [-671.4, -369.7], half: [23, 18], rise: 1.7, swing: 0.5, period: 12, air: 12 },
  { at: [-629.1, -378], half: [5, 7], rise: 1.8, swing: 0.6, period: 8, air: 6 },
  { at: [585.5, -698.2], half: [26, 27], rise: 1.5, swing: 0.4, period: 13, air: 14 },
  { at: [195.9, 213.6], half: [21, 21], rise: 1.6, swing: 0.4, period: 12, air: 12 },
  { at: [735.9, 7701.3], half: [8, 8.4], rise: 1.9, swing: 0.6, period: 8, air: 7 },
  { at: [737.4, 7686.7], half: [6.8, 6.6], rise: 1.8, swing: 0.6, period: 6, air: 5 },
  { at: [806, 7713.3], half: [7.6, 9.2], rise: 2, swing: 0.6, period: 9, air: 8 },
  // A winged beast of 灵墟宗 on the wind
  { at: [1440.4, -656.4], half: [24, 13], rise: 1.8, swing: 1.6, period: 9, air: 11 },
  // Boats on 青音湖
  { at: [-512.7, -684.3], half: [4.4, 4.2], rise: 0.4, swing: 0.8, period: 5, air: 5 },
  { at: [-467.7, -721], half: [6.4, 4.8], rise: 0.4, swing: 0.8, period: 6, air: 5 },
  { at: [-462.7, -653.6], half: [7.4, 3.8], rise: 0.3, swing: 0.3, period: 5, air: 3 },
];

/** Every layer, with the air of each place over what lives there. */
export const LAYERS: readonly Living[] = [
  ...Object.values(LIVING).flat(),
  ...Object.entries(PLACE_MOTES).map(([id, motes]): Swarm => ({ kind: 'motes', at: off(id), radius: SITES[id].view[2], ...motes })),
];

/** What the lore says fills the air of each land, and the immortal realm above them all. */
const WEATHER: Readonly<Record<string, Motes>> = {
  beiming: { shape: 'snow', hue: [0.95, 0.97, 1], count: 260, size: 6, speed: [-46, -62], sway: 16, solid: 0.9 },
  nanli: { shape: 'ember', hue: [1, 0.5, 0.2], second: [0.5, 0.06, 0.02], count: 130, size: 4.5, speed: [14, 34], sway: 20 },
  ximo: { shape: 'sand', hue: [0.98, 0.86, 0.62], count: 240, size: 3, speed: [150, -8], sway: 6, solid: 0.7 },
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
