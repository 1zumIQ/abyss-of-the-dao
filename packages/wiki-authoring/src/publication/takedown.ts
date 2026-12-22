import 'server-only';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  type WikiCatalog,
} from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId, workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { WikiCatalogPointerPort } from './pointer';
import type { WikiDatasetStore } from './store';
import {
  catalogManifestKeys,
  entryDocumentKeys,
  forEachStoreOperation,
  listStoredKeys,
  requireCurrentCatalogKey,
  requireStored,
  workshopResourceKeys,
} from './stored-resources';
import type { WikiTakedownEntry } from './workflow-input';

const DEFAULT_MAX_DELETES = 1_000;

export type WikiTakedownResult = Readonly<{
  status: 'taken_down' | 'no_catalog';
  /** Superseded catalogs that listed the entry. */
  catalogs: number;
  deleted: number;
  /** Keys left for another run by the per-run delete limit. */
  remaining: number;
}>;

/** The current catalog still publishes the entry; a takedown follows its removal, it does not perform it. */
export class WikiTakedownRefusedError extends Error {
  readonly _tag = 'WikiTakedownRefusedError';

  constructor(entry: WikiTakedownEntry, options?: ErrorOptions) {
    super(
      `Wiki entry ${entry.entryId} of ${entry.packageId} is still published; unpublish it or withdraw its source first`,
      options,
    );
    this.name = 'WikiTakedownRefusedError';
  }
}

/**
 * Deletes what the store still holds of one Workshop entry that the current
 * catalog no longer publishes, without waiting for the retention window:
 * every superseded catalog that listed the entry, the Dataset manifest it
 * listed the entry in, the entry's documents with their editions, and the
 * catalog's Workshop indexes, search and Dataset projections, which carry the
 * entry's summary.
 * Keys that a catalog without the entry references are kept, so every other
 * pinned session keeps working; a session pinned to a deleted catalog or
 * Workshop search manifest resolves the current one again, as it does after
 * retention.
 *
 * Leaves go first and catalogs last, so a run that stops halfway still finds
 * the rest from the catalogs that remain. A superseded catalog whose manifest
 * of the Dataset is already gone is such a remainder and is deleted too.
 *
 * Run it as one `step.do()` callback of the publication Workflow, after a
 * projection in the same callback: under the sole-writer limit no projection
 * can re-reference a key between the walk and its deletion.
 */
export const takeDownWikiEntry = Effect.fn('wiki-authoring.take-down-wiki-entry')(function* (options: Readonly<{
  store: WikiDatasetStore;
  /** The Wiki's catalog pointer, which names the catalog that must be kept. */
  pointer: WikiCatalogPointerPort;
  entry: WikiTakedownEntry;
  maxDeletes?: number;
}>): Effect.fn.Return<WikiTakedownResult, unknown> {
  const { store, entry } = options;
  const current = yield* requireCurrentCatalogKey(options.pointer);
  if (current === null) return { status: 'no_catalog', catalogs: 0, deleted: 0, remaining: 0 };

  const datasetId = workshopWikiDatasetId(entry.packageId);
  const entryId = workshopWikiEntryId(entry.entryId);
  const manifestKeyOf = (catalog: WikiCatalog): string | null => {
    const listed = catalog.datasets.find((dataset) => dataset.datasetId === datasetId);
    return listed === undefined ? null : wikiDatasetKeys.dataset(listed.manifest);
  };
  const kept = new Set<string>();
  const keep = (catalog: WikiCatalog) => {
    for (const key of [...catalogManifestKeys(catalog), ...workshopResourceKeys(catalog)]) kept.add(key);
  };
  /** A manifest's documents of the entry: null when it does not list the entry. */
  const entryDocuments = Effect.fn('wiki-authoring.takedown-entry-documents')(function* (
    manifestKey: string,
  ): Effect.fn.Return<readonly string[] | null, unknown> {
    const manifest = yield* requireStored(store, manifestKey, wikiDatasetManifestCodec, 'takedown');
    const summary = manifest.entries.find(({ id }) => id === entryId);
    return summary === undefined ? null : entryDocumentKeys(summary);
  });

  // Nothing is deleted while the catalog in service lists the entry.
  const currentCatalog = yield* requireStored(store, current, wikiCatalogCodec, 'takedown');
  const currentManifestKey = manifestKeyOf(currentCatalog);
  if (currentManifestKey !== null && (yield* entryDocuments(currentManifestKey)) !== null) {
    return yield* Effect.fail(new WikiTakedownRefusedError(entry));
  }
  keep(currentCatalog);

  /** Per superseded manifest, the entry's documents: none when the manifest is already gone. */
  const listings = new Map<string, readonly string[] | null>([
    ...(currentManifestKey === null ? [] : [[currentManifestKey, null] as const]),
  ]);
  const documents = new Set<string>();
  const manifests = new Set<string>();
  const resources = new Set<string>();
  const catalogs: string[] = [];
  const storedKeys = yield* listStoredKeys(store);
  for (const { name } of storedKeys) {
    if (name === current || parseWikiDatasetKey(name)?.kind !== 'catalog') continue;
    const catalog = yield* requireStored(store, name, wikiCatalogCodec, 'takedown');
    const manifestKey = manifestKeyOf(catalog);
    if (manifestKey !== null && !listings.has(manifestKey)) {
      listings.set(manifestKey, (yield* portStep(() => store.get(manifestKey))) === null ? [] : (yield* entryDocuments(manifestKey)));
    }
    const listed = manifestKey === null ? null : listings.get(manifestKey) ?? null;
    if (manifestKey === null || listed === null) {
      keep(catalog);
      continue;
    }
    catalogs.push(name);
    manifests.add(manifestKey);
    for (const document of listed) documents.add(document);
    for (const resource of workshopResourceKeys(catalog)) resources.add(resource);
  }

  // A manifest that outlived its documents still lists them. Keys the listing shows come first,
  // so a limited run never spends its whole budget on keys an earlier run already deleted. The
  // rest are most likely gone, but a listing can trail a recent write: they are still deleted,
  // with whatever the limit leaves.
  const stored = new Set(storedKeys.map(({ name }) => name));
  const referenced = [...documents, ...manifests, ...resources].filter((key) => !kept.has(key));
  const planned = [
    ...referenced.filter((key) => stored.has(key)),
    ...catalogs,
    ...referenced.filter((key) => !stored.has(key)),
  ];
  const batch = planned.slice(0, options.maxDeletes ?? DEFAULT_MAX_DELETES);
  const catalogKeys = new Set(catalogs);
  // A re-run rediscovers each phase only through the next one's keys: documents through
  // manifests, manifests and Workshop resources through catalogs. Each phase waits for the last.
  for (const phase of [
    batch.filter((key) => documents.has(key)),
    batch.filter((key) => !documents.has(key) && !catalogKeys.has(key)),
    batch.filter((key) => catalogKeys.has(key)),
  ]) {
    yield* forEachStoreOperation(phase, (key) => portStep(() => store.delete(key)));
  }
  return {
    status: 'taken_down',
    catalogs: catalogs.length,
    deleted: batch.length,
    remaining: planned.length - batch.length,
  };
});
