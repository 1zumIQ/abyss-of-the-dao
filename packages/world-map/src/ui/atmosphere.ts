type Point = readonly [east: number, north: number];
type Hue = readonly [red: number, green: number, blue: number];

/** The effects the scene shader knows, by the number it takes. */
const EFFECT = { maelstrom: 1, glow: 2, lightning: 3, boiling: 4, rays: 5 } as const;
type Effect = Readonly<{ kind: number; at: Point; radius: number; hue: Hue; strength: number }>;

const effect = (kind: keyof typeof EFFECT, at: Point, radius: number, hue: Hue, strength: number): Effect => ({ kind: EFFECT[kind], at, radius, hue, strength });

/** What moves in the painted places, as their lore describes them. */
export const EFFECTS: readonly Effect[] = [
  effect('glow', [-10, -235], 118, [1, 0.8, 0.42], 0.6),              // 皇道龙气笼罩整座王城
  effect('glow', [272, -395], 100, [0.62, 0.42, 1], 1.1),            // 阵纹
  effect('glow', [-905, -345], 46, [1, 0.42, 0.22], 0.9),            // 丹霞洞地火涌赤霞
  effect('glow', [8, -1060], 104, [1, 0.5, 0.25], 0.8),              // 万年火灵化成的赤金锁链
  effect('glow', [812, -560], 92, [1, 0.42, 0.72], 0.8),             // 绯红姻缘灵光
  effect('glow', [1095, -768], 126, [1, 0.72, 0.34], 0.6),           // 灵光流转不息
  effect('lightning', [14, 402], 96, [0.62, 0.7, 1], 0.9),           // 峰顶汇聚浓郁天雷灵气
  effect('glow', [0, 1550], 128, [0.5, 0.58, 1], 0.9),               // 周天星辰阵纹
  effect('glow', [0, 1217], 108, [0.72, 0.8, 1], 0.9),               // 绚丽致命的光暴
  effect('lightning', [0, 1217], 112, [0.8, 0.84, 1], 0.5),
  effect('glow', [-128, -1525], 60, [0.45, 0.95, 0.74], 1),          // 惨绿磷火
  effect('glow', [-4, -1530], 62, [0.95, 0.2, 0.22], 1),             // 煞气冲天
  effect('glow', [8, -1790], 86, [0.36, 0.86, 0.7], 1),              // 尸火浮动
  effect('glow', [-288, -1955], 96, [0.72, 0.84, 0.95], 0.6),        // 惨白幽光飘荡山谷
  effect('boiling', [20, -1950], 74, [0.9, 0.16, 0.14], 0.9),        // 血海终年沸腾
  effect('glow', [-36, -2036], 92, [1, 0.42, 0.18], 1),              // 随岩浆脉冲起伏
  effect('rays', [-1932, 62], 210, [1, 0.8, 0.4], 0.7),              // 亿万佛光自发流转
  effect('glow', [1812, 1108], 62, [1, 0.5, 0.24], 0.7),             // 赤金裸露，金煞灼空
  effect('glow', [2720, -715], 150, [0.55, 0.88, 0.86], 0.5),        // 五色霞光
  effect('maelstrom', [5600, -20], 400, [0, 0, 0], 1),               // 归墟形成无尽涡流
  effect('glow', [5605, 40], 150, [1, 0.78, 0.5], 0.9),              // 霞光万丈
  effect('lightning', [5700, 215], 150, [0.76, 0.6, 1], 0.8),        // 雷霆终年肆虐
  effect('glow', [0, 3105], 118, [0.7, 0.76, 1], 0.5),               // 月华终年倾洒
  effect('maelstrom', [0, 2940], 92, [0, 0, 0], 0.9),                // 夺命旋转深渊漩涡
  effect('maelstrom', [5, 2832], 84, [0, 0, 0], 0.7),
  effect('glow', [0, 3286], 116, [0.66, 0.6, 1], 0.7),
  effect('lightning', [740, 5950], 520, [0.7, 0.66, 1], 0.55),       // 偶现雷霆
  effect('rays', [745, 9560], 330, [1, 0.84, 0.5], 0.5),             // 金道横空
  effect('glow', [4110, 9330], 190, [1, 0.82, 0.42], 0.5),
  effect('glow', [830, 7745], 190, [1, 0.46, 0.14], 0.8),            // 仙火熔岩长流不息
  effect('glow', [800, 10_880], 200, [0.2, 0.74, 0.95], 0.9),        // 幽蓝磷光与弱水河光
  effect('glow', [760, 12_190], 210, [1, 0.72, 0.5], 0.4),
];

/** Motes in the air: snow, sand, embers, petals. Speeds are pixels per second for weather, radii per life around a place. */
export type Motes = Readonly<{
  hue: Hue;
  count: number;
  size: number;
  speed: readonly [x: number, y: number];
  sway?: number;
  spin?: number;
  /** 1 covers what lies behind it, as snow and petals do; 0 adds light to it. */
  solid?: number;
  /** Petals are slender and tumble. */
  slender?: number;
}>;

const petals = (hue: Hue): Motes => ({ hue, count: 80, size: 7, speed: [0.5, -0.9], sway: 1, solid: 0.9, slender: 1 });
const embers = (hue: Hue = [1, 0.5, 0.2]): Motes => ({ hue, count: 90, size: 5, speed: [0.16, 0.9], sway: 0.7 });
const lights = (hue: Hue, count = 70): Motes => ({ hue, count, size: 6, speed: [0.05, 0.45], sway: 0.9 });
const stars = (hue: Hue): Motes => ({ hue, count: 110, size: 5, speed: [0, 0], sway: 0.25, spin: 0.09 });
const wisps = (hue: Hue): Motes => ({ hue, count: 26, size: 15, speed: [0.35, 0.25], sway: 1.8 });

export const PLACE_MOTES: Readonly<Record<string, Motes>> = {
  luoyang: lights([1, 0.82, 0.45]), wanbaolou: lights([1, 0.84, 0.5], 40), baihuagu: petals([0.93, 0.72, 0.9]), luoying: petals([1, 0.72, 0.82]), qingqiu: petals([1, 0.76, 0.86]), penglai: petals([1, 0.88, 0.78]),
  qingyinhu: lights([0.62, 0.95, 0.88], 40), xinglingu: embers(), jiankang: lights([1, 0.76, 0.45], 50), wanfa: lights([1, 0.78, 0.4]), qianzhen: lights([0.72, 0.55, 1]), yunfu: lights([1, 0.86, 0.55], 50), lingxu: lights([0.75, 0.65, 1], 30),
  kunlun: lights([0.8, 0.92, 1], 60), shushan: lights([0.86, 0.94, 1], 50), zhaixing: stars([0.7, 0.78, 1]), suiceng: stars([0.82, 0.88, 1]), xingchenta: stars([0.78, 0.74, 1]), jingxiang: stars([0.86, 0.9, 1]), tianyuan: stars([0.86, 0.8, 1]), yunsheng: stars([0.72, 0.68, 0.9]),
  xuehai: { ...embers([0.85, 0.14, 0.14]), solid: 0.5 }, taiyang: embers(), xuezhao: wisps([0.45, 1, 0.72]), guzhanchang: embers([0.9, 0.18, 0.2]), zangxian: wisps([0.36, 0.9, 0.72]), yinfeng: wisps([0.8, 0.9, 1]),
  huangquan: { hue: [0.62, 0.6, 0.58], count: 110, size: 4, speed: [0.12, -0.8], sway: 0.6, solid: 0.85 }, xumi: lights([1, 0.82, 0.4], 100), jianzhong: lights([0.86, 0.93, 1], 60), wanyao: embers([1, 0.62, 0.28]), wuse: lights([0.72, 0.95, 0.86], 80), biyu: lights([0.75, 1, 0.96], 40),
  guanghan: { hue: [0.92, 0.95, 1], count: 110, size: 6, speed: [0.2, -0.8], sway: 1, solid: 0.9, slender: 0.4 }, heiyuan: lights([0.4, 0.8, 1], 60), jingyue: lights([0.45, 0.85, 1], 40),
  juntian: lights([1, 0.88, 0.55], 90), qinghua: lights([0.75, 1, 0.6], 90), yanji: embers([1, 0.55, 0.16]), taibai: lights([0.88, 0.93, 1], 60), xuanming: wisps([0.25, 0.8, 1]), yaochi: petals([1, 0.84, 0.9]),
};

/** What the lore says fills the air of each land. */
const WEATHER: Readonly<Record<string, Motes>> = {
  beiming: { hue: [0.95, 0.97, 1], count: 260, size: 5, speed: [-46, -62], sway: 16, solid: 0.9 },
  nanli: { hue: [1, 0.46, 0.18], count: 130, size: 4.5, speed: [14, 34], sway: 20 },
  ximo: { hue: [0.96, 0.82, 0.58], count: 240, size: 3, speed: [150, -8], sway: 6, solid: 0.7 },
  qingmu: { hue: [0.8, 0.96, 0.6], count: 90, size: 4.5, speed: [9, -8], sway: 26 },
  zhongzhou: { hue: [1, 0.9, 0.64], count: 60, size: 4, speed: [7, 9], sway: 18 },
  heaven: { hue: [1, 0.93, 0.76], count: 80, size: 4.5, speed: [10, 12], sway: 22 },
};

/** The weather at a spot, or none over the open sea. */
export function weatherAt(east: number, north: number): Motes | null {
  if (north > 6400) return WEATHER.heaven;
  if (north > 1500) return Math.abs(east) < 1900 && north < 4500 ? WEATHER.beiming : north < 2250 && east > 1650 && east < 5750 ? WEATHER.qingmu : null;
  if (north < -1520) return Math.abs(east) < 2100 && north > -4700 ? WEATHER.nanli : null;
  if (east < -1500) return east > -4200 ? WEATHER.ximo : null;
  if (east > 1650) return east < 5750 ? WEATHER.qingmu : null;
  return WEATHER.zhongzhou;
}
