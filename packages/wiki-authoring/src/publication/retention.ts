import 'server-only';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiDatasetManifestCodec,
} from '@daoyuan/content/wiki-dataset';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { WikiCatalogPointerPort } from './pointer';
import type { WikiDatasetStore } from './store';
import {
  catalogManifestKeys,
  forEachStoreOperation,
  listStoredKeys,
  manifestReferenceKeys,
  requireCurrentCatalogKey,
  requireStored,
  workshopResourceKeys,
} from './stored-resources';

/**
 * Covers browser sessions pinned to a superseded catalog or to a resource only
 * it references, such as a Workshop search manifest.
 */
export const WIKI_DATASET_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

const DEFAULT_MAX_DELETES = 1_000;

export type WikiRetentionResult = Readonly<{
  status: 'retained' | 'no_catalog';
  scanned: number;
  deleted: number;
  /** Expired keys left for the next run by the per-run delete limit. */
  remaining: number;
}>;

/**
 * Deletes immutable keys that no retained catalog reaches and that were
 * written before the retention window. Retained catalogs are the current one
 * and every catalog superseded inside the window, so a key leaves only after
 * the last catalog that referenced it has been out of service for the whole
 * window. The write-time condition protects resources uploaded ahead of their
 * selection. Keys without write-time metadata are never deleted.
 *
 * Run it as one `step.do()` callback of the publication Workflow: under the
 * sole-writer limit no projection can re-reference a key between the listing
 * and its deletion.
 */
export const retainWikiDatasets = Effect.fn('wiki-authoring.retain-wiki-datasets')(function* (options: Readonly<{
  store: WikiDatasetStore;
  /** The Wiki's catalog pointer, which names the catalog that must be kept. */
  pointer: WikiCatalogPointerPort;
  now?: () => Date;
  retentionMs?: number;
  maxDeletes?: number;
}>): Effect.fn.Return<WikiRetentionResult, unknown> {
  const { store } = options;
  const current = yield* requireCurrentCatalogKey(options.pointer);
  // Nothing is published: an emptied namespace is being rebuilt.
  if (current === null) return { status: 'no_catalog', scanned: 0, deleted: 0, remaining: 0 };

  const cutoff = (options.now?.() ?? new Date()).getTime()
    - (options.retentionMs ?? WIKI_DATASET_RETENTION_MS);
  const keys = yield* listStoredKeys(store);

  const catalogs = keys
    .filter(({ name }) => parseWikiDatasetKey(name)?.kind === 'catalog')
    // Catalogs without a write time sort last and are always retained.
    .sort((left, right) => (
      left.writtenAt === null || right.writtenAt === null
        ? Number(left.writtenAt === null) - Number(right.writtenAt === null)
        : left.writtenAt - right.writtenAt
    ));
  const retainedCatalogs = new Set([current]);
  catalogs.forEach((catalog, index) => {
    // A catalog stayed in service until the next one was written.
    const supersededAt = catalogs[index + 1]?.writtenAt ?? null;
    if (catalog.writtenAt === null || supersededAt === null || supersededAt >= cutoff) {
      retainedCatalogs.add(catalog.name);
    }
  });

  const reachable = new Set<string>(retainedCatalogs);
  const manifests = new Set<string>();
  yield* forEachStoreOperation(retainedCatalogs, (key) => Effect.gen(function* () {
    const catalog = yield* requireStored(store, key, wikiCatalogCodec, 'retention');
    for (const manifest of catalogManifestKeys(catalog)) manifests.add(manifest);
    for (const resource of workshopResourceKeys(catalog)) reachable.add(resource);
  }));
  yield* forEachStoreOperation(manifests, (key) => Effect.gen(function* () {
    reachable.add(key);
    const manifest = yield* requireStored(store, key, wikiDatasetManifestCodec, 'retention');
    for (const referenced of manifestReferenceKeys(manifest)) reachable.add(referenced);
  }));

  const expired = keys.filter(({ name, writtenAt }) => (
    parseWikiDatasetKey(name) !== null
    && !reachable.has(name)
    && writtenAt !== null
    && writtenAt < cutoff
  ));
  const batch = expired.slice(0, options.maxDeletes ?? DEFAULT_MAX_DELETES);
  yield* forEachStoreOperation(batch, ({ name }) => portStep(() => store.delete(name)));
  return {
    status: 'retained',
    scanned: keys.length,
    deleted: batch.length,
    remaining: expired.length - batch.length,
  };
});
