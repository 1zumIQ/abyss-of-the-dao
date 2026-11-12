import 'server-only';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeyMetadataSchema,
  wikiDatasetEntryDocuments,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
} from '@daoyuan/content/wiki-dataset';

import { workshopResourceKeys } from './projection';
import type { WikiDatasetStore } from './store';

/** Covers browser sessions pinned to a superseded catalog. */
export const WIKI_DATASET_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

const DEFAULT_MAX_DELETES = 1_000;

export type WikiRetentionResult = Readonly<{
  status: 'retained' | 'no_catalog';
  scanned: number;
  deleted: number;
  /** Expired keys left for the next run by the per-run delete limit. */
  remaining: number;
}>;

type ListedKey = Readonly<{ name: string; writtenAt: number | null }>;

async function listKeys(store: WikiDatasetStore): Promise<ListedKey[]> {
  const keys: ListedKey[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.list({
      prefix: wikiDatasetKeys.prefix,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const { name, metadata } of page.keys) {
      const decoded = wikiDatasetKeyMetadataSchema.safeParse(metadata);
      keys.push({ name, writtenAt: decoded.success ? Date.parse(decoded.data.writtenAt) : null });
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
  return keys;
}

async function requireResource<Data>(
  store: WikiDatasetStore,
  key: string,
  codec: Readonly<{
    safeDecodeJson(json: string): { success: true; data: { data: Data } } | { success: false };
  }>,
): Promise<Data> {
  const json = await store.get(key);
  const decoded = json === null ? null : codec.safeDecodeJson(json);
  if (decoded === null || !decoded.success) {
    // Deleting around an unreadable root could remove bytes it references.
    throw new Error(`Wiki retention cannot read ${key}`);
  }
  return decoded.data.data;
}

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
export async function retainWikiDatasets(options: Readonly<{
  store: WikiDatasetStore;
  now?: () => Date;
  retentionMs?: number;
  maxDeletes?: number;
}>): Promise<WikiRetentionResult> {
  const { store } = options;
  const pointerJson = await store.get(wikiDatasetKeys.current);
  if (pointerJson === null) {
    // Nothing is published: an emptied namespace is being rebuilt.
    return { status: 'no_catalog', scanned: 0, deleted: 0, remaining: 0 };
  }
  const pointer = wikiCurrentPointerCodec.safeDecodeJson(pointerJson);
  if (!pointer.success) throw new Error('Wiki retention cannot read the current pointer');

  const cutoff = (options.now?.() ?? new Date()).getTime()
    - (options.retentionMs ?? WIKI_DATASET_RETENTION_MS);
  const keys = await listKeys(store);

  const catalogs = keys
    .filter(({ name }) => parseWikiDatasetKey(name)?.kind === 'catalog')
    // Catalogs without a write time sort last and are always retained.
    .sort((left, right) => (
      left.writtenAt === null || right.writtenAt === null
        ? Number(left.writtenAt === null) - Number(right.writtenAt === null)
        : left.writtenAt - right.writtenAt
    ));
  const retainedCatalogs = new Set([wikiDatasetKeys.catalog(pointer.data.data.catalog)]);
  catalogs.forEach((catalog, index) => {
    // A catalog stayed in service until the next one was written.
    const supersededAt = catalogs[index + 1]?.writtenAt ?? null;
    if (catalog.writtenAt === null || supersededAt === null || supersededAt >= cutoff) {
      retainedCatalogs.add(catalog.name);
    }
  });

  const reachable = new Set<string>(retainedCatalogs);
  const manifests = new Set<string>();
  for (const key of retainedCatalogs) {
    const catalog = await requireResource(store, key, wikiCatalogCodec);
    for (const { manifest } of catalog.datasets) manifests.add(wikiDatasetKeys.dataset(manifest));
    for (const key of workshopResourceKeys(catalog)) reachable.add(key);
  }
  for (const key of manifests) {
    reachable.add(key);
    const manifest = await requireResource(store, key, wikiDatasetManifestCodec);
    for (const document of manifest.entries.flatMap(wikiDatasetEntryDocuments)) reachable.add(wikiDatasetKeys.entry(document));
    for (const { resource } of manifest.resources) reachable.add(wikiDatasetKeys.resource(resource));
    for (const { resource, scope } of manifest.search) {
      reachable.add(wikiDatasetKeys.search(resource, scope));
    }
  }

  const expired = keys.filter(({ name, writtenAt }) => (
    parseWikiDatasetKey(name) !== null
    && !reachable.has(name)
    && writtenAt !== null
    && writtenAt < cutoff
  ));
  const batch = expired.slice(0, options.maxDeletes ?? DEFAULT_MAX_DELETES);
  for (const { name } of batch) await store.delete(name);
  return {
    status: 'retained',
    scanned: keys.length,
    deleted: batch.length,
    remaining: expired.length - batch.length,
  };
}
