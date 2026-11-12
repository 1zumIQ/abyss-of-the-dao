import type {
  ConcreteVersionKey,
  VersionKey,
} from '@daoyuan/content/versioning';
import type { ManagedImage } from '@daoyuan/content/images';

export const LORE_CATEGORIES = [
  '境界体系',
  '宗门体系',
  '经济体系',
  '数值体系',
  '炼丹炼器',
  '种族',
  '势力',
  '妖族势力',
  '地点',
  '秘境',
  '物品',
  '灵宠',
  '功法神通',
  '世界规则',
  '叙事机制',
  '其它底层机制',
] as const;

export type LoreCategory = (typeof LORE_CATEGORIES)[number];

export interface LoreRecord {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
  enabled: boolean;
  sourceComment: string;
  rawText: string;
  images: ManagedImage[];
}

export interface LoreData {
  schemaVersion: 2;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: {
    sourceEntries: number;
    loreCount: number;
    byCategory: Record<LoreCategory, number>;
  };
  entries: LoreRecord[];
}

export type LoreIndexEntry = {
  id: number;
  category: LoreCategory;
  title: string;
  keys: string[];
  searchText?: string;
};

export type LoreCategoryGroup = {
  category: LoreCategory;
  count: number;
  entries: LoreIndexEntry[];
};

export type LoreIndexData = {
  version: VersionKey;
  generatedAt: string;
  groups: LoreCategoryGroup[];
  entries: LoreIndexEntry[];
};

/** A category page's card of an entry: its index terms and the summary of its body, if it has one. */
export type LoreEntryCard = Pick<LoreIndexEntry, 'id' | 'category' | 'title' | 'keys'> & {
  summary?: string;
};

export type LoreCategoryData = LoreIndexData & {
  category: LoreCategory;
  categoryEntries: LoreEntryCard[];
};

export type LoreEntryData = LoreIndexData & {
  category: LoreCategory;
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
  categoryEntries: LoreIndexEntry[];
};
