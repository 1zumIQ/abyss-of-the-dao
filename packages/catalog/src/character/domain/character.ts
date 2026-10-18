import type {
  ConcreteVersionKey,
  VersionKey,
} from '@daoyuan/catalog/versioning';

export const GENDERS = ['男', '女', '未知'] as const;
export const WORLDS = ['玄天界', '仙界', '未知'] as const;
export const REALM_TIERS = [
  '凡人',
  '炼气期',
  '筑基期',
  '金丹期',
  '元婴期',
  '化神期',
  '炼虚期',
  '合体期',
  '大乘期',
  '渡劫期',
  '真仙境',
  '金仙境',
  '玄仙境',
  '仙帝境',
  '半步超脱境',
  '超脱境',
  '未知',
] as const;

export type Gender = (typeof GENDERS)[number];
export type World = (typeof WORLDS)[number];
export type RealmTier = (typeof REALM_TIERS)[number];

export const XUANTIAN_REALM_TIERS = [
  '凡人',
  '炼气期',
  '筑基期',
  '金丹期',
  '元婴期',
  '化神期',
  '炼虚期',
  '合体期',
  '大乘期',
  '渡劫期',
] as const satisfies readonly RealmTier[];

export const IMMORTAL_REALM_TIERS = [
  '真仙境',
  '金仙境',
  '玄仙境',
  '仙帝境',
  '半步超脱境',
  '超脱境',
] as const satisfies readonly RealmTier[];

export const UNKNOWN_REALM_TIERS = ['未知'] as const satisfies readonly RealmTier[];

export const XUANTIAN_AFFILIATIONS = [
  '广寒宫', '蜀山剑门', '昆仑道门', '大雷音寺',
  '天机阁', '太阳神宫', '万法宗', '星道宗', '桃花宗', '大周仙朝',
  '血神宫', '万魂殿', '合欢宗', '尸魔宗',
  '万宝楼', '黑金阁',
  '柳蛇族', '九尾天狐族', '五色孔雀族', '蛟龙一族', '神猿族', '万蛛谷',
  '阵天宗', '符韵门', '青玉宗', '灵墟宗', '湮丹宗',
  '南梁古国', '蓬莱仙岛', '守护者',
  '散修',
] as const;

export const IMMORTAL_AFFILIATIONS = [
  '云上瑶池', '天庭', '玉灵宫', '极乐宗', '阴煞宗',
  '上古妖族圣地', '先天仙族', '真灵血脉', '太古王族',
] as const;

export const AFFILIATIONS = [...XUANTIAN_AFFILIATIONS, ...IMMORTAL_AFFILIATIONS] as const;

export type Affiliation = (typeof AFFILIATIONS)[number];

export interface CharacterImageSize {
  width: number;
  height: number;
}

export interface PortraitAsset {
  url: string;
  width: number;
  height: number;
  blurDataURL: string;
  og: {
    url: string;
    width: number;
    height: number;
  };
}

export interface CharacterPortraits {
  default: PortraitAsset[];
  female: PortraitAsset[];
  special: PortraitAsset[];
}

export type PortraitVariant = 'male' | 'female' | 'special';

export interface CharacterPortraitAsset {
  image: string;
  imageSize?: CharacterImageSize;
  imageOg?: string;
  imageOgSize?: CharacterImageSize;
  imageThumb?: string;
  imageThumbSize?: CharacterImageSize;
}

export interface CharacterPortraitVariants {
  female?: CharacterPortraitAsset;
}

export interface CharacterRecord {
  id: number;
  name: string;
  aliases: string[];
  enabled: boolean;
  sourceComment: string;
  description?: string;
  identity?: string;
  position?: string;
  appearance?: string;
  personality?: string;
  ability?: string;
  deeds?: string;
  affiliation: string;
  affiliations?: string[];
  gender: Gender;
  world: World;
  realm: string;
  realmTier: RealmTier;
  rawText: string;
  portraits: CharacterPortraits;
}

export type CharacterNavigationEntry = Pick<CharacterRecord, 'id' | 'name' | 'aliases'>;

export type CharacterLinkEntry = Pick<CharacterRecord, 'name' | 'aliases'>;

export const CHARACTER_DATA_SCHEMA_VERSION = 4 as const;

export interface CharacterData {
  schemaVersion: typeof CHARACTER_DATA_SCHEMA_VERSION;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: {
    sourceEntries: number;
    characterCount: number;
    imageCount: number;
    excludedEntries: number;
    namelessCount: number;
    missingGenderCount: number;
    missingRealmCount: number;
    missingImageCount: number;
    femalePortraitVariantCount?: number;
  };
  characters: CharacterRecord[];
}

type CharacterPortraitLike = CharacterPortraitAsset & {
  gender?: Gender;
  portraitVariants?: CharacterPortraitVariants;
};
type CharacterPrimaryPortraitLike = {
  portraits?: CharacterPortraits;
};
type CharacterFemalePortraitLike = {
  gender?: Gender;
  portraits?: CharacterPortraits;
  portraitVariants?: CharacterPortraitVariants;
};

const realmPatterns: Array<[RealmTier, RegExp]> = [
  ['半步超脱境', /半步超脱/],
  ['超脱境', /超脱/],
  ['仙帝境', /仙帝/],
  ['玄仙境', /玄仙/],
  ['金仙境', /金仙/],
  ['真仙境', /真仙/],
  ['渡劫期', /渡劫/],
  ['渡劫期', /九阶|妖祖/],
  ['大乘期', /大乘/],
  ['大乘期', /八阶|妖帝/],
  ['合体期', /合体/],
  ['合体期', /七阶|妖圣/],
  ['炼虚期', /炼虚/],
  ['炼虚期', /六阶|妖尊/],
  ['化神期', /化神/],
  ['化神期', /五阶|妖皇/],
  ['元婴期', /元婴/],
  ['元婴期', /四阶|妖王/],
  ['金丹期', /金丹/],
  ['金丹期', /三阶|大妖/],
  ['筑基期', /筑基/],
  ['筑基期', /二阶|妖将/],
  ['炼气期', /炼气/],
  ['炼气期', /一阶|妖兵/],
  ['凡人', /凡人|未修炼/],
];

export function normalizeRealmTier(value: string | undefined): RealmTier {
  const text = (value ?? '').trim();
  if (!text) return '未知';
  return realmPatterns.find(([, pattern]) => pattern.test(text))?.[0] ?? '未知';
}

export function displayRealmLabel(realm: string | undefined, realmTier: RealmTier): string {
  const label = (realm ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  return label || realmTier;
}

export function characterAffiliations(character: Pick<CharacterRecord, 'affiliation' | 'affiliations'>): string[] {
  if (character.affiliations?.length) return character.affiliations;
  return character.affiliation
    .split(/[、,，;；/／+]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function realmSortWeight(realm: RealmTier): number {
  const index = REALM_TIERS.indexOf(realm);
  return index === -1 ? REALM_TIERS.length - 1 : index;
}

export function normalizePortraitVariant(value: unknown): PortraitVariant | undefined {
  if (typeof value !== 'string') return undefined;
  const variant = value.trim().toLowerCase();
  if (variant === 'male' || variant === 'female' || variant === 'special') return variant;
  return undefined;
}

export function hasFemalePortraitVariant(character: CharacterFemalePortraitLike): boolean {
  if (character.gender !== '男') return false;
  return Boolean(
    character.portraits?.female[0]?.url.trim()
    || character.portraitVariants?.female?.image?.trim(),
  );
}

export function hasSpecialPortraitVariant(character: CharacterPrimaryPortraitLike): boolean {
  return Boolean(character.portraits?.special[0]?.url.trim());
}

export function characterPortraitAssetsFor(
  character: CharacterPrimaryPortraitLike,
  variant?: PortraitVariant,
): PortraitAsset[] {
  const portraits = character.portraits;
  if (!portraits) return [];
  if (variant === 'female') return portraits.female;
  if (variant === 'special') return portraits.special;
  return portraits.default;
}

export function characterPrimaryPortraitFor(
  character: CharacterPrimaryPortraitLike,
  variant?: PortraitVariant,
  index = 0,
): PortraitAsset | undefined {
  const assets = characterPortraitAssetsFor(character, variant);
  return assets[index] ?? assets[0] ?? character.portraits?.default[0];
}

export function defaultCharacterPortraitAsset(character: CharacterPortraitLike): CharacterPortraitAsset {
  return {
    image: character.image,
    ...(character.imageSize ? { imageSize: character.imageSize } : {}),
    ...(character.imageOg ? { imageOg: character.imageOg } : {}),
    ...(character.imageOgSize ? { imageOgSize: character.imageOgSize } : {}),
    ...(character.imageThumb ? { imageThumb: character.imageThumb } : {}),
    ...(character.imageThumbSize ? { imageThumbSize: character.imageThumbSize } : {}),
  };
}

export function characterPortraitAssetFor(character: CharacterPortraitLike, variant?: PortraitVariant): CharacterPortraitAsset {
  if (variant === 'female' && hasFemalePortraitVariant(character)) {
    return character.portraitVariants!.female!;
  }
  return defaultCharacterPortraitAsset(character);
}

export function characterImageFor(character: CharacterPortraitLike, _version: VersionKey, variant?: PortraitVariant): string {
  return characterPortraitAssetFor(character, variant).image;
}

export function characterOgImageFor(character: CharacterPortraitLike, variant?: PortraitVariant): string {
  const asset = characterPortraitAssetFor(character, variant);
  const ogImage = asset.imageOg?.trim();
  if (ogImage) return ogImage;

  const image = asset.image.trim();
  return /\.webp(?:[?#].*)?$/i.test(image) ? '' : image;
}
