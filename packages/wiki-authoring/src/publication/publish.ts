import 'server-only';

import {
  wikiCatalogCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetKeyMetadata,
  type WikiDatasetManifest,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import {
  workshopWikiDatasetId,
  workshopWikiEntryId,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset/identity';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import {
  buildWorkshopSearch,
  projectWorkshopSearchDocuments,
  type WorkshopSearchDocuments,
} from '@daoyuan/content/workshop-search-build';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { SearchArtifactBudgetError } from '@daoyuan/search/build';
import { CATALOG_SEARCH_FORMAT } from '@daoyuan/search/contracts';

import {
  encodeCurrentPointer,
  planWikiPublication,
  projectCatalog,
  projectWorkshopCharacterIndex,
  projectWorkshopCitationIndex,
  projectWorkshopDataset,
  projectWorkshopEntryIndex,
  projectWorkshopLoreIndex,
  projectWorkshopManifest,
  projectWorkshopSearch,
  type WikiProjectedWorkshopDataset,
  type WikiPublicationSelections,
  type WikiResource,
} from './projection';
import type { WikiCatalogPointerPort } from './pointer';
import type { WikiDatasetStore } from './store';
import { entryDocumentKeys, forEachStoreOperation, readStored, workshopResourceKeys } from './stored-resources';

/** What the Wiki publishes: the catalog pointer and the namespace its catalogs live in. */
export type WikiPublishedDatasets = Readonly<{
  store: WikiDatasetStore;
  pointer: WikiCatalogPointerPort;
}>;

export type WikiPublicationResult = Readonly<{
  status: 'published' | 'unchanged';
  catalog: WikiResourceRevision;
  fingerprint: WikiResourceRevision;
  /** Keys this run wrote, including the catalog and the pointer. */
  writes: number;
  /**
   * The Workshop entries exceed what one search index admits, so the catalog
   * was published without Workshop search.
   */
  withoutSearch: boolean;
}>;

/** A stored catalog, or null when its key is absent or unreadable. */
async function readCatalogAt(store: WikiDatasetStore, revision: WikiResourceRevision): Promise<Readonly<{
  revision: WikiResourceRevision;
  catalog: WikiCatalog;
}> | null> {
  const catalog = await readStored(store, wikiDatasetKeys.catalog(revision), wikiCatalogCodec);
  return catalog === null ? null : { revision, catalog };
}

/** The catalog the Wiki serves, or null when none is published or its catalog is unreadable. */
export async function readCurrentWikiCatalog({ store, pointer }: WikiPublishedDatasets): Promise<Readonly<{
  revision: WikiResourceRevision;
  catalog: WikiCatalog;
}> | null> {
  const revision = await pointer.read();
  return revision === null ? null : readCatalogAt(store, revision);
}

/**
 * The manifest of the package's Dataset in the current catalog: null when the
 * catalog does not list the Dataset, undefined when the listed manifest is
 * absent or unreadable.
 */
async function readCurrentWorkshopManifest(
  published: WikiPublishedDatasets,
  packageId: string,
): Promise<WikiDatasetManifest | null | undefined> {
  const { store } = published;
  const datasetId = workshopWikiDatasetId(packageId);
  const listed = (await readCurrentWikiCatalog(published))?.catalog.datasets
    .find((dataset) => dataset.datasetId === datasetId);
  if (listed === undefined) return null;
  return await readStored(store, wikiDatasetKeys.dataset(listed.manifest), wikiDatasetManifestCodec) ?? undefined;
}

/**
 * The document revision the current catalog publishes for a Workshop entry,
 * or null when it publishes none. Editors compare it with the selected head.
 */
export async function readPublishedWorkshopEntryRevision(
  published: WikiPublishedDatasets,
  entry: Readonly<{ packageId: string; entryId: string }>,
): Promise<WikiResourceRevision | null> {
  const manifest = await readCurrentWorkshopManifest(published, entry.packageId);
  const id = workshopWikiEntryId(entry.entryId);
  return manifest?.entries.find((summary) => summary.id === id)?.document ?? null;
}

/** A Workshop entry the Wiki publishes a document for, and the release that document was written against. */
export type WikiPublishedWorkshopEntry = Readonly<{
  /** The bare entry UUID. */
  entryId: string;
  kind: WikiEntryKind;
  releaseId: string;
  version: string;
}>;

/**
 * What the Wiki serves of a package now: null when the current catalog does
 * not list its Dataset, else the entries its manifest publishes. A listed
 * Dataset whose manifest cannot be read still has its pages listed, so it
 * answers with no entries.
 */
export async function readPublishedWorkshopPackage(
  published: WikiPublishedDatasets,
  packageId: string,
): Promise<Readonly<{ entries: readonly WikiPublishedWorkshopEntry[] }> | null> {
  const manifest = await readCurrentWorkshopManifest(published, packageId);
  if (manifest === null) return null;
  return {
    entries: (manifest?.entries ?? []).flatMap(({ kind, source }) => (
      source.kind === 'workshop'
        ? [{ entryId: source.entryId, kind, releaseId: source.releaseId, version: source.version }]
        : []
    )),
  };
}

async function putAll(
  store: WikiDatasetStore,
  resources: readonly WikiResource[],
  metadata: WikiDatasetKeyMetadata,
): Promise<void> {
  await forEachStoreOperation(resources, ({ key, json }) => store.put(key, json, { metadata }));
}

/** Whether a catalog lists Workshop Datasets but publishes no Workshop search for them. */
function lacksWorkshopSearch(catalog: WikiCatalog): boolean {
  return catalog.workshopEntries !== undefined && catalog.workshopSearch === undefined;
}

/**
 * Whether a published Workshop search indexes exactly these documents in the
 * format this build writes, so its manifest and artifacts serve again.
 */
async function indexesDocuments(
  store: WikiDatasetStore,
  search: NonNullable<WikiCatalog['workshopSearch']>,
  documents: WorkshopSearchDocuments,
): Promise<boolean> {
  const json = await store.get(wikiDatasetKeys.resource(search.manifest));
  if (json === null) return false;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return false;
  }
  const decoded = workshopSearchArtifactPolicy.manifest.safeDecode(value);
  if (!decoded.success) return false;
  const manifest = decoded.data.data;
  return requireCanonicalJson(manifest.format) === requireCanonicalJson(CATALOG_SEARCH_FORMAT)
    && documents.scopes.every(({ scope, documentSetHash }) => (
      manifest.scopes[scope]?.documentSetHash === documentSetHash
    ));
}

/** Null when the Workshop entries exceed what one search index admits. */
async function withinSearchBudget<T>(build: () => Promise<T>): Promise<T | null> {
  try {
    return await build();
  } catch (error) {
    if (error instanceof SearchArtifactBudgetError) return null;
    throw error;
  }
}

/**
 * The catalog's reference to the search of every Workshop entry, writing its
 * resources first unless the previous catalog's search already indexes the
 * same documents. Null when the entries exceed what one index admits.
 */
async function publishWorkshopSearch(
  store: WikiDatasetStore,
  projected: readonly WikiProjectedWorkshopDataset[],
  previous: WikiCatalog | undefined,
  write: (resources: readonly WikiResource[]) => Promise<void>,
): Promise<NonNullable<WikiCatalog['workshopSearch']> | null> {
  const documents = await withinSearchBudget(() => projectWorkshopSearchDocuments(
    projected.flatMap(({ entries }) => entries),
  ));
  if (documents === null) return null;
  const published = previous?.workshopSearch;
  if (published !== undefined && await indexesDocuments(store, published, documents)) return published;
  const search = await withinSearchBudget(() => buildWorkshopSearch(documents));
  if (search === null) return null;
  const { resources, reference } = projectWorkshopSearch(search);
  await write(resources);
  return reference;
}

/** How a publication reads the selections it projects. */
export type WikiPublicationSelectionReaders = Readonly<{
  /** The fingerprint of the current selections, read without their documents. */
  readFingerprint: () => Promise<string>;
  /** Reads one consistent snapshot with the documents; its transaction ends before any store I/O. */
  readSelections: () => Promise<WikiPublicationSelections>;
}>;

/**
 * Projects current selections into the store: entry documents, then Dataset
 * manifests, then the catalog's Workshop indexes and search, then the catalog.
 * It first compares the selections' fingerprint, read without any document,
 * with the served catalog's, so a run with nothing new to publish reads no
 * selected document.
 * Then it advances the Wiki's catalog pointer from the catalog it read to the
 * new one, which makes the Wiki refresh the pages that changed, and writes
 * the `wiki:current` copy for operator tooling. Call it from one `step.do()`
 * callback of the sole-writer Workflow, so every retry reads selections
 * again and never replays an older snapshot.
 *
 * The previous catalog only saves work. Keys are content-derived, so a stale
 * or missing hint costs redundant writes and never changes the result. A
 * Dataset whose projected manifest the previous catalog already lists keeps
 * it, a Workshop resource the previous catalog already references is not
 * written again, and no search index is built while the previous one indexes
 * the same documents.
 */
export async function publishWikiCatalog(options: WikiPublishedDatasets & WikiPublicationSelectionReaders & Readonly<{
  now?: () => Date;
}>): Promise<WikiPublicationResult> {
  const { store, pointer } = options;
  const served = await pointer.read();
  const previous = served === null ? null : await readCatalogAt(store, served);
  const unchanged = (fingerprint: string): WikiPublicationResult | null => (
    previous?.catalog.fingerprint === fingerprint
      ? {
        status: 'unchanged',
        catalog: previous.revision,
        fingerprint,
        writes: 0,
        withoutSearch: lacksWorkshopSearch(previous.catalog),
      }
      : null
  );
  if (previous !== null) {
    const result = unchanged(await options.readFingerprint());
    if (result !== null) return result;
  }
  // The documents are read in a snapshot of their own, which may be newer than the fingerprint's.
  const plan = planWikiPublication(await options.readSelections());
  const result = unchanged(plan.fingerprint);
  if (result !== null) return result;

  const metadata = { writtenAt: (options.now?.() ?? new Date()).toISOString() };
  let writes = 0;
  const write = async (resources: readonly WikiResource[]) => {
    await putAll(store, resources, metadata);
    writes += resources.length;
  };
  const previousManifests = new Map(
    previous?.catalog.datasets.map(({ datasetId, manifest }) => [datasetId, manifest]),
  );
  const datasets: WikiCatalogDataset[] = [...plan.builtin];
  const projected: WikiProjectedWorkshopDataset[] = [];
  for (const planned of plan.workshop) {
    const dataset = projectWorkshopDataset(planned);
    projected.push(dataset);
    const manifest = projectWorkshopManifest(dataset);
    const previousRevision = previousManifests.get(planned.datasetId);
    // An unchanged manifest was published with everything it references.
    if (previousRevision !== manifest.revision) {
      const previousManifest = previousRevision === undefined
        ? null
        : await readStored(store, wikiDatasetKeys.dataset(previousRevision), wikiDatasetManifestCodec);
      const published = new Set(previousManifest?.entries.flatMap(entryDocumentKeys));
      await write(dataset.documents.filter(({ key }) => !published.has(key)));
      await write([manifest]);
    }
    datasets.push({ datasetId: planned.datasetId, source: 'workshop', manifest: manifest.revision });
  }

  const referenced = new Set(previous === null ? [] : workshopResourceKeys(previous.catalog));
  const writeNew = (resources: readonly WikiResource[]) => write(resources.filter(({ key }) => !referenced.has(key)));
  const entryIndex = projectWorkshopEntryIndex(plan.workshop);
  const characterIndex = projectWorkshopCharacterIndex(projected);
  const loreIndex = projectWorkshopLoreIndex(projected);
  const citationIndex = projectWorkshopCitationIndex(projected);
  await writeNew([entryIndex, characterIndex, loreIndex, citationIndex].flatMap((index) => index ?? []));
  const workshopSearch = projected.length === 0
    ? undefined
    : await publishWorkshopSearch(store, projected, previous?.catalog, writeNew);
  const catalog = projectCatalog({
    fingerprint: plan.fingerprint,
    datasets,
    ...(entryIndex === null ? {} : { workshopEntries: entryIndex.revision }),
    ...(characterIndex === null ? {} : { workshopCharacters: characterIndex.revision }),
    ...(loreIndex === null ? {} : { workshopLore: loreIndex.revision }),
    ...(citationIndex === null ? {} : { workshopCitations: citationIndex.revision }),
    ...(workshopSearch === undefined || workshopSearch === null ? {} : { workshopSearch }),
  });
  // Rewriting an existing catalog refreshes its write time, which retention
  // reads as the moment its predecessor was superseded.
  await store.put(catalog.key, catalog.json, { metadata });
  await pointer.advance(served, catalog.revision);
  // Only operator tooling reads this copy; it may trail the pointer after a failed write.
  await store.put(wikiDatasetKeys.current, encodeCurrentPointer(catalog.revision), { metadata });
  return {
    status: 'published',
    catalog: catalog.revision,
    fingerprint: plan.fingerprint,
    writes: writes + 2,
    withoutSearch: workshopSearch === null,
  };
}
