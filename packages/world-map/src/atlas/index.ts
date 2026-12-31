/**
 * The world's places as the latest game version's lore records them. Every
 * `scene` and `quote` is verbatim from the lore entry it names, and every
 * position follows from the distances in `DISTANCES`; atlas.lore.test.ts checks
 * both. The README explains the derivation and the statements that conflict.
 *
 * Positions are [east, north] in 亿里 (a hundred million li) from the centre of
 * 中央神州.
 */
export type Plane = 'xuantian' | 'immortal';
export type Point = readonly [east: number, north: number];
export type Extent = readonly [west: number, south: number, east: number, north: number];

type Residence = Readonly<{
  /** Factions seated here. */
  affiliations?: readonly string[];
  /** Characters whose own entry, or this place's, puts them here. */
  residents?: readonly string[];
}>;

export type Land = Residence & Readonly<{
  id: string;
  plane: Plane;
  name: string;
  lore: number;
  scene: string;
  /** Where an immortal domain lies, as the lore words it. */
  bearing?: string;
  /** Its recorded extent as [west, south, east, north]; an immortal domain has a direction but no distances. */
  extent?: Extent;
}>;

export type Place = Residence & Readonly<{
  id: string;
  name: string;
  /** Where it stands, as the lore names it. */
  seat: string;
  lore: number;
  /** Null for a place that belongs to no land: it wanders, or wraps the world. */
  land: string | null;
  /** Null when the lore names a surrounding but no position. */
  at: Point | null;
  /** Height over the ground in 亿里; negative below it. */
  height?: number;
  /** The coordinate the lore leaves open, drawn on its land's middle line. */
  open?: 'latitude' | 'longitude';
  scene: string;
}>;

export type Distance = Readonly<{ from: string; to: string; distance: number; lore: number; quote: string }>;

/** 天机阁, the place that has no place: it drifts. */
export const WANDERER = 'tianji';

export const LANDS: readonly Land[] = [
  { id: 'zhongzhou', plane: 'xuantian', name: '中央神州', lore: 27, extent: [-1500, -1500, 1500, 1500], scene: '存在大量悬浮于空中的仙山岛屿与广阔的人族仙城与凡人城郭', residents: ['萝敏', '红莲', '岚清影', '岚德', '艾瑟莉雅', '百铃', '樊月汐', '檀虹羽'] },
  { id: 'qingmu', plane: 'xuantian', name: '东极青木域', lore: 89, extent: [1800, -2250, 5600, 2250], scene: '覆盖极为茂密的莽荒密林，存在参天巨木', affiliations: ['万蛛谷'], residents: ['龙傲飞', '代安池', '苏辰', '慕清弦', '苏灿灿', '辟易川'] },
  { id: 'nanli', plane: 'xuantian', name: '南离火洲', lore: 114, extent: [-2000, -4580, 2000, -1580], scene: '地表呈现暗红色，分布大量喷发的地火炎山', residents: ['江楚楚', '红莲'] },
  { id: 'beiming', plane: 'xuantian', name: '北冥雪原', lore: 115, extent: [-1750, 1535, 1750, 4335], scene: '地表终年被厚重冰雪覆盖，存在不化玄冰层', residents: ['韩月灵', '云初未来'] },
  { id: 'ximo', plane: 'xuantian', name: '西漠佛国', lore: 243, extent: [-4120, -1750, -1620, 1750], scene: '广袤的荒漠地形，植被稀少', residents: ['古娜扎'] },
  { id: 'yaochi', plane: 'immortal', name: '云上瑶池', lore: 136, bearing: '仙界最高空', scene: '悬浮于仙界最高空的永月仙莲灵域', affiliations: ['云上瑶池'] },
  { id: 'juntian', plane: 'immortal', name: '钧天仙域', lore: 130, bearing: '仙界正中', scene: '此地仙气浓郁到凝为七彩祥云，宫阙浮空，金道横空', affiliations: ['天庭'] },
  { id: 'qinghua', plane: 'immortal', name: '青华仙域', lore: 131, bearing: '仙界极东', scene: '域内尽是原始仙林与参天古木，更有建木、扶桑等开天神木', affiliations: ['玉灵宫', '上古妖族圣地', '先天仙族'] },
  { id: 'yanji', plane: 'immortal', name: '炎极仙域', lore: 132, bearing: '仙界最南端', scene: '天空悬有三轮烈日，大地之上仙火熔岩长流不息', affiliations: ['极乐宗', '太古王族'] },
  { id: 'taibai', plane: 'immortal', name: '太白仙域', lore: 133, bearing: '仙界极西', scene: '大地如铸，山峰如利剑倒插天穹', affiliations: ['真灵血脉'] },
  { id: 'xuanming', plane: 'immortal', name: '玄冥仙域', lore: 134, bearing: '仙界最北端', scene: '无日月星辰，唯见幽蓝磷光与弱水河光', affiliations: ['阴煞宗'] },
];

export const PLACES: readonly Place[] = [
  { id: 'luoyang', name: '大周仙朝', seat: '神都洛阳', lore: 77, land: 'zhongzhou', at: [0, -283], scene: '神都坐落九条至尊龙脉汇聚之地，整座城池环绕万丈星辰铁铸就的巍峨高墙', affiliations: ['大周仙朝'], residents: ['燕重微', '柳青螭', '夜魅魇', '毋忘'] },
  { id: 'wanbaolou', name: '万宝楼', seat: '中域腹地', lore: 273, land: 'zhongzhou', at: null, scene: '九层高楼，连接三条极品灵脉', affiliations: ['万宝楼'], residents: ['白疏影'] },
  { id: 'kunlun', name: '昆仑道门', seat: '昆仑神山', lore: 188, land: 'zhongzhou', at: [-1000, -283], scene: '昆仑神山悬云海，主峰天柱刺穹，三十六道玉瀑垂落三千丈', affiliations: ['昆仑道门'] },
  { id: 'shushan', name: '蜀山剑门', seat: '蜀山群峰', lore: 31, land: 'zhongzhou', at: [-700, -283], scene: '蜀山悬浮于万仞云海之上，群峰玉宇连绵，灵瀑流光，风荡剑鸣不绝', affiliations: ['蜀山剑门'], residents: ['九歌', '卡斯蒂利亚·哈布斯堡'] },
  { id: 'baihuagu', name: '合欢宗', seat: '百花谷', lore: 34, land: 'zhongzhou', at: [-209, -624], scene: '明面百花谷群山环伺，遍地四季常开的珍稀仙葩', affiliations: ['合欢宗'] },
  { id: 'qingyinhu', name: '青玉宗', seat: '青音湖', lore: 247, land: 'zhongzhou', at: [-400, -683], scene: '整片宗门以辽阔澄澈的青音湖为核心，环湖林立温润青玉奇石', affiliations: ['青玉宗'] },
  { id: 'xinglingu', name: '湮丹宗', seat: '杏临谷', lore: 245, land: 'zhongzhou', at: [0, -1083], scene: '杏临谷中，三座巨殿凌于千丈药雾之上，以青铜悬桥相连', affiliations: ['湮丹宗'] },
  { id: 'jiankang', name: '南梁古国', seat: '建康', lore: 78, land: 'zhongzhou', at: [210, -791], scene: '依水网灵渠而建的奢靡巨城', affiliations: ['南梁古国', '斩仙盟'], residents: ['石昊', '商心慈', '残无心', '卡斯蒂利亚·哈布斯堡'] },
  { id: 'wanfa', name: '万法宗', seat: '万法天仪仙城', lore: 189, land: 'zhongzhou', at: [1097, -769], scene: '八万里浮空巨型机关仙城悬浮天穹之上，无数玄金齿轮、上古阵盘昼夜咬合运转', affiliations: ['万法宗'] },
  { id: 'qianzhen', name: '阵天宗', seat: '千阵岭', lore: 249, land: 'zhongzhou', at: [274, -405], scene: '千阵岭峰峦交错纵横，幽谷沟壑星罗棋布', affiliations: ['阵天宗'], residents: ['顾清清'] },
  { id: 'lingxu', name: '灵墟宗', seat: '灵兽原', lore: 246, land: 'zhongzhou', at: [1497, -769], scene: '背靠苍茫无尽山脉，层峰连绵不绝，参天古木遮天蔽日', affiliations: ['灵墟宗'] },
  { id: 'luoying', name: '桃花宗', seat: '落英山脉', lore: 302, land: 'zhongzhou', at: [777, -628], scene: '十里桃林，四季常开，落英缤纷', affiliations: ['桃花宗'] },
  { id: 'yunfu', name: '符韵门', seat: '云符山', lore: 248, land: 'zhongzhou', at: [0, 317], scene: '云符山终年祥云缭绕，山体岩石天然生有细碎道纹', affiliations: ['符韵门'] },
  { id: 'zhaixing', name: '星道宗', seat: '摘星悬岛', lore: 238, land: 'zhongzhou', at: [0, 1517], height: 30, scene: '万丈陨星核心悬空，外环周天星辰阵纹', affiliations: ['星道宗'] },
  { id: 'suiceng', name: '五行碎层', seat: '天陨坑上空', lore: 180, land: 'zhongzhou', at: null, scene: '无天无地，尽是破碎扭曲浮空岛', residents: ['虚渊'] },
  { id: 'qingqiu', name: '九尾天狐族', seat: '沂云森林青丘国', lore: 90, land: 'qingmu', at: [3000, 1050], scene: '沂云森林深处的青丘全境氤氲轻柔粉色桃花幻瘴，隔绝外界窥探', affiliations: ['九尾天狐族'] },
  { id: 'wanyao', name: '神猿族', seat: '万妖山脉', lore: 91, land: 'qingmu', at: [1800, 1050], scene: '万妖山脉群峰如戟，主峰矿脉赤金裸露', affiliations: ['神猿族'] },
  { id: 'wuse', name: '五色孔雀族', seat: '落凤坡五色谷', lore: 242, land: 'qingmu', at: [2717, -728], scene: '五行灵气升腾交织成笼罩整片山谷的浩瀚五色灵瘴', affiliations: ['五色孔雀族'] },
  { id: 'biyu', name: '柳蛇族', seat: '碧玉温泉', lore: 244, land: 'qingmu', at: [3000, 1350], scene: '谷内遍布清澈见底的天然地热温泉', affiliations: ['柳蛇族'] },
  { id: 'penglai', name: '蓬莱仙岛', seat: '归墟之眼', lore: 175, land: 'qingmu', at: [5600, 0], open: 'latitude', scene: '霞光万丈，金雾笼罩，灵雾流淌，仙葩奇花与万年灵药遍地', affiliations: ['蓬莱仙岛'], residents: ['灵玥'] },
  { id: 'yunsheng', name: '陨圣乱墟', seat: '九天罡风层', lore: 182, land: 'qingmu', at: [5600, 0], height: 0.9, open: 'latitude', scene: '星体级残破大陆悬浮于罡风层，万里深渊断层遍布', residents: ['幽姬'] },
  { id: 'xuehai', name: '血神宫', seat: '不枯血海', lore: 32, land: 'nanli', at: [0, -1970], scene: '五百万里无边猩红血海终年沸腾滚烫，宛若赤红熔浆', affiliations: ['血神宫'], residents: ['白倾颜'] },
  { id: 'zangxian', name: '尸魔宗', seat: '葬仙坡', lore: 35, land: 'nanli', at: [0, -1770], scene: '崇山峻岭间，尸魔山巍然耸立，直入云霄', affiliations: ['尸魔宗'] },
  { id: 'yinfeng', name: '万魂殿', seat: '阴风山脉万鬼窟', lore: 33, land: 'nanli', at: [-300, -1970], scene: '阴风山脉整体山体内部被掏空改造，通体以暗沉黑曜石修筑连片殿宇', affiliations: ['万魂殿'] },
  { id: 'taiyang', name: '太阳神宫', seat: '万丈火山', lore: 30, land: 'nanli', at: [-43, -1996], scene: '太阳火殿被三十六根玄阳锁链吊于火山口上空，随岩浆脉冲起伏', affiliations: ['太阳神宫'] },
  { id: 'xuezhao', name: '幽林血沼', seat: '十万大山古战场外围', lore: 177, land: 'nanli', at: [-130, -1500], scene: '地表为暗红腐叶与妖血混合泥沼，枯木盘根错节', residents: ['绯萝'] },
  { id: 'guzhanchang', name: '上古战场', seat: '十万大山', lore: 26, land: 'nanli', at: [-45, -1540], scene: '乃上古神魔大战之地，煞气冲天', residents: ['秦无夜', '叶焚渊'] },
  { id: 'huangquan', name: '黄泉冥河引', seat: '阴冥河死脉尽头', lore: 183, land: 'nanli', at: [-300, -1970], height: -0.2, scene: '无边浑浊昏黄长河，怨魂漂浮嚎叫', residents: ['辛绫'] },
  { id: 'guanghan', name: '广寒宫', seat: '广寒玉宫', lore: 28, land: 'beiming', at: [0, 3035], open: 'longitude', scene: '殿前矗立一株高达三千丈的冰玉桂树，常年飘落凝霜冰花', affiliations: ['广寒宫'] },
  { id: 'heiyuan', name: '蛟龙一族', seat: '北冥黑渊水晶龙宫', lore: 92, land: 'beiming', at: [0, 3035], height: -0.1, open: 'longitude', scene: '北冥黑渊三万丈幽深海沟深处修筑水晶龙宫', affiliations: ['蛟龙一族'] },
  { id: 'jingyue', name: '琉璃净月宫', seat: '北冥黑渊极境海眼', lore: 179, land: 'beiming', at: [0, 3035], height: -0.15, open: 'longitude', scene: '万年玄冰与月华琉璃筑成的巨型宫殿群，静悬深海黑暗极寒中', residents: ['月珑'] },
  { id: 'xingchenta', name: '星辰塔', seat: '北冥雪原上空', lore: 26, land: 'beiming', at: null, scene: '据说塔有九十九层，每层都有考验' },
  { id: 'xumi', name: '大雷音寺', seat: '须弥山', lore: 240, land: 'ximo', at: [-1920, -283], scene: '须弥山如琥珀巨佛垂首横亘西漠，亿万佛光自发流转', affiliations: ['大雷音寺'] },
  { id: 'jianzhong', name: '庚金剑冢', seat: '叹息沙海地下千丈', lore: 178, land: 'ximo', at: [-1560, 0], scene: '无边地下峡谷，大地倒插亿万残破飞剑', residents: ['霜甄'] },
  { id: 'jingxiang', name: '无垠沙海镜像', seat: '叹息沙海背面', lore: 181, land: 'ximo', at: null, scene: '天空为沙砾长河，大地是映星虚空', residents: ['蜃娆'] },
  { id: 'tianyuan', name: '天渊起源地', seat: '玄天界界壁护罩最深层夹缝', lore: 184, land: null, at: null, scene: '无具体形态，为充斥开天混沌气流的绝对虚无', residents: ['玄曦'] },
  { id: WANDERER, name: '天机阁', seat: '游移不定', lore: 29, land: null, at: null, scene: '总阁是悬浮虚空的缥缈蜃楼飞阁，依托虚空气流自在漂泊游走', affiliations: ['天机阁'] },
];

/** The recorded distances the positions satisfy. */
export const DISTANCES: readonly Distance[] = [
  { from: 'shushan', to: 'luoyang', distance: 700, lore: 31, quote: '向东七百亿里为神都' },
  { from: 'shushan', to: 'kunlun', distance: 300, lore: 31, quote: '向西三百亿里为昆仑' },
  { from: 'kunlun', to: 'luoyang', distance: 1000, lore: 188, quote: '向东一千亿里至神都' },
  { from: 'xumi', to: 'luoyang', distance: 1920, lore: 240, quote: '距神都一千九百二十亿里' },
  { from: 'wanfa', to: 'luoyang', distance: 1200, lore: 189, quote: '距神都一千二百亿里' },
  { from: 'lingxu', to: 'wanfa', distance: 400, lore: 246, quote: '距万法宗四百亿里' },
  { from: 'qianzhen', to: 'luoyang', distance: 300, lore: 249, quote: '距神都三百亿里' },
  { from: 'qianzhen', to: 'wanfa', distance: 900, lore: 249, quote: '距万法宗九百亿里' },
  { from: 'luoying', to: 'luoyang', distance: 850, lore: 302, quote: '距神都洛阳八百五十亿里' },
  { from: 'qingyinhu', to: 'shushan', distance: 500, lore: 247, quote: '距蜀山五百亿里' },
  { from: 'qingyinhu', to: 'baihuagu', distance: 200, lore: 247, quote: '距百花谷两百亿里' },
  { from: 'baihuagu', to: 'luoyang', distance: 400, lore: 34, quote: '明线距神都洛阳四百亿里' },
  { from: 'xinglingu', to: 'luoyang', distance: 800, lore: 245, quote: '距神都洛阳八百亿里' },
  { from: 'jiankang', to: 'luoyang', distance: 550, lore: 78, quote: '距神都洛阳五百五十亿里' },
  { from: 'yunfu', to: 'luoyang', distance: 600, lore: 248, quote: '距神都六百亿里' },
  { from: 'zhaixing', to: 'luoyang', distance: 1800, lore: 238, quote: '向南一千八百亿里至神都洛阳' },
  { from: 'suiceng', to: 'luoyang', distance: 1500, lore: 180, quote: '距中心神都洛阳一千五百亿里' },
  { from: 'xuehai', to: 'zangxian', distance: 200, lore: 32, quote: '距北部尸魔宗二百亿里' },
  { from: 'xuehai', to: 'yinfeng', distance: 300, lore: 32, quote: '距西部万魂殿三百亿里' },
  { from: 'taiyang', to: 'zangxian', distance: 230, lore: 30, quote: '距东北方尸魔宗二百三十亿里' },
  { from: 'taiyang', to: 'xuehai', distance: 50, lore: 30, quote: '距东北侧血神宫五十亿里' },
  { from: 'yinfeng', to: 'guzhanchang', distance: 500, lore: 33, quote: '向东北五百亿里为古战场' },
  { from: 'xuezhao', to: 'yinfeng', distance: 500, lore: 177, quote: '距西南方万魂殿五百亿里' },
  { from: 'xuezhao', to: 'zangxian', distance: 300, lore: 177, quote: '距东南方尸魔宗三百亿里' },
  { from: 'qingqiu', to: 'wanyao', distance: 1200, lore: 90, quote: '距西部神猿族一千二百亿里' },
  { from: 'qingqiu', to: 'biyu', distance: 300, lore: 90, quote: '距北部柳蛇族三百亿里' },
  { from: 'wuse', to: 'wanyao', distance: 2000, lore: 242, quote: '距西北神猿族两千亿里' },
  { from: 'wuse', to: 'qingqiu', distance: 1800, lore: 242, quote: '向北一千八百亿里为青丘' },
];

/** Characters no lore entry places: rogue cultivators and factions without a recorded seat. */
export const UNRECORDED = 'unrecorded';

/** A character as the map places it. */
export type MapCharacter = Readonly<{ name: string; affiliations: readonly string[] }>;

function livesAt({ affiliations = [], residents = [] }: Residence, character: MapCharacter): boolean {
  return residents.includes(character.name) || affiliations.some((faction) => character.affiliations.includes(faction));
}

/** Every location a character belongs to: its places, their lands, or `UNRECORDED` alone. */
export function characterLocations(character: MapCharacter): ReadonlySet<string> {
  const locations = new Set<string>();
  for (const land of LANDS) if (livesAt(land, character)) locations.add(land.id);
  for (const place of PLACES) {
    if (!livesAt(place, character)) continue;
    locations.add(place.id);
    if (place.land) locations.add(place.land);
  }
  return locations.size > 0 ? locations : new Set([UNRECORDED]);
}

/** Every land and place by its id. */
export const LOCATIONS: ReadonlyMap<string, Land | Place> = new Map([...LANDS, ...PLACES].map((location) => [location.id, location]));

/** Tells a place from the land or domain that places lie in. */
export const isPlace = (location: Land | Place): location is Place => 'seat' in location;

/** Every value a location selection may hold. */
export const LOCATION_IDS: readonly string[] = [...LOCATIONS.keys(), UNRECORDED];
