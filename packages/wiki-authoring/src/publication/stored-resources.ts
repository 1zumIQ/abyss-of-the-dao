import 'server-only';

import {
  WIKI_CATALOG_WORKSHOP_INDEXES,
  wikiDatasetEntryDocuments,
  wikiDatasetKeyMetadataSchema,
  wikiDatasetKeys,
  type WikiCatalog,
  type WikiDatasetManifest,
} from '@daoyuan/content/wiki-dataset';
import { sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';
import type { VersionedEnvelopeStorageCodec } from '@daoyuan/schema/versioned-envelope';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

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
export function forEachStoreOperation<Item>(
  items: Iterable<Item>,
  operation: (item: Item) => Effect.Effect<unknown, unknown>,
): Effect.Effect<void, unknown> {
  return Effect.forEach(items, operation, { concurrency: STORE_CONCURRENCY, discard: true }).pipe(
    Effect.withSpan('wiki-authoring.for-each-store-operation'),
  );
}

type StoredCodec<Data> = Pick<VersionedEnvelopeStorageCodec<Data>, 'safeDecodeJson'>;

/** Why the store cannot supply the data a key names. */
export class WikiStoredResourceError extends Data.TaggedError('WikiStoredResourceError')<{
  readonly reason: 'missing' | 'digest_mismatch' | 'undecodable';
  readonly message: string;
  readonly cause?: unknown;
}> {}

function unavailable(key: string, reason: WikiStoredResourceError['reason'], cause?: unknown) {
  return Effect.fail(new WikiStoredResourceError({ reason, message: `The Wiki cannot read ${key}`, cause }));
}

/**
 * A stored Envelope's data, whose bytes must hash to `revision` when one is
 * given. A task that deletes reads through this: deleting around a root it
 * cannot read could remove bytes that root references, so it fails instead.
 */
export const requireStored = Effect.fn('wiki-authoring.require-stored')(function* <Data>(
  store: WikiDatasetStore,
  key: string,
  codec: StoredCodec<Data>,
  revision?: string,
): Effect.fn.Return<Data, unknown> {
  const json = yield* portStep(() => store.get(key));
  if (json === null) return yield* unavailable(key, 'missing');
  if (revision !== undefined && sha256Utf8(json) !== revision) return yield* unavailable(key, 'digest_mismatch');
  const decoded = codec.safeDecodeJson(json);
  if (!decoded.success) return yield* unavailable(key, 'undecodable', decoded.error);
  return decoded.data.data;
});

/**
 * The same data for a task that writes again what it cannot read: null for
 * every reason the store cannot supply it, while a failed read still fails.
 */
export function readStored<Data>(
  store: WikiDatasetStore,
  key: string,
  codec: StoredCodec<Data>,
  revision?: string,
): Effect.Effect<Data | null, unknown> {
  return requireStored(store, key, codec, revision).pipe(
    // The publication writes the resource again, whatever made it unreadable.
    Effect.catchIf((error) => error instanceof WikiStoredResourceError, () => Effect.succeed(null)),
  );
}

/**
 * The key of the catalog the Wiki serves, for a task that deletes: null
 * while nothing is published, which is an emptied namespace being rebuilt.
 * The pointer is read strongly consistently, so a deleting task never keeps
 * an older catalog for the current one.
 */
export const requireCurrentCatalogKey = Effect.fn('wiki-authoring.require-current-catalog-key')(function* (
  pointer: WikiCatalogPointerPort,
): Effect.fn.Return<string | null, unknown> {
  const catalog = yield* portStep(() => pointer.read());
  return catalog === null ? null : wikiDatasetKeys.catalog(catalog);
});

/** A listed key with its write time; null when its metadata carries none. */
export type WikiStoredKey = Readonly<{ name: string; writtenAt: number | null }>;

/** Every key of the namespace's Wiki prefix. */
export const listStoredKeys = Effect.fn('wiki-authoring.list-stored-keys')(function* (
  store: WikiDatasetStore,
): Effect.fn.Return<WikiStoredKey[], unknown> {
  const keys: WikiStoredKey[] = [];
  let cursor: string | undefined;
  do {
    const pageCursor = cursor;
    const page = yield* portStep(() => store.list({
      prefix: wikiDatasetKeys.prefix,
      ...(pageCursor === undefined ? {} : { cursor: pageCursor }),
    }));
    for (const { name, metadata } of page.keys) {
      const decoded = wikiDatasetKeyMetadataSchema.safeParse(metadata);
      keys.push({ name, writtenAt: decoded.success ? Date.parse(decoded.data.writtenAt) : null });
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
  return keys;
});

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
      ...WIKI_CATALOG_WORKSHOP_INDEXES.map((field) => catalog[field]),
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
