import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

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
  const getLoreIndexData = Effect.fn('wiki.lore-reads.index-data')(function* (versionValue: unknown) {
    const version = requireWikiCatalogVersion(versionValue);
    return yield* portStep((): Promise<WikiLoreIndexData> => loadLoreCatalogIndex(source, version));
  });

  const getLoreCategoryData = Effect.fn('wiki.lore-reads.category-data')(function* (
    versionValue: unknown,
    rawCategory: string,
  ) {
    const indexData = yield* getLoreIndexData(versionValue);
    const category = resolveLoreCategory(rawCategory);
    if (!category) return null;

    const categoryIndexEntries = indexData.entries.filter((entry) => entry.category === category);
    if (categoryIndexEntries.length === 0) return null;

    // A card shows its entry's summary, never the body or images themselves.
    const categoryEntries = yield* Effect.forEach(categoryIndexEntries, (entry) => Effect.map(
      portStep(() => source.loadLoreEntry(indexData.version, entry.id)),
      (file) => loreEntryCard(file.entry),
    ), { concurrency: 'unbounded' });

    return {
      ...indexData,
      category,
      categoryEntries,
    } satisfies LoreCategoryData;
  });

  const getLoreEntryData = Effect.fn('wiki.lore-reads.entry-data')(function* (
    versionValue: unknown,
    rawCategory: string,
    rawEntry: string,
  ) {
    const indexData = yield* getLoreIndexData(versionValue);
    const category = resolveLoreCategory(rawCategory);
    if (!category) return null;

    const parsed = parseLoreEntrySlug(rawEntry);
    if (!parsed) return null;

    const indexEntry = indexData.entries.find((entry) => entry.id === parsed.id);
    if (!indexEntry || indexEntry.category !== category || indexEntry.title !== parsed.title) return null;

    const file = yield* portStep(() => source.loadLoreEntry(indexData.version, indexEntry.id));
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
    } satisfies LoreEntryData;
  });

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

  const findLoreSummary = Effect.fn('wiki.lore-reads.summary')(function* (
    versionValue: unknown,
    entry: LoreRecord,
  ) {
    const version = requireWikiCatalogVersion(versionValue);
    return yield* portStep((): Promise<string | null> => findLoreTermSummary(source, version, entry));
  });

  /**
   * Every entry route of every published version in the catalog the request
   * reads. The versions' indexes are read together, each once per request
   * with the layout and page that read it too.
   */
  const getAllLoreEntryRouteParams = Effect.fn('wiki.lore-reads.entry-route-params')(function* () {
    const params: LoreEntryRouteParams[] = [];
    const versions = yield* portStep(() => publishedVersions());
    const indexes = yield* Effect.forEach(versions, (version) => portStep(() => source.loadLoreIndex(version)), {
      concurrency: 'unbounded',
    });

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
  });

  return Object.freeze({
    getLoreIndexData: promiseFunction(getLoreIndexData),
    getLoreCategoryData: promiseFunction(getLoreCategoryData),
    getLoreEntryData: promiseFunction(getLoreEntryData),
    findLoreSummary: promiseFunction(findLoreSummary),
    getAllLoreEntryRouteParams: promiseFunction(getAllLoreEntryRouteParams),
  });
}
