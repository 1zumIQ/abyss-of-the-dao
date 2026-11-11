import 'server-only';

import {
  WIKI_DATASET_RESOURCES,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  workshopWikiDatasetId,
  workshopWikiEntryId,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetId,
  type WikiDatasetKeyMetadata,
  type WikiDatasetManifest,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { buildWorkshopDatasetSearch } from '@daoyuan/content/workshop-search-build';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { SearchArtifactBudgetError } from '@daoyuan/search/build';
import { CATALOG_SEARCH_FORMAT } from '@daoyuan/search/contracts';

import {
  encodeCurrentPointer,
  listsProjectedEntries,
  planWikiPublication,
  projectCatalog,
  projectWorkshopEntryIndex,
  projectWorkshopDataset,
  projectWorkshopManifest,
  type WikiPublicationSelections,
  type WikiResource,
} from './projection';
import type { WikiDatasetStore } from './store';

export type WikiPublicationResult = Readonly<{
  status: 'published' | 'unchanged';
  catalog: WikiResourceRevision;
  fingerprint: WikiResourceRevision;
  /** Keys this run wrote, including the catalog and the pointer. */
  writes: number;
  /** Datasets published without search because their entries exceed the index limits. */
  withoutSearch: readonly WikiDatasetId[];
}>;

const WRITE_CONCURRENCY = 8;

function decodeJson<Data>(
  codec: Readonly<{
    safeDecodeJson(json: string): { success: true; data: { data: Data } } | { success: false };
  }>,
  json: string | null,
): Data | null {
  if (json === null) return null;
  const decoded = codec.safeDecodeJson(json);
  return decoded.success ? decoded.data.data : null;
}

/** The catalog `wiki:current` names, or null when either is absent or unreadable. */
export async function readCurrentWikiCatalog(store: WikiDatasetStore): Promise<Readonly<{
  revision: WikiResourceRevision;
  catalog: WikiCatalog;
}> | null> {
  const pointer = decodeJson(wikiCurrentPointerCodec, await store.get(wikiDatasetKeys.current));
  if (pointer === null) return null;
  const catalog = decodeJson(
    wikiCatalogCodec,
    await store.get(wikiDatasetKeys.catalog(pointer.catalog)),
  );
  return catalog === null ? null : { revision: pointer.catalog, catalog };
}

/**
 * The document revision the current catalog publishes for a Workshop entry,
 * or null when it publishes none. Editors compare it with the selected head.
 */
export async function readPublishedWorkshopEntryRevision(
  store: WikiDatasetStore,
  entry: Readonly<{ packageId: string; entryId: string }>,
): Promise<WikiResourceRevision | null> {
  const datasetId = workshopWikiDatasetId(entry.packageId);
  const listed = (await readCurrentWikiCatalog(store))?.catalog.datasets
    .find((dataset) => dataset.datasetId === datasetId);
  if (listed === undefined) return null;
  const manifest = decodeJson(
    wikiDatasetManifestCodec,
    await store.get(wikiDatasetKeys.dataset(listed.manifest)),
  );
  const id = workshopWikiEntryId(entry.entryId);
  return manifest?.entries.find((summary) => summary.id === id)?.document ?? null;
}

/** Whether the current catalog lists the package's Dataset, which is when the Wiki serves its pages. */
export async function isWorkshopPackagePublished(store: WikiDatasetStore, packageId: string): Promise<boolean> {
  const datasetId = workshopWikiDatasetId(packageId);
  return (await readCurrentWikiCatalog(store))?.catalog.datasets
    .some((dataset) => dataset.datasetId === datasetId) ?? false;
}

async function putAll(
  store: WikiDatasetStore,
  resources: readonly WikiResource[],
  metadata: WikiDatasetKeyMetadata,
): Promise<void> {
  for (let start = 0; start < resources.length; start += WRITE_CONCURRENCY) {
    await Promise.all(
      resources.slice(start, start + WRITE_CONCURRENCY)
        .map(({ key, json }) => store.put(key, json, { metadata })),
    );
  }
}

/** Whether a published manifest names a search manifest in the format this build writes. */
async function hasCurrentSearch(store: WikiDatasetStore, manifest: WikiDatasetManifest): Promise<boolean> {
  const reference = manifest.resources.find(({ name }) => name === WIKI_DATASET_RESOURCES.searchManifest);
  if (reference === undefined) return false;
  const json = await store.get(wikiDatasetKeys.resource(reference.resource));
  if (json === null) return false;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return false;
  }
  const decoded = workshopSearchArtifactPolicy.manifest.safeDecode(value);
  return decoded.success
    && requireCanonicalJson(decoded.data.data.format) === requireCanonicalJson(CATALOG_SEARCH_FORMAT);
}

/**
 * Projects current selections into the store: entry documents and search
 * resources, then Dataset manifests, then the catalog, then `wiki:current`. Call it from one
 * `step.do()` callback of the sole-writer Workflow, so every retry reads
 * selections again and never replays an older snapshot.
 *
 * The previous catalog only saves work. Keys are content-derived, so a stale
 * or missing hint costs redundant writes and never changes the result. A
 * Dataset whose previous manifest lists the same entries with a search index
 * in the current format keeps that manifest, and no index is built for it.
 */
export async function publishWikiCatalog(options: Readonly<{
  /** Reads one consistent snapshot; its transaction ends before any store I/O. */
  readSelections: () => Promise<WikiPublicationSelections>;
  store: WikiDatasetStore;
  now?: () => Date;
}>): Promise<WikiPublicationResult> {
  const { store } = options;
  const plan = planWikiPublication(await options.readSelections());
  const previous = await readCurrentWikiCatalog(store);
  if (previous?.catalog.fingerprint === plan.fingerprint) {
    return {
      status: 'unchanged',
      catalog: previous.revision,
      fingerprint: plan.fingerprint,
      writes: 0,
      withoutSearch: [],
    };
  }

  const metadata = { writtenAt: (options.now?.() ?? new Date()).toISOString() };
  const previousManifests = new Map(
    previous?.catalog.datasets.map(({ datasetId, manifest }) => [datasetId, manifest]),
  );
  const datasets: WikiCatalogDataset[] = [...plan.builtin];
  let writes = 0;
  const withoutSearch: WikiDatasetId[] = [];
  for (const planned of plan.workshop) {
    const projected = projectWorkshopDataset(planned);
    const previousRevision = previousManifests.get(planned.datasetId);
    const previousManifest = previousRevision === undefined ? null : decodeJson(
      wikiDatasetManifestCodec,
      await store.get(wikiDatasetKeys.dataset(previousRevision)),
    );
    // An unchanged manifest was published with everything it references.
    if (
      previousRevision !== undefined
      && previousManifest !== null
      && listsProjectedEntries(previousManifest, projected)
      && await hasCurrentSearch(store, previousManifest)
    ) {
      datasets.push({ datasetId: planned.datasetId, source: 'workshop', manifest: previousRevision });
      continue;
    }

    const search = await buildWorkshopDatasetSearch(planned.datasetId, projected.entries)
      .catch((error: unknown) => {
        if (error instanceof SearchArtifactBudgetError) return null;
        throw error;
      });
    if (search === null) withoutSearch.push(planned.datasetId);
    const { manifest, search: searchResources } = projectWorkshopManifest(projected, search);
    if (previousRevision !== manifest.revision) {
      const published = new Set(previousManifest === null ? [] : [
        ...previousManifest.entries.map(({ document }) => wikiDatasetKeys.entry(document)),
        ...previousManifest.resources.map(({ resource }) => wikiDatasetKeys.resource(resource)),
        ...previousManifest.search.map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
      ]);
      const missing = [...projected.documents, ...searchResources].filter(({ key }) => !published.has(key));
      await putAll(store, missing, metadata);
      await store.put(manifest.key, manifest.json, { metadata });
      writes += missing.length + 1;
    }
    datasets.push({
      datasetId: planned.datasetId,
      source: 'workshop',
      manifest: manifest.revision,
    });
  }

  const entryIndex = projectWorkshopEntryIndex(plan.workshop);
  if (entryIndex !== null) {
    await store.put(entryIndex.key, entryIndex.json, { metadata });
    writes += 1;
  }
  const catalog = projectCatalog(plan.fingerprint, datasets, entryIndex?.revision ?? null);
  // Rewriting an existing catalog refreshes its write time, which retention
  // reads as the moment its predecessor was superseded.
  await store.put(catalog.key, catalog.json, { metadata });
  await store.put(wikiDatasetKeys.current, encodeCurrentPointer(catalog.revision), { metadata });
  return {
    status: 'published',
    catalog: catalog.revision,
    fingerprint: plan.fingerprint,
    writes: writes + 2,
    withoutSearch,
  };
}
