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
import { workshopSearchManifestCodec } from '@daoyuan/content/workshop-search';
import {
  buildWorkshopSearch,
} from '@daoyuan/content/workshop-search-build';
import { canonicalJsonSha256, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';
import { compareUtf16CodeUnits as compareText } from '@daoyuan/schema/text';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { WIKI_ENTRY_SEARCH_SCOPES } from '@daoyuan/content/search';
import { CATALOG_SEARCH_FORMAT, searchShardPrefixes } from '@daoyuan/search/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  encodeCurrentPointer,
  planWikiPublication,
  projectCatalog,
  projectWorkshopCharacterIndex,
  projectWorkshopCitationIndex,
  projectWorkshopDataset,
  projectWorkshopEntryIndex,
  projectWorkshopLoreIndex,
  projectWorkshopSearch,
  wikiCarriableWorkshopDatasets,
  type WikiCarriedWorkshopDataset,
  type WikiProjectedWorkshopDataset,
  type WikiPublicationSelections,
  type WikiSelectedEntry,
  type WikiSelectedEntryMetadata,
  type WikiResource,
} from './projection';
import { readWorkshopDatasetProjection, type WikiWorkshopDatasetProjection } from './dataset-projection';
import type { WikiCatalogPointerPort } from './pointer';
import type { WikiDatasetStore } from './store';
import {
  entryDocumentKeys,
  forEachStoreOperation,
  readStored,
  readVerifiedStored,
  workshopResourceKeys,
} from './stored-resources';

/** What the Wiki publishes: the catalog pointer and the namespace its catalogs live in. */
export type WikiPublishedDatasets = Readonly<{
  store: WikiDatasetStore;
  pointer: WikiCatalogPointerPort;
}>;

export type WikiPublicationResult = Readonly<{
  status: 'published' | 'unchanged';
  catalog: WikiResourceRevision;
  fingerprint: WikiResourceRevision;
  /** Whether the run read the selections of the packages it was asked about, or of every package. */
  selections: 'packages' | 'all';
  /** Keys this run wrote, including the catalog and the pointer. */
  writes: number;
  /**
   * A Workshop search scope could not be published.
   */
  withoutSearch: boolean;
  searchFailures?: readonly string[];
  /**
   * Workshop Datasets this run projected from their documents; every other
   * listed Workshop Dataset reused its stored projection. Set when published.
   */
  projectedDatasets?: number;
  /**
   * The catalog kept the served catalog's Workshop indexes and search, because
   * no Dataset changed what they read. Set when published.
   */
  keptIndexes?: boolean;
}>;

/** A stored catalog, or null when its key is absent or unreadable. */
const readCatalogAt = Effect.fn('wiki-authoring.read-catalog-at')(function* (
  store: WikiDatasetStore,
  revision: WikiResourceRevision,
): Effect.fn.Return<Readonly<{
  revision: WikiResourceRevision;
  catalog: WikiCatalog;
}> | null, unknown> {
  const catalog = yield* readStored(store, wikiDatasetKeys.catalog(revision), wikiCatalogCodec);
  return catalog === null ? null : { revision, catalog };
});

/** The catalog the Wiki serves, or null when none is published or its catalog is unreadable. */
export const readCurrentWikiCatalog = Effect.fn('wiki-authoring.read-current-wiki-catalog')(function* (
  { store, pointer }: WikiPublishedDatasets,
): Effect.fn.Return<Readonly<{
  revision: WikiResourceRevision;
  catalog: WikiCatalog;
}> | null, unknown> {
  const revision = yield* portStep(() => pointer.read());
  return revision === null ? null : (yield* readCatalogAt(store, revision));
});

/**
 * The manifest of the package's Dataset in the current catalog: null when the
 * catalog does not list the Dataset, undefined when the listed manifest is
 * absent or unreadable.
 */
const readCurrentWorkshopManifest = Effect.fn('wiki-authoring.read-current-workshop-manifest')(function* (
  published: WikiPublishedDatasets,
  packageId: string,
): Effect.fn.Return<WikiDatasetManifest | null | undefined, unknown> {
  const { store } = published;
  const datasetId = workshopWikiDatasetId(packageId);
  const listed = (yield* readCurrentWikiCatalog(published))?.catalog.datasets
    .find((dataset) => dataset.datasetId === datasetId);
  if (listed === undefined) return null;
  return (yield* readStored(store, wikiDatasetKeys.dataset(listed.manifest), wikiDatasetManifestCodec)) ?? undefined;
});

/**
 * The document revision the current catalog publishes for a Workshop entry,
 * or null when it publishes none. Editors compare it with the selected head.
 */
export function readPublishedWorkshopEntryRevision(
  published: WikiPublishedDatasets,
  entry: Readonly<{ packageId: string; entryId: string }>,
): Promise<WikiResourceRevision | null> {
  return runPromise(Effect.gen(function* () {
    const manifest = yield* readCurrentWorkshopManifest(published, entry.packageId);
    const id = workshopWikiEntryId(entry.entryId);
    return manifest?.entries.find((summary) => summary.id === id)?.document ?? null;
  }));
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
export function readPublishedWorkshopPackage(
  published: WikiPublishedDatasets,
  packageId: string,
): Promise<Readonly<{ entries: readonly WikiPublishedWorkshopEntry[] }> | null> {
  return runPromise(Effect.gen(function* () {
    const manifest = yield* readCurrentWorkshopManifest(published, packageId);
    if (manifest === null) return null;
    return {
      entries: (manifest?.entries ?? []).flatMap(({ kind, source }) => (
        source.kind === 'workshop'
          ? [{ entryId: source.entryId, kind, releaseId: source.releaseId, version: source.version }]
          : []
      )),
    };
  }));
}

const putAll = Effect.fn('wiki-authoring.put-all')(function* (
  store: WikiDatasetStore,
  resources: readonly WikiResource[],
  metadata: WikiDatasetKeyMetadata,
): Effect.fn.Return<void, unknown> {
  yield* forEachStoreOperation(resources, ({ key, json }) => portStep(() => store.put(key, json, { metadata })));
});

/** Whether a catalog lists Workshop Datasets but publishes no Workshop search for them. */
function lacksWorkshopSearch(catalog: WikiCatalog): boolean {
  if (catalog.workshopEntries === undefined) return false;
  const names = catalog.workshopSearch?.artifacts.map(({ scope }) => scope) ?? [];
  return WIKI_ENTRY_SEARCH_SCOPES.some((scope) => searchShardPrefixes(scope, names).length === 0);
}

const publishWorkshopSearch = Effect.fn('wiki-authoring.publish-workshop-search')(function* (
  store: WikiDatasetStore,
  projected: readonly WikiProjectedWorkshopDataset[],
  published: WikiCatalog['workshopSearch'],
  writeNew: (resources: readonly WikiResource[], repairKey?: string) => Effect.Effect<void, unknown>,
) {
  const manifestKey = published && wikiDatasetKeys.resource(published.manifest);
  const bytes = manifestKey && (yield* portStep(() => store.get(manifestKey)));
  const decoded = bytes && sha256Utf8(bytes) === published?.manifest && workshopSearchManifestCodec.safeDecodeJson(bytes);
  const manifest = decoded && decoded.success ? decoded.data.data : undefined;
  const reusable = manifest && requireCanonicalJson(manifest.format) === requireCanonicalJson(CATALOG_SEARCH_FORMAT)
    ? manifest.scopes : {};
  const search = yield* portStep((signal) => buildWorkshopSearch(projected.flatMap(({ entries }) => entries), reusable, (artifacts) =>
    runPromise(writeNew(artifacts.map(({ scope, revision, bytes }) => ({
      key: wikiDatasetKeys.search(revision, scope), revision, json: bytes,
    }))), { signal })));
  const { manifest: resource, reference } = projectWorkshopSearch(search);
  yield* writeNew([resource], manifest ? undefined : manifestKey);
  return { reference, failures: search.failures };
});

/** How a publication reads the selections it projects. */
export type WikiPublicationSelectionReaders = Readonly<{
  /**
   * Pins the current heads and editions in one snapshot, without reading any
   * document: those of these packages' entries, or of every entry when no
   * package is named.
   */
  readSelections: (packageIds?: readonly string[]) => Promise<WikiPublicationSelections<WikiSelectedEntryMetadata>>;
  /** Reads the immutable revisions named by the batch, in selection order. */
  readEntries: (entries: readonly WikiSelectedEntryMetadata[]) => Promise<readonly WikiSelectedEntry[]>;
}>;

type WikiPublicationOptions = WikiPublishedDatasets & WikiPublicationSelectionReaders & Readonly<{
  /**
   * The packages whose selections may differ from the served catalog's.
   * Absent, every package's selections are read.
   */
  packageIds?: readonly string[];
  now?: () => Date;
}>;

/**
 * What the catalog's Workshop indexes and search read of one Dataset. A
 * Dataset whose contribution is unchanged leaves every index as it is.
 */
function indexContribution(dataset: Pick<WikiProjectedWorkshopDataset, 'presentation' | 'entries' | 'editions'>) {
  const { presentation, entries, editions } = dataset;
  return canonicalJsonSha256({ presentation, entries, editions });
}

/**
 * Whether the served catalog's Workshop indexes and search are what this
 * publication would build: this build wrote them, they list the same
 * Datasets, and every Dataset read again contributes what its previous
 * projection did. Carried Datasets contribute what they did by definition.
 */
function keepsIndexes(
  previous: WikiCatalog,
  datasetIds: readonly string[],
  contributions: ReadonlyMap<string, Readonly<{ previous?: string; next: string }>>,
): boolean {
  const listed = previous.datasets.filter(({ source }) => source === 'workshop').map(({ datasetId }) => datasetId);
  const kept = new Set(datasetIds);
  return previous.workshopEntries !== undefined
    && previous.workshopCharacters !== undefined
    && previous.workshopLore !== undefined
    && previous.workshopCitations !== undefined
    && previous.workshopSearch !== undefined
    && !lacksWorkshopSearch(previous)
    && listed.length === kept.size
    && listed.every((datasetId) => kept.has(datasetId))
    && [...contributions.values()].every(({ previous: before, next }) => before === next);
}

/** Whether the resource at this revision is stored with bytes of that digest. */
const verifiedResource = Effect.fn('wiki-authoring.verified-resource')(function* (
  store: WikiDatasetStore,
  revision: WikiResourceRevision | undefined,
): Effect.fn.Return<boolean, unknown> {
  if (revision === undefined) return false;
  const bytes = yield* portStep(() => store.get(wikiDatasetKeys.resource(revision)));
  return bytes !== null && sha256Utf8(bytes) === revision;
});

type PublicationContext = WikiPublicationOptions & Readonly<{
  served: WikiResourceRevision | null;
  previous: Readonly<{ revision: WikiResourceRevision; catalog: WikiCatalog }> | null;
  /** The served catalog's Workshop Datasets, when this build wrote it. */
  carriable: readonly WikiCarriedWorkshopDataset[] | null;
  metadata: WikiDatasetKeyMetadata;
}>;

/**
 * One publication from selections read now: of every package, or of the
 * packages named, carrying every other Workshop Dataset from the served
 * catalog. Null when a carried Dataset's stored projection cannot supply its
 * index data, which only a run that reads every package can repair.
 */
const publishSelections = Effect.fn('wiki-authoring.publish-selections')(function* (
  context: PublicationContext,
  packageIds: readonly string[] | undefined,
): Effect.fn.Return<WikiPublicationResult | null, unknown> {
  const { store, pointer, served, previous, carriable, metadata } = context;
  const selections = packageIds === undefined ? 'all' as const : 'packages' as const;
  const scope = new Set(packageIds?.map(workshopWikiDatasetId));
  const carried = packageIds === undefined ? [] : (carriable ?? []).filter(({ datasetId }) => !scope.has(datasetId));
  const plan = planWikiPublication(yield* portStep(() => context.readSelections(packageIds)), carried);
  if (previous?.catalog.fingerprint === plan.fingerprint) {
    // A retried run whose earlier attempt advanced the pointer and lost the
    // answer ends here too. Replaying the advance moves nothing, and lets the
    // Wiki restore a refresh whose alarm the earlier attempt lost.
    yield* portStep(() => pointer.advance(previous.revision, previous.revision));
    return {
      status: 'unchanged', catalog: previous.revision, fingerprint: plan.fingerprint, selections,
      writes: 0, withoutSearch: lacksWorkshopSearch(previous.catalog),
    };
  }

  let writes = 0;
  const write = Effect.fn('wiki-authoring.publication-write')(function* (resources: readonly WikiResource[]) {
    yield* putAll(store, resources, metadata);
    writes += resources.length;
  });
  const previousDatasets = new Map(previous?.catalog.datasets.map((dataset) => [dataset.datasetId, dataset]));
  // Verified reads, at most eight in flight, of the stored projection of each
  // read Dataset the served catalog lists, and of its listed manifest's digest
  // when its selections did not change.
  const previousProjections = new Map<string, WikiWorkshopDatasetProjection>();
  const reusable = new Set<string>();
  yield* forEachStoreOperation(plan.workshop, (planned) => Effect.gen(function* () {
    const listed = previousDatasets.get(planned.datasetId);
    if (listed?.source !== 'workshop' || listed.projection === undefined) return;
    const stored = yield* readWorkshopDatasetProjection(store, listed.projection);
    if (stored === null || stored.manifest !== listed.manifest) return;
    previousProjections.set(planned.datasetId, stored);
    if (stored.selection !== planned.selection) return;
    // A listed manifest the store lost or altered is rewritten by projecting its Dataset again.
    const manifest = yield* portStep(() => store.get(wikiDatasetKeys.dataset(listed.manifest)));
    if (manifest === null || sha256Utf8(manifest) !== listed.manifest) return;
    reusable.add(planned.datasetId);
  }));

  const datasets: WikiCatalogDataset[] = [...plan.builtin];
  const read = new Map<string, WikiProjectedWorkshopDataset>();
  const contributions = new Map<string, Readonly<{ previous?: string; next: string }>>();
  let projectedDatasets = 0;
  for (const planned of plan.workshop) {
    const { datasetId, packageId, title, selection } = planned;
    const listed = previousDatasets.get(datasetId);
    const stored = previousProjections.get(datasetId);
    const before = stored?.presentation === undefined ? undefined : indexContribution({ ...stored, presentation: stored.presentation });
    if (reusable.has(datasetId) && stored !== undefined && listed?.projection !== undefined) {
      const index = { datasetId, presentation: { kind: 'workshop', packageId, title } as const, entries: stored.entries, editions: stored.editions };
      read.set(datasetId, index);
      contributions.set(datasetId, { ...(before === undefined ? {} : { previous: before }), next: indexContribution(index) });
      datasets.push({ datasetId, source: 'workshop', manifest: listed.manifest, projection: listed.projection, selection });
      continue;
    }
    projectedDatasets += 1;
    const previousRevision = listed?.manifest;
    // A previous manifest the store lost or altered is rewritten with every document it lists.
    const previousManifest = previousRevision === undefined
      ? null
      : (yield* readVerifiedStored(store, wikiDatasetKeys.dataset(previousRevision), previousRevision, wikiDatasetManifestCodec));
    const publishedKeys = new Set(previousManifest?.entries.flatMap(entryDocumentKeys));
    const { index, manifest, projection } = yield* projectWorkshopDataset(planned, context.readEntries, (resources) =>
      write(resources.filter(({ key }) => !publishedKeys.has(key))));
    read.set(datasetId, index);
    contributions.set(datasetId, { ...(before === undefined ? {} : { previous: before }), next: indexContribution(index) });
    if (previousRevision !== manifest.revision || previousManifest === null) yield* write([manifest]);
    // Always written: new whenever the selections changed, and it restores a
    // referenced projection that was missing or failed verification, which
    // `writeNew` would skip because the previous catalog references its key.
    yield* write([projection]);
    datasets.push({ datasetId, source: 'workshop', manifest: manifest.revision, projection: projection.revision, selection });
  }
  for (const { datasetId, manifest, projection, selection } of plan.carried) {
    datasets.push({ datasetId, source: 'workshop', manifest, projection, selection });
  }

  const datasetIds = [...plan.workshop, ...plan.carried].map(({ datasetId }) => datasetId);
  // The served search manifest is read and verified as a rebuild would, so
  // one the store lost or altered is still rewritten.
  const kept = previous !== null && carriable !== null && keepsIndexes(previous.catalog, datasetIds, contributions)
    && (yield* verifiedResource(store, previous.catalog.workshopSearch?.manifest));
  let indexes: Pick<WikiCatalog, 'workshopEntries' | 'workshopCharacters' | 'workshopLore' | 'workshopCitations' | 'workshopSearch'>;
  let searchFailures: readonly string[] = [];
  if (kept) {
    const { workshopEntries, workshopCharacters, workshopLore, workshopCitations, workshopSearch } = previous.catalog;
    indexes = { workshopEntries, workshopCharacters, workshopLore, workshopCitations, workshopSearch };
  } else {
    // A carried Dataset's index data is its stored projection, verified like a reused one's.
    const carriedIndexes = new Map<string, WikiProjectedWorkshopDataset>();
    let unusable = false;
    yield* forEachStoreOperation(plan.carried, (dataset) => Effect.gen(function* () {
      const stored = yield* readWorkshopDatasetProjection(store, dataset.projection);
      if (
        stored === null
        || stored.selection !== dataset.selection
        || stored.manifest !== dataset.manifest
        || stored.presentation === undefined
      ) {
        unusable = true;
        return;
      }
      const { presentation, entries, editions } = stored;
      carriedIndexes.set(dataset.datasetId, { datasetId: dataset.datasetId, presentation, entries, editions });
    }));
    if (unusable) return null;
    // In Dataset ID order, so index and summary order does not depend on which packages were read.
    const projected = [...read.values(), ...carriedIndexes.values()]
      .sort((left, right) => compareText(left.datasetId, right.datasetId));

    const referenced = new Set(previous === null ? [] : workshopResourceKeys(previous.catalog));
    const writeNew = (resources: readonly WikiResource[], repairKey?: string) =>
      write(resources.filter(({ key }) => key === repairKey || !referenced.has(key)));
    const writeIndex = Effect.fn('wiki-authoring.publication-write-index')(function* (index: WikiResource | null) {
      if (index === null) return undefined;
      yield* writeNew([index]);
      return index.revision;
    });
    const workshopEntries = yield* writeIndex(projectWorkshopEntryIndex(projected));
    const workshopCharacters = yield* writeIndex(projectWorkshopCharacterIndex(projected));
    const workshopLore = yield* writeIndex(projectWorkshopLoreIndex(projected));
    const workshopCitations = yield* writeIndex(projectWorkshopCitationIndex(projected));
    const workshopSearch = projected.length === 0
      ? undefined
      : (yield* publishWorkshopSearch(store, projected, previous?.catalog.workshopSearch, writeNew));
    searchFailures = workshopSearch?.failures ?? [];
    indexes = {
      workshopEntries, workshopCharacters, workshopLore, workshopCitations, workshopSearch: workshopSearch?.reference,
    };
  }
  const { workshopEntries, workshopCharacters, workshopLore, workshopCitations, workshopSearch } = indexes;
  const catalog = projectCatalog({
    fingerprint: plan.fingerprint,
    datasets,
    ...(workshopEntries && { workshopEntries }),
    ...(workshopCharacters && { workshopCharacters }),
    ...(workshopLore && { workshopLore }),
    ...(workshopCitations && { workshopCitations }),
    ...(workshopSearch && { workshopSearch }),
  });
  // Rewriting an existing catalog refreshes its write time, which retention
  // reads as the moment its predecessor was superseded.
  yield* portStep(() => store.put(catalog.key, catalog.json, { metadata }));
  yield* portStep(() => pointer.advance(served, catalog.revision));
  // Only operator tooling reads this copy; it may trail the pointer after a failed write.
  yield* portStep(() => store.put(wikiDatasetKeys.current, encodeCurrentPointer(catalog.revision), { metadata }));
  return {
    status: 'published',
    catalog: catalog.revision,
    fingerprint: plan.fingerprint,
    selections,
    writes: writes + 2,
    withoutSearch: searchFailures.length > 0,
    ...(searchFailures.length > 0 ? { searchFailures } : {}),
    projectedDatasets,
    keptIndexes: kept,
  };
});

/**
 * Projects current selections into the store: entry documents, then Dataset
 * manifests and projections, then the catalog's Workshop indexes and search,
 * then the catalog.
 * It first compares the selections' fingerprint, read without any document,
 * with the served catalog's, so a run with nothing new to publish reads no
 * selected document; it only replays the advance to the served catalog, which
 * moves nothing and lets the Wiki restore a refresh an earlier attempt's lost
 * alarm write left unscheduled.
 * Otherwise, once the catalog is written, it advances the Wiki's catalog
 * pointer from the catalog it read to the new one, which makes the Wiki
 * refresh the pages that changed, and writes the `wiki:current` copy for
 * operator tooling. Call it from one `step.do()` callback of the sole-writer
 * Workflow, so every retry reads selections again and never replays an older
 * snapshot.
 *
 * With `packageIds`, and a served catalog this build wrote, it reads only those
 * packages' selections and carries every other Workshop Dataset from the
 * served catalog: its selection hash, manifest and projection. A package
 * whose selections changed without a run naming it is published by the next
 * run that reads every package, such as the scheduled one. The pointer
 * advance fails when another run moved the pointer, so a carried Dataset is
 * never older than the catalog it replaces.
 *
 * The previous catalog only saves work. Keys are content-derived, so a stale
 * or missing hint costs redundant work and never changes the result. A
 * Workshop Dataset whose stored projection the previous catalog names,
 * verifies against its key and carries the same selection hash and manifest,
 * and whose listed manifest is still stored, reads no document: its index data
 * comes from that projection and its manifest and projection are referenced
 * again. Any other Dataset is projected from its documents and writes the
 * documents its previous manifest does not list, its manifest when new or
 * unreadable, and its projection. When the Datasets read contribute to the
 * catalog's indexes what their previous projections did, and the catalog lists
 * the same Datasets, the served catalog's indexes and search are kept without
 * reading any other Dataset. Otherwise every carried Dataset's verified
 * projection supplies its index data; when one cannot, every package is read.
 * A Workshop resource the previous catalog already references is not written
 * again, and no search leaf is built while the previous one indexes the same
 * documents. Keys the served catalog references are present: retention and
 * takedown keep them and KV values are immutable, so the documents of a reused
 * Dataset are not read back.
 */
export function publishWikiCatalog(options: WikiPublicationOptions): Promise<WikiPublicationResult> {
  return runPromise(Effect.gen(function* () {
    const { store, pointer } = options;
    const served = yield* portStep(() => pointer.read());
    const previous = served === null ? null : (yield* readCatalogAt(store, served));
    const context: PublicationContext = {
      ...options,
      served,
      previous,
      carriable: previous === null ? null : wikiCarriableWorkshopDatasets(previous.catalog),
      metadata: { writtenAt: (options.now?.() ?? new Date()).toISOString() },
    };
    if (options.packageIds !== undefined && context.carriable !== null) {
      const scoped = yield* publishSelections(context, options.packageIds);
      if (scoped !== null) return scoped;
    }
    const full = yield* publishSelections(context, undefined);
    // A run that reads every package carries no Dataset, so it never asks for another.
    return full ?? (yield* Effect.die(new TypeError('A publication of every package carried a Dataset')));
  }));
}
