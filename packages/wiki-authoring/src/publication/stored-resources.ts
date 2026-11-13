import 'server-only';

import {
  wikiCurrentPointerCodec,
  wikiDatasetEntryDocuments,
  wikiDatasetKeyMetadataSchema,
  wikiDatasetKeys,
  type WikiCatalog,
  type WikiDatasetManifest,
} from '@daoyuan/content/wiki-dataset';

import type { WikiDatasetStore } from './store';

/**
 * Reads of what a store already holds, and the one statement of which keys a
 * catalog and a manifest reference. Publication, retention and takedown all
 * walk the published graph through these.
 */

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
 * The key of the catalog `wiki:current` names, for a task that deletes: null
 * while nothing is published, which is an emptied namespace being rebuilt. A
 * pointer that cannot be decoded fails the task.
 */
export async function requireCurrentCatalogKey(store: WikiDatasetStore, task: string): Promise<string | null> {
  const json = await store.get(wikiDatasetKeys.current);
  if (json === null) return null;
  const pointer = wikiCurrentPointerCodec.safeDecodeJson(json);
  if (!pointer.success) throw new Error(`Wiki ${task} cannot read the current pointer`);
  return wikiDatasetKeys.catalog(pointer.data.data.catalog);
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

/** The keys of the Workshop resources a catalog references besides its Dataset manifests. */
export function workshopResourceKeys(catalog: WikiCatalog): string[] {
  const { workshopSearch } = catalog;
  return [
    ...[catalog.workshopEntries, catalog.workshopCharacters, catalog.workshopLore, workshopSearch?.manifest]
      .flatMap((revision) => revision === undefined ? [] : [wikiDatasetKeys.resource(revision)]),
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
