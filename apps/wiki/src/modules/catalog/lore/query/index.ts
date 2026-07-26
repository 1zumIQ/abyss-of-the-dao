import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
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
} from '@daoyuan/catalog/lore/domain';
import {
  decodeLoreRouteSegment,
  loreEntrySlug,
  matchesLoreEntrySlug,
  parseLoreEntrySlug,
  type LoreCategoryRouteParams,
  type LoreEntryRouteParams,
} from '@daoyuan/catalog/lore/routes';
import {
  loreSearchIndexCodec,
  type LoreSearchIndexData,
} from '@/modules/catalog/client-data/domain';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/modules/catalog/client-data/server';

export type WikiLoreIndexData = LoreIndexData & Readonly<{
  searchIndexRevision: string;
}>;

const loreSearchIndexResources = new Map<
  VersionKey,
  Promise<WikiCatalogProjectionResource<LoreSearchIndexData>>
>();

export async function getLoreIndexData(
  versionValue: unknown,
): Promise<WikiLoreIndexData> {
  const version = requireServerVersion(versionValue);
  const [loreIndex, searchIndexResource] = await Promise.all([
    loadLoreIndex(version),
    getLoreSearchIndexResource(version),
  ]);
  const entries = loreIndex.entries.map((entry) => ({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    keys: [...entry.keys],
  }));

  return {
    version,
    generatedAt: loreIndex.generatedAt,
    searchIndexRevision: searchIndexResource.revision,
    groups: groupLoreEntries(entries),
    entries,
  };
}

export async function getLoreSearchIndexData(
  versionValue: unknown,
): Promise<LoreSearchIndexData> {
  return (await getLoreSearchIndexResource(versionValue)).data;
}

export async function getLoreSearchIndexResource(
  versionValue: unknown,
): Promise<WikiCatalogProjectionResource<LoreSearchIndexData>> {
  const version = requireServerVersion(versionValue);
  const cached = loreSearchIndexResources.get(version);
  if (cached) return cached;

  const resource = loadLoreIndex(version).then((loreIndex) => (
    createWikiCatalogProjectionResource(loreSearchIndexCodec, {
      sourceVersion: version,
      generatedAt: loreIndex.generatedAt,
      entries: loreIndex.entries.map((entry) => ({
        id: entry.id,
        searchText: entry.searchText,
      })),
    })
  ));
  loreSearchIndexResources.set(version, resource);

  return resource;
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
    categoryIndexEntries.map(async (entry) => (
      await loadLoreEntry(indexData.version, entry.id)
    ).entry),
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

  const categoryEntries = indexData.entries.filter((entry) => entry.category === category);
  const entryIndex = categoryEntries.findIndex((entry) => entry.id === file.entry.id);

  return {
    ...indexData,
    category,
    entry: file.entry,
    previousEntry: entryIndex > 0 ? categoryEntries[entryIndex - 1] : null,
    nextEntry: entryIndex >= 0 && entryIndex < categoryEntries.length - 1
      ? categoryEntries[entryIndex + 1]
      : null,
    categoryEntries,
  };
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

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}
