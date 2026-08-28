import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning';
import {
  findLoreTermSummary,
  loadLoreEntry,
  loadLoreIndex,
} from '@daoyuan/catalog-data/server';
import {
  LORE_CATEGORIES,
  type LoreCategory,
  type LoreCategoryData,
  type LoreCategoryGroup,
  type LoreEntryData,
  type LoreIndexData,
  type LoreIndexEntry,
  type LoreRecord,
} from '@daoyuan/catalog/lore/domain';
import {
  decodeLoreRouteSegment,
  loreEntrySlug,
  matchesLoreEntrySlug,
  parseLoreEntrySlug,
  type LoreCategoryRouteParams,
  type LoreEntryRouteParams,
} from '@daoyuan/catalog/lore/routes';
import { projectManagedImagesToAssetOrigin } from '@/modules/catalog/images/server/managed-image-origin';
import { requireWikiCatalogVersion } from '@/modules/catalog/version/server';
export type WikiLoreIndexData = LoreIndexData;

export async function getLoreIndexData(
  versionValue: unknown,
): Promise<WikiLoreIndexData> {
  const version = requireWikiCatalogVersion(versionValue);
  const loreIndex = await loadLoreIndex(version);
  const entries = loreIndex.entries.map((entry) => ({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  }));

  return {
    version,
    generatedAt: loreIndex.generatedAt,
    groups: groupLoreEntries(entries),
    entries,
  };
}

export async function getLoreCategoryData(
  versionValue: unknown,
  rawCategory: string,
): Promise<LoreCategoryData | null> {
  const indexData = await getLoreIndexData(versionValue);
  const category = resolveLoreCategory(rawCategory);
  if (!category) return null;

  const categoryIndexEntries = indexData.entries.filter((entry) => entry.category === category);
  if (categoryIndexEntries.length === 0) return null;

  const categoryEntries = await Promise.all(
    categoryIndexEntries.map(async (entry) => projectLoreAssetOrigin((
      await loadLoreEntry(indexData.version, entry.id)
    ).entry)),
  );

  return {
    ...indexData,
    category,
    categoryEntries,
  };
}

export async function getLoreEntryData(
  versionValue: unknown,
  rawCategory: string,
  rawEntry: string,
): Promise<LoreEntryData | null> {
  const indexData = await getLoreIndexData(versionValue);
  const category = resolveLoreCategory(rawCategory);
  if (!category) return null;

  const parsed = parseLoreEntrySlug(rawEntry);
  if (!parsed) return null;

  const indexEntry = indexData.entries.find((entry) => entry.id === parsed.id);
  if (!indexEntry || indexEntry.category !== category || indexEntry.title !== parsed.title) return null;

  const file = await loadLoreEntry(indexData.version, indexEntry.id);
  if (file.entry.category !== category || !matchesLoreEntrySlug(rawEntry, file.entry)) return null;
  const projectedEntry = projectLoreAssetOrigin(file.entry);

  const categoryEntries = indexData.entries.filter((entry) => entry.category === category);
  const entryIndex = categoryEntries.findIndex((entry) => entry.id === file.entry.id);

  return {
    ...indexData,
    category,
    entry: projectedEntry,
    previousEntry: entryIndex > 0 ? categoryEntries[entryIndex - 1] : null,
    nextEntry: entryIndex >= 0 && entryIndex < categoryEntries.length - 1
      ? categoryEntries[entryIndex + 1]
      : null,
    categoryEntries,
  };
}

function projectLoreAssetOrigin(entry: LoreRecord): LoreRecord {
  return {
    ...entry,
    images: projectManagedImagesToAssetOrigin(entry.images),
  };
}

export async function findLoreSummary(
  versionValue: unknown,
  entry: LoreRecord,
): Promise<string | null> {
  const version = requireWikiCatalogVersion(versionValue);
  return findLoreTermSummary(version, entry);
}

export async function getAllLoreCategoryRouteParams(): Promise<LoreCategoryRouteParams[]> {
  const params: LoreCategoryRouteParams[] = [];

  for (const version of PUBLISHED_VERSION_KEYS) {
    const index = await loadLoreIndex(version);
    for (const category of LORE_CATEGORIES) {
      if (index.stats.byCategory[category] > 0) {
        params.push({ version, category });
      }
    }
  }

  return params;
}

export async function getAllLoreEntryRouteParams(): Promise<LoreEntryRouteParams[]> {
  const params: LoreEntryRouteParams[] = [];

  for (const version of PUBLISHED_VERSION_KEYS) {
    const index = await loadLoreIndex(version);
    for (const entry of index.entries) {
      params.push({
        version,
        category: entry.category,
        entry: loreEntrySlug(entry),
      });
    }
  }

  return params;
}

function groupLoreEntries(entries: LoreIndexEntry[]): LoreCategoryGroup[] {
  return LORE_CATEGORIES
    .map((category) => {
      const categoryEntries = entries.filter((entry) => entry.category === category);
      return {
        category,
        count: categoryEntries.length,
        entries: categoryEntries,
      };
    })
    .filter((group) => group.count > 0);
}

function resolveLoreCategory(rawCategory: string): LoreCategory | null {
  const decoded = decodeLoreRouteSegment(rawCategory);
  return LORE_CATEGORIES.includes(decoded as LoreCategory) ? (decoded as LoreCategory) : null;
}
