import 'server-only';

import {
  LORE_CATEGORIES,
  type LoreCategory,
  type LoreCategoryData,
  type LoreEntryCard,
  type LoreEntryData,
  type LoreIndexData,
  type LoreRecord,
} from '@daoyuan/content/lore/domain';
import { markdownPlainTextSummary } from '@daoyuan/content/terms/index';
import type { VersionKey } from '@daoyuan/content/versioning';
import {
  decodeLoreRouteSegment,
  loreEntrySlug,
  matchesLoreEntrySlug,
  parseLoreEntrySlug,
  type LoreEntryRouteParams,
} from '@daoyuan/content/lore/routes';
import {
  findLoreTermSummary,
  loadLoreCatalogIndex,
  type CatalogSource,
} from '@daoyuan/data/server/catalog';
import { projectManagedImagesToAssetOrigin } from './image-origin';
import { listNeighbours } from './list-neighbours';
import { requireWikiCatalogVersion } from './version';

export type WikiLoreIndexData = LoreIndexData;

/** The Lore category a route segment names, or null outside the compiled categories. */
export function resolveLoreCategory(rawCategory: string): LoreCategory | null {
  const decoded = decodeLoreRouteSegment(rawCategory);
  return LORE_CATEGORIES.includes(decoded as LoreCategory) ? (decoded as LoreCategory) : null;
}

/** Lore reads that project catalog images through the deployment's asset origin. */
export function createLoreReads(
  source: CatalogSource,
  assetOrigin: () => string | null,
  publishedVersions: () => Promise<readonly VersionKey[]>,
) {
  async function getLoreIndexData(
    versionValue: unknown,
  ): Promise<WikiLoreIndexData> {
    const version = requireWikiCatalogVersion(versionValue);
    return loadLoreCatalogIndex(source, version);
  }

  async function getLoreCategoryData(
    versionValue: unknown,
    rawCategory: string,
  ): Promise<LoreCategoryData | null> {
    const indexData = await getLoreIndexData(versionValue);
    const category = resolveLoreCategory(rawCategory);
    if (!category) return null;

    const categoryIndexEntries = indexData.entries.filter((entry) => entry.category === category);
    if (categoryIndexEntries.length === 0) return null;

    // A card shows its entry's summary, never the body or images themselves.
    const categoryEntries = await Promise.all(
      categoryIndexEntries.map(async (entry) => loreEntryCard((
        await source.loadLoreEntry(indexData.version, entry.id)
      ).entry)),
    );

    return {
      ...indexData,
      category,
      categoryEntries,
    };
  }

  async function getLoreEntryData(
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

    const file = await source.loadLoreEntry(indexData.version, indexEntry.id);
    if (file.entry.category !== category || !matchesLoreEntrySlug(rawEntry, file.entry)) return null;
    const projectedEntry = projectLoreAssetOrigin(file.entry);

    const categoryEntries = indexData.entries.filter((entry) => entry.category === category);
    const { previous, next } = listNeighbours(
      categoryEntries,
      categoryEntries.findIndex((entry) => entry.id === file.entry.id),
    );

    return {
      ...indexData,
      category,
      entry: projectedEntry,
      previousEntry: previous,
      nextEntry: next,
      categoryEntries,
    };
  }

  function loreEntryCard(entry: LoreRecord): LoreEntryCard {
    return {
      id: entry.id,
      category: entry.category,
      title: entry.title,
      keys: entry.keys,
      ...(entry.rawText ? { summary: markdownPlainTextSummary(entry.rawText) } : {}),
    };
  }

  function projectLoreAssetOrigin(entry: LoreRecord): LoreRecord {
    return {
      ...entry,
      images: projectManagedImagesToAssetOrigin(entry.images, assetOrigin()),
    };
  }

  async function findLoreSummary(
    versionValue: unknown,
    entry: LoreRecord,
  ): Promise<string | null> {
    const version = requireWikiCatalogVersion(versionValue);
    return findLoreTermSummary(source, version, entry);
  }

  /**
   * Every entry route of every published version in the catalog the request
   * reads. The versions' indexes are read together, each once per request
   * with the layout and page that read it too.
   */
  async function getAllLoreEntryRouteParams(): Promise<LoreEntryRouteParams[]> {
    const params: LoreEntryRouteParams[] = [];
    const versions = await publishedVersions();
    const indexes = await Promise.all(versions.map((version) => source.loadLoreIndex(version)));

    for (const [position, index] of indexes.entries()) {
      const version = versions[position]!;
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

  return Object.freeze({
    getLoreIndexData,
    getLoreCategoryData,
    getLoreEntryData,
    findLoreSummary,
    getAllLoreEntryRouteParams,
  });
}
