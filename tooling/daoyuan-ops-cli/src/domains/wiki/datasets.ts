import { failed } from '@daoyuan/cli/operation';
import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeyMetadataSchema,
  wikiDatasetKeys,
  wikiWorkshopEntryIndexCodec,
} from '@daoyuan/content/wiki-dataset';
import { workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';

import type { WikiBuiltinDataset, WikiBuiltinSelection, WikiPublicationProvision } from '@daoyuan/app-manifest/provisions';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type { KvPair, ListedKey, WikiCloudflareClient } from './cloudflare';

/**
 * A produced Dataset against its selection: `new` has none, `changed` has
 * another manifest, and `provenance-only` has another manifest that already
 * publishes this checkout's content, so the selection stays.
 */
export type DatasetPlan = Readonly<{
  datasetId: string;
  state: 'unchanged' | 'new' | 'changed' | 'provenance-only';
  produced: string;
  selected: string | null;
  entries: number;
  resources: number;
  bytes: number;
}>;

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

export function planDatasets(
  produced: readonly WikiBuiltinDataset[],
  selections: readonly WikiBuiltinSelection[],
): DatasetPlan[] {
  const selected = new Map(selections.map(({ datasetId, manifestRevision }) => [datasetId, manifestRevision]));
  return produced.map((dataset) => {
    const current = selected.get(dataset.datasetId) ?? null;
    return {
      datasetId: dataset.datasetId,
      state: current === null ? 'new' : current === dataset.manifestRevision ? 'unchanged' : 'changed',
      produced: dataset.manifestRevision,
      selected: current,
      entries: dataset.entryCount,
      resources: dataset.resources.length,
      bytes: dataset.resources.reduce((sum, { value }) => sum + utf8Bytes(value), 0),
    };
  });
}

/**
 * The Datasets whose stored manifest, `stored` of each, differs from the
 * produced one only in provenance, which `publishesProduced` judges by
 * reading the namespace.
 */
export const provenanceOnlyDatasets = Effect.fn('ops-cli.wiki.provenance-only-datasets')(function* (
  client: WikiCloudflareClient,
  datasets: readonly Readonly<{ datasetId: string; stored: string }>[],
  publishesProduced: WikiPublicationProvision['publishesProduced'],
): Effect.fn.Return<Set<string>, unknown> {
  const read = promiseFunction((key: string) => client.getValue(key));
  const same = yield* Effect.forEach(datasets, ({ datasetId, stored }) => (
    portStep(() => publishesProduced({ manifestRevision: stored, read })).pipe(Effect.map((matches) => (matches ? [datasetId] : [])))
  ));
  return new Set(same.flat());
});

/** Selected Datasets this checkout no longer produces; publication keeps projecting them. */
export function unproducedSelections(
  produced: readonly WikiBuiltinDataset[],
  selections: readonly WikiBuiltinSelection[],
): WikiBuiltinSelection[] {
  const ids = new Set(produced.map(({ datasetId }) => datasetId));
  return selections.filter(({ datasetId }) => !ids.has(datasetId));
}

/** Every produced resource once: Datasets share the changelog and unchanged documents. */
export function uniqueResources(produced: readonly WikiBuiltinDataset[]): KvPair[] {
  const resources = new Map<string, string>();
  for (const dataset of produced) {
    for (const { key, value } of dataset.resources) resources.set(key, value);
  }
  return [...resources].map(([key, value]) => ({ key, value }));
}

export function totalBytes(resources: readonly KvPair[]): number {
  return resources.reduce((sum, { value }) => sum + utf8Bytes(value), 0);
}

/**
 * Keys already in the namespace that a run may reuse instead of uploading
 * again: those retention cannot delete before the publication this run starts
 * makes them reachable. `published` keys are reachable from the catalog in
 * service and stay retained. Any other key counts only when its write time
 * falls inside the retention window less a safety margin; older or unstamped
 * keys are written again, which also refreshes their write time.
 */
export function reusableKeys(options: Readonly<{
  listed: readonly ListedKey[];
  published: ReadonlySet<string>;
  now: number;
  retentionMs: number;
  marginMs: number;
}>): Set<string> {
  const since = options.now - (options.retentionMs - options.marginMs);
  return new Set(options.listed.flatMap(({ name, metadata }) => {
    if (options.published.has(name)) return [name];
    const decoded = wikiDatasetKeyMetadataSchema.safeParse(metadata);
    return decoded.success && Date.parse(decoded.data.writtenAt) >= since ? [name] : [];
  }));
}

/** Every key of the produced Datasets whose manifest the published catalog already references. */
export function publishedKeys(
  produced: readonly WikiBuiltinDataset[],
  published: PublishedCatalog | null,
): Set<string> {
  return new Set(produced
    .filter(({ datasetId, manifestRevision }) => published?.builtin.get(datasetId) === manifestRevision)
    .flatMap(({ resources }) => resources.map(({ key }) => key)));
}

export type PublishedCatalog = Readonly<{
  revision: string;
  fingerprint: string;
  /** Builtin Dataset ID to the manifest the catalog references. */
  builtin: ReadonlyMap<string, string>;
  /** The catalog's Workshop entry index; null when it lists no Workshop Dataset. */
  workshopEntries: string | null;
}>;

/** Prefix of the pointer and the catalogs, and of no other key kind. */
const CATALOG_KEYS_PREFIX = `${wikiDatasetKeys.prefix}c`;

/**
 * The catalog `wiki:current` names, or null when none is published. A deleted
 * key stays readable for a while, so the key listing decides whether the
 * pointer and its catalog still exist: an emptied namespace reads as
 * unpublished at once.
 */
export const readPublishedCatalog = Effect.fn('ops-cli.wiki.read-published-catalog')(function* (client: WikiCloudflareClient): Effect.fn.Return<PublishedCatalog | null, unknown> {
  const pointerJson = yield* client.getValue(wikiDatasetKeys.current);
  if (pointerJson === null) return null;
  const pointer = wikiCurrentPointerCodec.safeDecodeJson(pointerJson);
  if (!pointer.success) return yield* Effect.fail(failed(`${wikiDatasetKeys.current} is not a valid catalog pointer`, { cause: pointer.error }));
  const revision = pointer.data.data.catalog;
  const listed = new Set((yield* client.listKeys(CATALOG_KEYS_PREFIX)).map(({ name }) => name));
  if (!listed.has(wikiDatasetKeys.current) || !listed.has(wikiDatasetKeys.catalog(revision))) return null;
  const catalogJson = yield* client.getValue(wikiDatasetKeys.catalog(revision));
  if (catalogJson === null) return yield* Effect.fail(failed(`The published catalog ${revision} is missing`));
  const catalog = wikiCatalogCodec.safeDecodeJson(catalogJson);
  if (!catalog.success) return yield* Effect.fail(failed(`The published catalog ${revision} is invalid`, { cause: catalog.error }));
  return {
    revision,
    fingerprint: catalog.data.data.fingerprint,
    builtin: new Map(catalog.data.data.datasets
      .filter(({ source }) => source === 'builtin')
      .map(({ datasetId, manifest }) => [datasetId, manifest])),
    workshopEntries: catalog.data.data.workshopEntries ?? null,
  };
});

/** Whether the published catalog lists a Workshop entry, in any Dataset. */
export const publishedCatalogListsEntry = Effect.fn('ops-cli.wiki.published-catalog-lists-entry')(function* (
  client: WikiCloudflareClient,
  published: PublishedCatalog | null,
  entryId: string,
): Effect.fn.Return<boolean, unknown> {
  if (published === null || published.workshopEntries === null) return false;
  const key = wikiDatasetKeys.resource(published.workshopEntries);
  const json = yield* client.getValue(key);
  if (json === null) return yield* Effect.fail(failed(`The published Workshop entry index ${key} is missing`));
  const index = wikiWorkshopEntryIndexCodec.safeDecodeJson(json);
  if (!index.success) return yield* Effect.fail(failed(`The published Workshop entry index ${key} is invalid`, { cause: index.error }));
  return Object.hasOwn(index.data.data.datasets, workshopWikiEntryId(entryId));
});
