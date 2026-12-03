import 'server-only';

import {
  wikiDatasetEntryDocuments,
  wikiDatasetKeyMetadataSchema,
  wikiDatasetKeys,
  type WikiCatalog,
  type WikiDatasetManifest,
} from '@daoyuan/content/wiki-dataset';
import { sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';

import type { WikiCatalogPointerPort } from './pointer';
import type { WikiDatasetStore } from './store';

/**
 * Reads of what a store already holds, and the one statement of which keys a
 * catalog and a manifest reference. Publication, retention and takedown all
 * walk the published graph through these.
 */

/** Store operations one publication task keeps in flight. */
const STORE_CONCURRENCY = 8;

/** Runs `operation` over `items` with at most `STORE_CONCURRENCY` in flight. */
export async function forEachStoreOperation<Item>(
  items: Iterable<Item>,
  operation: (item: Item) => Promise<void>,
): Promise<void> {
  const list = [...items];
  for (let start = 0; start < list.length; start += STORE_CONCURRENCY) {
    await Promise.all(list.slice(start, start + STORE_CONCURRENCY).map(operation));
  }
}

type StoredCodec<Data> = Readonly<{
  safeDecodeJson(json: string): { success: true; data: { data: Data } } | { success: false };
}>;

/** A stored Envelope's data, or null when the key is absent or its bytes cannot be decoded. */
export async function readStored<Data>(
  store: WikiDatasetStore,
  key: string,
  codec: StoredCodec<Data>,
): Promise<Data | null> {
  const json = await store.get(key);
  if (json === null) return null;
  const decoded = codec.safeDecodeJson(json);
  return decoded.success ? decoded.data.data : null;
}

/**
 * A content-addressed Envelope's data, or null when the key is absent, its
 * bytes do not hash to `revision`, or they cannot be decoded.
 */
export async function readVerifiedStored<Data>(
  store: WikiDatasetStore,
  key: string,
  revision: string,
  codec: StoredCodec<Data>,
): Promise<Data | null> {
  const json = await store.get(key);
  if (json === null || sha256Utf8(json) !== revision) return null;
  const decoded = codec.safeDecodeJson(json);
  return decoded.success ? decoded.data.data : null;
}

/**
 * A stored Envelope's data for a task that deletes: deleting around a root it
 * cannot read could remove bytes that root references, so it fails instead.
 */
export async function requireStored<Data>(
  store: WikiDatasetStore,
  key: string,
  codec: StoredCodec<Data>,
  task: string,
): Promise<Data> {
  const data = await readStored(store, key, codec);
  if (data === null) throw new Error(`Wiki ${task} cannot read ${key}`);
  return data;
}

/**
 * The key of the catalog the Wiki serves, for a task that deletes: null
 * while nothing is published, which is an emptied namespace being rebuilt.
 * The pointer is read strongly consistently, so a deleting task never keeps
 * an older catalog for the current one.
 */
export async function requireCurrentCatalogKey(pointer: WikiCatalogPointerPort): Promise<string | null> {
  const catalog = await pointer.read();
  return catalog === null ? null : wikiDatasetKeys.catalog(catalog);
}

/** A listed key with its write time; null when its metadata carries none. */
export type WikiStoredKey = Readonly<{ name: string; writtenAt: number | null }>;

/** Every key of the namespace's Wiki prefix. */
export async function listStoredKeys(store: WikiDatasetStore): Promise<WikiStoredKey[]> {
  const keys: WikiStoredKey[] = [];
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

/** The keys of the Dataset manifests a catalog lists. */
export function catalogManifestKeys(catalog: WikiCatalog): string[] {
  return catalog.datasets.map(({ manifest }) => wikiDatasetKeys.dataset(manifest));
}

/**
 * The keys of the Workshop resources a catalog references besides its Dataset
 * manifests: its Workshop indexes and search, and each Workshop Dataset's
 * stored projection.
 */
export function workshopResourceKeys(catalog: WikiCatalog): string[] {
  const { workshopSearch } = catalog;
  return [
    ...[
      catalog.workshopEntries,
      catalog.workshopCharacters,
      catalog.workshopLore,
      catalog.workshopCitations,
      workshopSearch?.manifest,
      ...catalog.datasets.map(({ projection }) => projection),
    ].flatMap((revision) => revision === undefined ? [] : [wikiDatasetKeys.resource(revision)]),
    ...(workshopSearch?.artifacts ?? []).map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  ];
}

/** The keys of one entry's documents: its own, then its editions'. */
export function entryDocumentKeys(summary: WikiDatasetManifest['entries'][number]): string[] {
  return wikiDatasetEntryDocuments(summary).map(wikiDatasetKeys.entry);
}

/** Every key a manifest references: entry documents, named resources and search artifacts. */
export function manifestReferenceKeys(manifest: WikiDatasetManifest): string[] {
  return [
    ...manifest.entries.flatMap(entryDocumentKeys),
    ...manifest.resources.map(({ resource }) => wikiDatasetKeys.resource(resource)),
    ...manifest.search.map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  ];
}
