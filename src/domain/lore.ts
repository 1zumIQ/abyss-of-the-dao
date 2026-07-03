import type { VersionKey } from '../config/versions';

export type { VersionKey } from '../config/versions';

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
}

export interface LoreData {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  generatedAt: string;
  stats: {
    sourceEntries: number;
    loreCount: number;
    byCategory: Record<LoreCategory, number>;
  };
  entries: LoreRecord[];
}
