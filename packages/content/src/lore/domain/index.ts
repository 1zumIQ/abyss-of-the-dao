import type {
  ConcreteVersionKey,
  VersionKey,
} from '@daoyuan/content/versioning';
import type { z } from 'zod';
import type { loreIndexEntrySchema, loreRecordSchema, loreStatsSchema } from './contracts';
import type { LoreCategory } from './lore';

export * from './lore';

export type LoreRecord = z.output<typeof loreRecordSchema>;
export type LoreIndexEntry = z.output<typeof loreIndexEntrySchema>;

/** Keep the body, images and the dataset's search text out of public links. */
export function loreIndexEntry({ id, category, title, keys }: LoreIndexEntry): LoreIndexEntry {
  return { id, category, title, keys: [...keys] };
}

export interface LoreData {
  schemaVersion: 2;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  stats: z.output<typeof loreStatsSchema>;
  entries: LoreRecord[];
}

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
export type LoreEntryCard = LoreIndexEntry & {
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
